// Real-time audio engine: a native-node channel vocoder with polyphonic carrier,
// reverb/delay/EQ, click-free mode routing, metering and output-limiting.
//
// The vocoder is a true channel vocoder: the modulator (voice) and carrier
// (synth chord) are each split into log-spaced bands; each modulator band's
// amplitude envelope (band-pass -> full-wave rectify -> low-pass) drives, at
// audio rate, the gain of the matching carrier band. This is a real vocoder,
// not pitch-shifting or a voice effect.

import {
  logBandFrequencies,
  bandQ,
  responseToCutoff,
  makeRectifierCurve,
  formantRatio,
  voiceGainForCount,
  rms,
  peak,
  amplitudeToMeter,
} from './dsp.ts';
import { midiToFreq } from '../music/notes.ts';
import type {
  AudioMode,
  VocoderConfig,
  EffectsConfig,
  InputConfig,
  MasterConfig,
} from '../types.ts';
import type { CarrierWave } from '../music/voicing.ts';

const MAX_VOICES = 8;
const RAMP = 0.04; // 40ms click-free ramps
const RAMP_FAST = 0.02;

interface Band {
  modBP: BiquadFilterNode;
  rectify: WaveShaperNode;
  envLP: BiquadFilterNode;
  envGain: GainNode;
  carrierBP: BiquadFilterNode;
  vca: GainNode;
  centerHz: number;
}

interface Voice {
  osc: OscillatorNode;
  gain: GainNode;
}

export class AudioEngine {
  readonly ctx: AudioContext;
  private micSource: MediaStreamAudioSourceNode | null = null;

  // Input chain
  private inputGain: GainNode;
  private inputAnalyser: AnalyserNode;
  private inputTimeBuf: Float32Array<ArrayBuffer>;

  // Carrier
  private voices: Voice[] = [];
  private noiseSource: AudioBufferSourceNode;
  private noiseHP: BiquadFilterNode;
  private noiseGain: GainNode;
  private carrierTonalGain: GainNode;
  private carrierBus: GainNode;
  private carrierTone: BiquadFilterNode; // brightness low-pass

  // Vocoder
  private modulatorBus: GainNode;
  private bands: Band[] = [];
  private vocoderSum: GainNode;
  private eqLow: BiquadFilterNode;
  private eqMid: BiquadFilterNode;
  private eqHigh: BiquadFilterNode;
  private vocoderLevel: GainNode;
  private gVocoder: GainNode; // routed by mode
  private rectifierCurve: Float32Array<ArrayBuffer>;

  // Dry mic (mode + monitor)
  private dryMicMode: GainNode; // mic into mix under mic-reverb mode
  private dryMonitor: GainNode; // always-available dry monitor

  // Mix + effects
  private mixBus: GainNode;
  private directGain: GainNode;
  private reverbSend: GainNode;
  private convolver: ConvolverNode;
  private reverbWet: GainNode;
  private delaySend: GainNode;
  private delay: DelayNode;
  private delayFeedback: GainNode;
  private delayFilter: BiquadFilterNode;
  private delayWet: GainNode;

  // Master
  private masterGain: GainNode;
  private limiter: DynamicsCompressorNode;
  private outputAnalyser: AnalyserNode;
  private outputTimeBuf: Float32Array<ArrayBuffer>;

  private currentMode: AudioMode = 'vocoder-reverb';
  private vocoderCfg: VocoderConfig | null = null;
  private started = false;
  private lastPeak = 0;

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const ctx = this.ctx;

    this.inputGain = ctx.createGain();
    this.inputAnalyser = ctx.createAnalyser();
    this.inputAnalyser.fftSize = 2048;
    this.inputTimeBuf = new Float32Array(this.inputAnalyser.fftSize);
    this.inputGain.connect(this.inputAnalyser);

