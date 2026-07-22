// Application controller: the orchestration hub between the store, the audio
// engine, the hand tracker, device management and demo mode. Owns the single
// render/analysis loop and translates recognised gestures into audio actions.

import { AudioEngine } from './audio/engine.ts';
import { HandTracker } from './gesture/handTracker.ts';
import { DeviceManager, describeMediaError } from './devices/deviceManager.ts';
import { DemoMode } from './demo/demoMode.ts';
import { Store } from './state/store.ts';
import {
  classifyHands,
  rightGestureToSlot,
  type HandsAnalysis,
  type LeftGesture,
} from './gesture/recognizer.ts';
import { GestureStabilizer } from './gesture/stabilizer.ts';
import { PitchTracker } from './pitch/tracker.ts';
import { detectPitchYin } from './pitch/detector.ts';
import { resolveVoicing } from './music/voicing.ts';
import { midiToNoteName } from './music/notes.ts';
import type { AudioMode } from './types.ts';

const MODE_BY_GESTURE: Record<LeftGesture, AudioMode | null> = {
  fist: 'mute',
  five: 'vocoder-reverb',
  'four-thumb-tuck': 'vocoder-dry',
  'thumb-only': 'mic-reverb',
  unknown: null,
};

const GESTURE_BY_MODE: Record<AudioMode, LeftGesture> = {
  mute: 'fist',
  'vocoder-reverb': 'five',
  'vocoder-dry': 'four-thumb-tuck',
  'mic-reverb': 'thumb-only',
};

export class Controller {
  engine: AudioEngine | null = null;
  readonly tracker = new HandTracker();
  readonly devices = new DeviceManager();
  readonly demo = new DemoMode();

  private leftStab: GestureStabilizer<LeftGesture>;
  private rightStab: GestureStabilizer<number>;
  private pitch: PitchTracker;

  private video: HTMLVideoElement | null = null;
  private overlayDraw: ((hands: HandsAnalysis) => void) | null = null;
  private statusRender: (() => void) | null = null;

  private cameraStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private trackerInitPromise: Promise<void> | null = null;

  private rafId: number | null = null;
  private lastStatusRender = 0;
  private lastFrame = 0;
  private fpsEma = 0;
  private lastCarrierKey = '';

  constructor(public store: Store) {
    const g = store.config.gesture;
    this.leftStab = new GestureStabilizer<LeftGesture>(
      { holdMs: g.holdMs, confidenceThreshold: g.confidenceThreshold },
      'five',
    );
    this.rightStab = new GestureStabilizer<number>(
      { holdMs: g.holdMs, confidenceThreshold: g.confidenceThreshold },
      store.config.ui.activeVoicing,
    );
    this.pitch = new PitchTracker({
      minConfidence: g.pitchMinConfidence,
      smoothing: g.pitchSmoothing,
      holdMs: 400,
    });
  }

  // --- wiring from the UI ---
  setVideoElement(v: HTMLVideoElement): void {
    this.video = v;
  }
  setOverlayDrawer(fn: (hands: HandsAnalysis) => void): void {
    this.overlayDraw = fn;
  }
  setStatusRenderer(fn: () => void): void {
    this.statusRender = fn;
  }

  async init(): Promise<void> {
    this.store.status.cameraPermission = await this.devices.queryPermission('camera');
    this.store.status.micPermission = await this.devices.queryPermission('microphone');
    await this.refreshDevices();
    this.devices.onDeviceChange(() => void this.handleDeviceChange());
    this.startLoop();
    this.store.notifyStatus();
  }

  async refreshDevices(): Promise<void> {
    const lists = await this.devices.enumerate();
    this.store.status.devices = lists;
    this.store.notifyStatus();
  }

  private async handleDeviceChange(): Promise<void> {
    const prev = this.store.status.devices;
    const prevInputs = new Set(prev.inputs.map((d) => d.deviceId));
    const prevCams = new Set(prev.cameras.map((d) => d.deviceId));
    await this.refreshDevices();
    const now = this.store.status.devices;
    const sel = this.store.config.devices;

    // Warn if a selected, in-use device disappeared.
    if (sel.inputId && !now.inputs.some((d) => d.deviceId === sel.inputId)) {
      this.store.addError('The selected microphone was disconnected. Pick another input.');
      this.store.status.micPermission = 'prompt';
      this.store.status.diagnostics.microphone = 'error';
    }
    if (sel.cameraId && !now.cameras.some((d) => d.deviceId === sel.cameraId)) {
      this.store.addError('The selected camera was disconnected. Pick another camera.');
      this.store.status.diagnostics.camera = 'error';
    }
    void prevInputs;
    void prevCams;
    this.store.notifyStatus();
  }

