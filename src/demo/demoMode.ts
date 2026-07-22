// Demo / development mode. Simulates left- and right-hand gestures, input pitch,
// audio levels and device errors WITHOUT requiring a real camera or microphone.
//
// Crucially, demo mode drives the *same* pipeline as real input: it emits
// synthetic MediaPipe-style landmark hands (classified by the real recognizer)
// and feeds a synthetic voice into the real audio engine's modulator input, so
// the vocoder, pitch tracker and meters all behave exactly as with live input.

import type { RawHand } from '../gesture/recognizer.ts';
import {
  buildSyntheticHand,
  leftGestureSpec,
  rightSlotSpec,
  type DemoLeftGesture,
} from '../gesture/syntheticHand.ts';
import type { AudioEngine } from '../audio/engine.ts';

export type DemoDeviceIssue = 'none' | 'no-camera' | 'no-microphone' | 'disconnected';

/** Synthetic "voice" that plays into the engine's modulator input. */
class DemoVoice {
  private osc: OscillatorNode;
  private vibrato: OscillatorNode;
  private vibratoGain: GainNode;
  private amp: GainNode;
  private tremolo: OscillatorNode;
  private tremoloGain: GainNode;
  private noise: AudioBufferSourceNode;
  private noiseBP: BiquadFilterNode;
  private noiseGain: GainNode;
  private out: GainNode;
  private started = false;

  constructor(private ctx: AudioContext, dest: AudioNode) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.6;

    this.osc = ctx.createOscillator();
    this.osc.type = 'sawtooth';
    this.osc.frequency.value = 160;

    this.vibrato = ctx.createOscillator();
    this.vibrato.frequency.value = 5.2;
    this.vibratoGain = ctx.createGain();
    this.vibratoGain.gain.value = 4; // cents of vibrato
    this.vibrato.connect(this.vibratoGain).connect(this.osc.detune);

    this.amp = ctx.createGain();
    this.amp.gain.value = 0.5;

    // Tremolo modulates amplitude to imitate syllabic speech rhythm.
    this.tremolo = ctx.createOscillator();
    this.tremolo.type = 'sine';
    this.tremolo.frequency.value = 3.4;
    this.tremoloGain = ctx.createGain();
    this.tremoloGain.gain.value = 0.32;
    this.tremolo.connect(this.tremoloGain).connect(this.amp.gain);

    // Breath/consonant noise.
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = ctx.createBufferSource();
    this.noise.buffer = nb;
    this.noise.loop = true;
    this.noiseBP = ctx.createBiquadFilter();
    this.noiseBP.type = 'bandpass';
    this.noiseBP.frequency.value = 3200;
    this.noiseBP.Q.value = 0.7;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0.06;

    this.osc.connect(this.amp).connect(this.out);
    this.noise.connect(this.noiseBP).connect(this.noiseGain).connect(this.out);
    this.out.connect(dest);
  }

  start(): void {
    if (this.started) return;
    this.osc.start();
    this.vibrato.start();
    this.tremolo.start();
    this.noise.start();
    this.started = true;
  }

  setPitch(hz: number): void {
    this.osc.frequency.setTargetAtTime(hz, this.ctx.currentTime, 0.08);
  }

  setLevel(v: number): void {
    this.out.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), this.ctx.currentTime, 0.05);
  }

  stop(): void {
    if (!this.started) return;
    try {
      this.out.disconnect();
      this.osc.stop();
      this.vibrato.stop();
      this.tremolo.stop();
      this.noise.stop();
    } catch {
      /* already stopped */
    }
    this.started = false;
  }
}

export class DemoMode {
  leftGesture: DemoLeftGesture = 'five';
  rightSlot = 1;
  leftPresent = true;
  rightPresent = true;
  /** Simulate a low-confidence pose (exercises the low-confidence state). */
  lowConfidence = false;
  pitchHz = 160;
  deviceIssue: DemoDeviceIssue = 'none';

  private voice: DemoVoice | null = null;

  /** Synthetic hands for this frame, classified by the real recognizer. */
  sampleHands(): RawHand[] {
    const hands: RawHand[] = [];
    const score = this.lowConfidence ? 0.4 : 0.95;
    const jitter = 0.04;
    if (this.leftPresent) {
      hands.push({
        landmarks: place(buildSyntheticHand(leftGestureSpec(this.leftGesture), jitter), 0.7),
        handedness: 'Left',
        score,
      });
    }
    if (this.rightPresent) {
      hands.push({
        landmarks: place(buildSyntheticHand(rightSlotSpec(this.rightSlot), jitter), 0.3),
        handedness: 'Right',
        score,
      });
    }
    return hands;
  }

  attachAudio(engine: AudioEngine): void {
    engine.disconnectMic();
    if (!this.voice) {
      this.voice = new DemoVoice(engine.ctx, engine.getModulatorInput());
      this.voice.start();
    }
    this.voice.setPitch(this.pitchHz);
  }

  detachAudio(): void {
    this.voice?.stop();
    this.voice = null;
  }

  setPitch(hz: number): void {
    this.pitchHz = hz;
    this.voice?.setPitch(hz);
  }
}

/** Scale/translate a synthetic hand into normalized [0,1] image coordinates. */
function place(landmarks: RawHand['landmarks'], cx: number): RawHand['landmarks'] {
  const s = 0.12;
  const cy = 0.66;
  return landmarks.map((p) => ({ x: cx + p.x * s, y: cy + p.y * s, z: p.z ?? 0 }));
}