    // --- Carrier ---
    this.carrierBus = ctx.createGain();
    this.carrierTonalGain = ctx.createGain();
    this.carrierTonalGain.connect(this.carrierBus);
    for (let i = 0; i < MAX_VOICES; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 220;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.carrierTonalGain);
      osc.start();
      this.voices.push({ osc, gain });
    }

    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = makeNoiseBuffer(ctx);
    this.noiseSource.loop = true;
    this.noiseHP = ctx.createBiquadFilter();
    this.noiseHP.type = 'highpass';
    this.noiseHP.frequency.value = 2000;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0.3;
    this.noiseSource.connect(this.noiseHP).connect(this.noiseGain).connect(this.carrierBus);
    this.noiseSource.start();

    this.carrierTone = ctx.createBiquadFilter();
    this.carrierTone.type = 'lowpass';
    this.carrierTone.frequency.value = 4000;
    this.carrierBus.connect(this.carrierTone);

    // --- Modulator ---
    this.modulatorBus = ctx.createGain();
    this.inputGain.connect(this.modulatorBus);

    this.vocoderSum = ctx.createGain();
    this.rectifierCurve = makeRectifierCurve();

    // EQ chain on the vocoder output.
    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 220;
    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1200;
    this.eqMid.Q.value = 0.8;
    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3800;
    this.vocoderSum.connect(this.eqLow).connect(this.eqMid).connect(this.eqHigh);

    this.vocoderLevel = ctx.createGain();
    this.gVocoder = ctx.createGain();
    this.eqHigh.connect(this.vocoderLevel).connect(this.gVocoder);

    // --- Dry mic paths ---
    this.dryMicMode = ctx.createGain();
    this.dryMicMode.gain.value = 0;
    this.inputGain.connect(this.dryMicMode);
    this.dryMonitor = ctx.createGain();
    this.dryMonitor.gain.value = 0;
    this.inputGain.connect(this.dryMonitor);

    // --- Mix bus ---
    this.mixBus = ctx.createGain();
    this.gVocoder.connect(this.mixBus);
    this.dryMicMode.connect(this.mixBus);

    // --- Reverb ---
    this.directGain = ctx.createGain();
    this.directGain.gain.value = 1;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;
    this.convolver = ctx.createConvolver();
    this.reverbWet = ctx.createGain();
    this.mixBus.connect(this.directGain);
    this.mixBus.connect(this.reverbSend).connect(this.convolver).connect(this.reverbWet);

    // --- Delay ---
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0;
    this.delay = ctx.createDelay(2.0);
    this.delayFeedback = ctx.createGain();
    this.delayFilter = ctx.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayWet = ctx.createGain();
    this.mixBus.connect(this.delaySend).connect(this.delay);
    this.delay.connect(this.delayFilter).connect(this.delayFeedback).connect(this.delay);
    this.delayFilter.connect(this.delayWet);

    // --- Master ---
    this.masterGain = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.15;
    this.outputAnalyser = ctx.createAnalyser();
    this.outputAnalyser.fftSize = 1024;
    this.outputTimeBuf = new Float32Array(this.outputAnalyser.fftSize);

    this.directGain.connect(this.masterGain);
    this.reverbWet.connect(this.masterGain);
    this.delayWet.connect(this.masterGain);
    this.dryMonitor.connect(this.masterGain);
    this.masterGain.connect(this.limiter).connect(this.outputAnalyser).connect(ctx.destination);

    this.buildBands(16);
    this.convolver.buffer = makeImpulseResponse(ctx, 2.5, 0.5, 0.5);
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  async start(): Promise<void> {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.started = true;
  }

  async stop(): Promise<void> {
    // Ramp master down then suspend for a click-free stop.
    this.rampParam(this.masterGain.gain, 0, RAMP);
    await new Promise((r) => setTimeout(r, 60));
    if (this.ctx.state === 'running') await this.ctx.suspend();
    this.started = false;
  }

  isStarted(): boolean {
    return this.started;
  }

  /** Attach the microphone MediaStream as the modulator. */
  setMicStream(stream: MediaStream): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.micSource = this.ctx.createMediaStreamSource(stream);
    this.micSource.connect(this.inputGain);
  }

  /** The modulator input node — demo mode connects a synthetic voice here. */
  getModulatorInput(): GainNode {
    return this.inputGain;
  }

  /** Disconnect the live microphone (e.g. when entering demo mode). */
  disconnectMic(): void {
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        /* already disconnected */
      }
      this.micSource = null;
    }
  }

  /** Route audio to a specific output device (Chrome 110+ AudioContext.setSinkId). */
  async setOutputDevice(deviceId: string | null): Promise<void> {
    const ctx = this.ctx as AudioContext & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof ctx.setSinkId !== 'function') {
      throw new Error(
        'This Chrome build cannot route Web Audio to a chosen output device. ' +
          'Audio will use the system default output.',
      );
    }
    await ctx.setSinkId(deviceId ?? '');
  }

  // ---------------------------------------------------------------------------
  // Vocoder band bank
  // ---------------------------------------------------------------------------

  private buildBands(count: number): void {
    const ctx = this.ctx;
    for (const b of this.bands) {
      b.modBP.disconnect();
      b.rectify.disconnect();
      b.envLP.disconnect();
      b.envGain.disconnect();
      b.carrierBP.disconnect();
      b.vca.disconnect();
    }
    this.bands = [];

    const freqs = logBandFrequencies(count);
    const qs = bandQ(freqs);
    const cutoff = this.vocoderCfg ? responseToCutoff(this.vocoderCfg.response) : 24;
    const shift = this.vocoderCfg ? this.vocoderCfg.formantShift : 0;
    const ratio = formantRatio(shift);

    for (let i = 0; i < count; i++) {
      const modBP = ctx.createBiquadFilter();
      modBP.type = 'bandpass';
      modBP.frequency.value = freqs[i];
      modBP.Q.value = qs[i];

      const rectify = ctx.createWaveShaper();
      rectify.curve = this.rectifierCurve;

      const envLP = ctx.createBiquadFilter();
      envLP.type = 'lowpass';
      envLP.frequency.value = cutoff;

      const envGain = ctx.createGain();
      envGain.gain.value = 5.5; // makeup so a full band opens the VCA

      const carrierBP = ctx.createBiquadFilter();
      carrierBP.type = 'bandpass';
      carrierBP.frequency.value = Math.min(freqs[i] * ratio, ctx.sampleRate / 2 - 100);
      carrierBP.Q.value = qs[i];

      const vca = ctx.createGain();
      vca.gain.value = 0;

      this.modulatorBus.connect(modBP);
      modBP.connect(rectify).connect(envLP).connect(envGain);
      envGain.connect(vca.gain);
      this.carrierTone.connect(carrierBP).connect(vca).connect(this.vocoderSum);

      this.bands.push({ modBP, rectify, envLP, envGain, carrierBP, vca, centerHz: freqs[i] });
    }
  }

  // ---------------------------------------------------------------------------
  // Control surface
  // ---------------------------------------------------------------------------

  /** Set left-hand audio routing mode with click-free gain ramps. */
  setMode(mode: AudioMode): void {
    this.currentMode = mode;
    const wantsVocoder = mode === 'vocoder-reverb' || mode === 'vocoder-dry';
    const wantsMicDry = mode === 'mic-reverb';
    const wantsReverb = mode === 'vocoder-reverb' || mode === 'mic-reverb';
    const muted = mode === 'mute';

    this.rampParam(this.gVocoder.gain, wantsVocoder ? 1 : 0, RAMP);
    this.rampParam(this.dryMicMode.gain, wantsMicDry ? 1 : 0, RAMP);
    this.rampParam(this.reverbSend.gain, wantsReverb ? 1 : 0, RAMP);
    // Master handles mute so tails ring out cleanly under the limiter.
    const vol = this.master ? this.master.volume : 0.8;
    this.rampParam(this.masterGain.gain, muted ? 0 : vol, RAMP);
  }

  private master: MasterConfig | null = null;

  /** Update carrier oscillator pitches from resolved MIDI notes. */
  setCarrierNotes(midiNotes: number[]): void {
    const now = this.ctx.currentTime;
    const active = Math.min(midiNotes.length, MAX_VOICES);
    const per = voiceGainForCount(active);
    for (let i = 0; i < MAX_VOICES; i++) {
      const v = this.voices[i];
      if (i < active) {
        const freq = midiToFreq(midiNotes[i]);
        v.osc.frequency.cancelScheduledValues(now);
        v.osc.frequency.setTargetAtTime(freq, now, 0.015);
        this.rampParam(v.gain.gain, per, RAMP_FAST);
      } else {
        this.rampParam(v.gain.gain, 0, RAMP_FAST);
      }
    }
  }

  /**
   * Audition a chord through dedicated temporary oscillators (does not disturb
   * the live carrier). Used by the voicing editor's Preview button.
   */
  previewChord(midiNotes: number[], wave: CarrierWave, ms = 1100): void {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    bus.connect(this.masterGain);
    const per = voiceGainForCount(midiNotes.length) * 0.5;
    const oscs: OscillatorNode[] = [];
    midiNotes.slice(0, MAX_VOICES).forEach((m, i) => {
      const osc = ctx.createOscillator();
      osc.type = wave === 'pulse' ? 'square' : wave === 'supersaw' ? 'sawtooth' : wave;
      osc.frequency.value = midiToFreq(m);
      if (wave === 'supersaw') osc.detune.value = (i - midiNotes.length / 2) * 6;
      const g = ctx.createGain();
      g.gain.value = per;
      osc.connect(g).connect(bus);
      osc.start(now);
      oscs.push(osc);
    });
    const t = ms / 1000;
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(1, now + 0.02);
    bus.gain.setValueAtTime(1, now + t - 0.15);
    bus.gain.linearRampToValueAtTime(0, now + t);
    oscs.forEach((o) => o.stop(now + t + 0.05));
    setTimeout(() => bus.disconnect(), (t + 0.1) * 1000);
  }

  /** Set the carrier oscillator character for all voices. */
  setCarrierWave(wave: CarrierWave): void {
    const now = this.ctx.currentTime;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (wave === 'pulse') {
        v.osc.type = 'square';
      } else if (wave === 'supersaw') {
        v.osc.type = 'sawtooth';
        // Spread detune for a wide, lush carrier.
        v.osc.detune.setTargetAtTime((i - MAX_VOICES / 2) * 6, now, 0.02);
      } else {
        v.osc.type = wave;
        v.osc.detune.setTargetAtTime(0, now, 0.02);
      }
    }
  }

  applyVocoder(cfg: VocoderConfig): void {
    const prevBands = this.vocoderCfg?.bands;
    this.vocoderCfg = { ...cfg };
    if (prevBands !== cfg.bands) {
      this.buildBands(cfg.bands);
    }
    const cutoff = responseToCutoff(cfg.response);
    const ratio = formantRatio(cfg.formantShift);
    const freqs = logBandFrequencies(this.bands.length);
    for (let i = 0; i < this.bands.length; i++) {
      const b = this.bands[i];
      b.envLP.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.02);
      b.carrierBP.frequency.setTargetAtTime(
        Math.min(freqs[i] * ratio, this.ctx.sampleRate / 2 - 100),
        this.ctx.currentTime,
        0.02,
      );
    }
    this.carrierTone.frequency.setTargetAtTime(
      400 + cfg.carrierBrightness * 7000,
      this.ctx.currentTime,
      0.02,
    );
    this.rampParam(this.vocoderLevel.gain, cfg.level, RAMP);
    // Tonal vs breathy: raise noise, gently lower tonal as balance increases.
    this.rampParam(this.noiseGain.gain, cfg.voicedUnvoiced * 0.7 + cfg.sibilance * 0.6, RAMP);
    this.rampParam(this.carrierTonalGain.gain, 1 - cfg.voicedUnvoiced * 0.35, RAMP);
    this.eqLow.gain.setTargetAtTime(cfg.eqLow, this.ctx.currentTime, 0.02);
    this.eqMid.gain.setTargetAtTime(cfg.eqMid, this.ctx.currentTime, 0.02);
    this.eqHigh.gain.setTargetAtTime(cfg.eqHigh, this.ctx.currentTime, 0.02);
  }

  applyEffects(cfg: EffectsConfig): void {
    const now = this.ctx.currentTime;
    // Reverb impulse depends on size/decay/tone; rebuild lazily only when needed.
    this.updateReverbImpulse(cfg.reverb.size, cfg.reverb.decay, cfg.reverb.tone);
    this.rampParam(this.reverbWet.gain, cfg.reverb.wet, RAMP);

    const delayTime = cfg.delay.sync
      ? divisionToSeconds(cfg.delay.division, cfg.delay.tempo)
      : cfg.delay.timeMs / 1000;
    this.delay.delayTime.setTargetAtTime(Math.min(delayTime, 2), now, 0.03);
    this.rampParam(this.delayFeedback.gain, Math.min(cfg.delay.feedback, 0.95), RAMP);
    this.delayFilter.frequency.setTargetAtTime(600 + cfg.delay.filter * 7000, now, 0.03);
    this.rampParam(this.delayWet.gain, cfg.delay.wet, RAMP);
    this.rampParam(this.delaySend.gain, cfg.delay.wet > 0 ? 1 : 0, RAMP);
  }

  private reverbKey = '';
  private updateReverbImpulse(size: number, decay: number, tone: number): void {
    const key = `${size.toFixed(2)}|${decay.toFixed(2)}|${tone.toFixed(2)}`;
    if (key === this.reverbKey) return;
    this.reverbKey = key;
    const seconds = 0.3 + size * 5;
    this.convolver.buffer = makeImpulseResponse(this.ctx, seconds, decay, tone);
  }

  applyInput(cfg: InputConfig): void {
    this.rampParam(this.inputGain.gain, cfg.gain, RAMP);
    const monitor = cfg.dryMonitorEnabled ? cfg.dryMonitor : 0;
    this.rampParam(this.dryMonitor.gain, monitor, RAMP);
  }

  applyMaster(cfg: MasterConfig): void {
    this.master = { ...cfg };
    if (this.currentMode !== 'mute') {
      this.rampParam(this.masterGain.gain, cfg.volume, RAMP);
    }
    this.limiter.threshold.value = cfg.limiter ? -3 : 0;
    this.limiter.ratio.value = cfg.limiter ? 20 : 1;
  }

  // ---------------------------------------------------------------------------
  // Metering / analysis
  // ---------------------------------------------------------------------------

  /** Fill and return the input time-domain frame for pitch detection. */
  readInputFrame(): Float32Array {
    this.inputAnalyser.getFloatTimeDomainData(this.inputTimeBuf);
    return this.inputTimeBuf;
  }

  getInputLevel(): number {
    return amplitudeToMeter(rms(this.inputTimeBuf));
  }

  getOutputLevel(): number {
    this.outputAnalyser.getFloatTimeDomainData(this.outputTimeBuf);
    this.lastPeak = peak(this.outputTimeBuf);
    return amplitudeToMeter(rms(this.outputTimeBuf));
  }

  /** True when output is near full-scale (clipping / feedback risk). */
  isClipping(): boolean {
    return this.lastPeak > 0.98;
  }

  /** Approximate round-trip latency in ms, when the browser reports it. */
  getLatencyMs(): number | null {
    const base = this.ctx.baseLatency ?? 0;
    const out =
      (this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0;
    const total = (base + out) * 1000;
    return total > 0 ? total : null;
  }

  get sampleRate(): number {
    return this.ctx.sampleRate;
  }

  private rampParam(param: AudioParam, target: number, seconds: number): void {
    const now = this.ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + seconds);
  }
}

// ---------------------------------------------------------------------------
// Buffer factories
// ---------------------------------------------------------------------------

function makeNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function makeImpulseResponse(
  ctx: BaseAudioContext,
  seconds: number,
  decay: number,
  tone: number,
): AudioBuffer {
  const rate = ctx.sampleRate;
  const len = Math.max(1, Math.floor(seconds * rate));
  const buf = ctx.createBuffer(2, len, rate);
  const decayPow = 1.5 + decay * 5;
  // Simple one-pole damping to roll off highs as `tone` decreases.
  const damp = 0.2 + tone * 0.75;
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decayPow);
      const white = Math.random() * 2 - 1;
      last = last + damp * (white - last);
      data[i] = last * env;
    }
  }
  return buf;
}

function divisionToSeconds(division: string, tempo: number): number {
  const quarter = 60 / Math.max(30, tempo);
  switch (division) {
    case '1/4':
      return quarter;
    case '1/8':
      return quarter / 2;
    case '1/8d':
      return quarter * 0.75;
    case '1/16':
      return quarter / 4;
    case '1/8t':
      return quarter / 3;
    default:
      return quarter / 2;
  }
}