  // ---------------------------------------------------------------------------
  // Camera / tracking
  // ---------------------------------------------------------------------------

  async startCamera(): Promise<void> {
    if (this.store.status.demoMode) return;
    this.store.status.diagnostics.camera = 'starting';
    this.store.notifyStatus();
    try {
      const stream = await this.devices.getCameraStream(this.store.config.devices.cameraId);
      this.cameraStream = stream;
      if (this.video) {
        this.video.srcObject = stream;
        await this.video.play().catch(() => undefined);
      }
      this.store.status.cameraPermission = 'granted';
      this.store.status.diagnostics.camera = 'live';
      // Persist the actual device id chosen.
      const track = stream.getVideoTracks()[0];
      const id = track?.getSettings().deviceId;
      if (id) this.store.updateConfig((c) => (c.devices.cameraId = id));
      await this.refreshDevices();
      await this.ensureTracker();
    } catch (err) {
      this.store.status.diagnostics.camera = 'error';
      const name = (err as { name?: string }).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.store.status.cameraPermission = 'denied';
      }
      this.store.addError(`Camera: ${describeMediaError(err)}`);
    }
    this.store.notifyStatus();
  }

  private async ensureTracker(): Promise<void> {
    if (this.tracker.isReady()) return;
    if (!this.trackerInitPromise) {
      this.trackerInitPromise = this.tracker.init().catch((err) => {
        this.store.addError(
          `Hand tracking failed to load (${(err as Error).message}). Try Demo mode.`,
        );
        this.trackerInitPromise = null;
        throw err;
      });
    }
    await this.trackerInitPromise;
  }

  stopCamera(): void {
    this.cameraStream?.getTracks().forEach((t) => t.stop());
    this.cameraStream = null;
    if (this.video) this.video.srcObject = null;
    this.store.status.diagnostics.camera = 'off';
    this.store.notifyStatus();
  }

  // ---------------------------------------------------------------------------
  // Audio
  // ---------------------------------------------------------------------------

  async startAudio(): Promise<void> {
    this.store.status.engine = 'starting';
    this.store.status.diagnostics.engine = 'starting';
    this.store.notifyStatus();
    try {
      if (!this.engine) this.engine = new AudioEngine();
      if (this.store.status.demoMode) {
        this.demo.attachAudio(this.engine);
        this.store.status.diagnostics.microphone = 'live';
      } else {
        const stream = await this.devices.getMicStream(this.store.config.devices.inputId);
        this.micStream = stream;
        this.engine.setMicStream(stream);
        this.store.status.micPermission = 'granted';
        this.store.status.diagnostics.microphone = 'live';
        const id = stream.getAudioTracks()[0]?.getSettings().deviceId;
        if (id) this.store.updateConfig((c) => (c.devices.inputId = id));
        await this.refreshDevices();
      }
      this.applyConfigToEngine();
      await this.engine.start();
      if (this.store.config.devices.outputId) {
        await this.setOutputDevice(this.store.config.devices.outputId);
      }
      this.store.status.engine = 'running';
      this.store.status.diagnostics.engine = 'running';
    } catch (err) {
      this.store.status.engine = 'error';
      this.store.status.diagnostics.engine = 'error';
      const name = (err as { name?: string }).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        this.store.status.micPermission = 'denied';
      }
      this.store.addError(`Audio: ${describeMediaError(err)}`);
    }
    this.store.notifyStatus();
  }

  async stopAudio(): Promise<void> {
    if (!this.engine) return;
    await this.engine.stop();
    this.store.status.engine = 'stopped';
    this.store.status.diagnostics.engine = 'stopped';
    this.store.status.inputLevel = 0;
    this.store.status.outputLevel = 0;
    this.store.notifyStatus();
  }

  async setOutputDevice(deviceId: string | null): Promise<void> {
    this.store.updateConfig((c) => (c.devices.outputId = deviceId));
    if (!this.engine) return;
    try {
      await this.engine.setOutputDevice(deviceId);
    } catch (err) {
      this.store.addError((err as Error).message);
    }
  }

  applyConfigToEngine(): void {
    if (!this.engine) return;
    const c = this.store.config;
    this.engine.applyVocoder(c.vocoder);
    this.engine.applyEffects(c.effects);
    this.engine.applyInput(c.input);
    this.engine.applyMaster(c.master);
    const active = this.activeVoicing();
    this.engine.setCarrierWave(active.waveform);
    this.applyMode(this.store.status.activeMode);
    this.recomputeCarrier(true);
    this.syncGestureOptions();
  }

  syncGestureOptions(): void {
    const g = this.store.config.gesture;
    this.leftStab.setOptions({ holdMs: g.holdMs, confidenceThreshold: g.confidenceThreshold });
    this.rightStab.setOptions({ holdMs: g.holdMs, confidenceThreshold: g.confidenceThreshold });
    this.pitch.setOptions({
      minConfidence: g.pitchMinConfidence,
      smoothing: g.pitchSmoothing,
    });
  }

  private activeVoicing() {
    const slot = this.store.status.activeVoicing;
    return this.store.config.voicings[slot - 1] ?? this.store.config.voicings[0];
  }

  private detectedTonicMidi(): number | null {
    const m = this.pitch.getSnapshotMidi();
    return m == null ? null : Math.round(m);
  }

  /** Current tracked tonic (rounded MIDI) for the voicing editor preview, or null. */
  getDetectedTonicMidi(): number | null {
    return this.detectedTonicMidi();
  }

  recomputeCarrier(force = false): void {
    if (!this.engine) return;
    const v = this.activeVoicing();
    const resolved = resolveVoicing(v, this.detectedTonicMidi());
    const key = `${v.id}:${resolved.notes.join(',')}:${v.waveform}`;
    if (!force && key === this.lastCarrierKey) return;
    this.lastCarrierKey = key;
    this.engine.setCarrierWave(v.waveform);
    if (resolved.notes.length > 0) this.engine.setCarrierNotes(resolved.notes);
  }

  // ---------------------------------------------------------------------------
  // Mode / voicing actions (manual + gesture-driven share these)
  // ---------------------------------------------------------------------------

  applyMode(mode: AudioMode): void {
    this.store.status.activeMode = mode;
    this.engine?.setMode(mode);
    this.store.notifyStatus();
  }

  setModeManual(mode: AudioMode): void {
    this.leftStab.force(GESTURE_BY_MODE[mode]);
    this.applyMode(mode);
  }

  applyVoicing(slot: number): void {
    this.store.status.activeVoicing = slot;
    this.store.updateConfig((c) => (c.ui.activeVoicing = slot));
    this.recomputeCarrier(true);
    this.store.notifyStatus();
  }

  setVoicingManual(slot: number): void {
    this.rightStab.force(slot);
    this.applyVoicing(slot);
  }

  previewVoicing(slot: number): void {
    const v = this.store.config.voicings[slot - 1];
    if (!v) return;
    const resolved = resolveVoicing(v, this.detectedTonicMidi());
    if (!this.engine) this.engine = new AudioEngine();
    void this.engine.start();
    if (resolved.notes.length > 0) this.engine.previewChord(resolved.notes, v.waveform);
  }

  // ---------------------------------------------------------------------------
  // Demo mode
  // ---------------------------------------------------------------------------

  async setDemoMode(on: boolean): Promise<void> {
    this.store.status.demoMode = on;
    this.store.updateConfig((c) => (c.ui.demoMode = on));
    if (on) {
      this.stopCamera();
      this.store.status.diagnostics.camera = 'off';
      if (this.engine && this.store.status.engine === 'running') {
        this.demo.attachAudio(this.engine);
      }
    } else {
      this.demo.detachAudio();
      if (this.engine && this.micStream) this.engine.setMicStream(this.micStream);
    }
    this.store.notifyStatus();
  }

  toggleGestureEnabled(on: boolean): void {
    this.store.updateConfig((c) => (c.gesture.enabled = on));
    this.store.notifyStatus();
  }

  // ---------------------------------------------------------------------------
  // The single analysis / render loop
  // ---------------------------------------------------------------------------

  private startLoop(): void {
    if (this.rafId != null) return;
    const loop = (now: number) => {
      this.tick(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private tick(now: number): void {
    const s = this.store;
    const dt = this.lastFrame ? now - this.lastFrame : 16;
    this.lastFrame = now;
    if (dt > 0) this.fpsEma = this.fpsEma * 0.9 + (1000 / dt) * 0.1;

    // 1) Acquire hands.
    let hands: HandsAnalysis = { left: null, right: null };
    try {
      if (s.status.demoMode) {
        hands = classifyHands(this.demo.sampleHands(), s.config.gesture.swapHands);
      } else if (this.tracker.isReady() && this.video && this.video.readyState >= 2) {
        const raw = this.tracker.detect(this.video, now);
        hands = classifyHands(raw.hands, s.config.gesture.swapHands);
      }
    } catch {
      /* detection hiccup — keep last settings */
    }

    // 2) Update hand status + feed stabilizers.
    this.updateHand('left', hands.left, now);
    this.updateHand('right', hands.right, now);

    // 3) Pitch tracking from the engine's input frame.
    if (this.engine && s.status.engine === 'running') {
      const frame = this.engine.readInputFrame();
      const res = detectPitchYin(frame, { sampleRate: this.engine.sampleRate });
      const tracked = this.pitch.update(res, now);
      s.status.detectedPitchHz = tracked.frequency;
      s.status.detectedPitchNote = tracked.midi == null ? null : midiToNoteName(tracked.midi);
      s.status.pitchVoiced = tracked.voiced;
      s.status.diagnostics.pitchConfidence = tracked.confidence;

      this.recomputeCarrier();

      // 4) Meters + protection.
      s.status.inputLevel = this.engine.getInputLevel();
      s.status.outputLevel = this.engine.getOutputLevel();
      s.status.clipping = this.engine.isClipping();
      s.status.feedbackRisk =
        s.status.clipping ||
        (s.config.input.dryMonitorEnabled && s.status.outputLevel > 0.9 && !s.config.ui.headphoneAck);
      s.status.diagnostics.latencyMs = this.engine.getLatencyMs();
    }
    s.status.diagnostics.gestureConfidence = Math.max(
      s.status.left.confidence,
      s.status.right.confidence,
    );
    s.status.diagnostics.fps = Math.round(this.fpsEma);

    // 5) Draw overlay + throttled status render.
    this.overlayDraw?.(hands);
    if (now - this.lastStatusRender > 66) {
      this.lastStatusRender = now;
      this.statusRender?.();
    }
  }

  private updateHand(role: 'left' | 'right', analysis: HandsAnalysis['left'], now: number): void {
    const s = this.store.status[role];
    const enabled = this.store.config.gesture.enabled;
    if (role === 'left') {
      const gesture = analysis && analysis.gesture !== 'unknown' ? (analysis.gesture as LeftGesture) : null;
      s.present = !!analysis;
      s.gesture = analysis ? analysis.gesture : 'none';
      s.confidence = analysis ? analysis.confidence : 0;
      if (enabled) {
        const r = this.leftStab.update(gesture, analysis?.confidence ?? 0, now);
        s.candidate = r.candidate;
        s.candidateProgress = r.progress;
        if (r.changed && r.committed) {
          const mode = MODE_BY_GESTURE[r.committed];
          if (mode) this.applyMode(mode);
        }
      } else {
        s.candidate = null;
        s.candidateProgress = 0;
      }
    } else {
      const slot = analysis ? rightGestureToSlot(analysis.gesture as never) : null;
      s.present = !!analysis;
      s.gesture = analysis ? analysis.gesture : 'none';
      s.confidence = analysis ? analysis.confidence : 0;
      if (enabled) {
        const r = this.rightStab.update(slot, analysis?.confidence ?? 0, now);
        s.candidate = r.candidate == null ? null : `Voicing ${r.candidate}`;
        s.candidateProgress = r.progress;
        if (r.changed && r.committed) this.applyVoicing(r.committed);
      } else {
        s.candidate = null;
        s.candidateProgress = 0;
      }
    }
  }
}
