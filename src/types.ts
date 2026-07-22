// Shared application types: persisted configuration and runtime status.

import type { VoicingDefinition } from './music/voicing.ts';

/** Left-hand audio routing modes. */
export type AudioMode = 'mute' | 'vocoder-reverb' | 'vocoder-dry' | 'mic-reverb';

export const AUDIO_MODE_LABELS: Record<AudioMode, string> = {
  mute: 'Muted',
  'vocoder-reverb': 'Vocoder + Reverb',
  'vocoder-dry': 'Vocoder (dry)',
  'mic-reverb': 'Mic + Reverb',
};

export interface VocoderConfig {
  bands: number; // 8 | 16 | 24 | 32
  response: number; // 0..1 envelope speed
  formantShift: number; // -12..+12 semitones
  carrierBrightness: number; // 0..1 carrier low-pass
  voicedUnvoiced: number; // 0..1 tonal<->breathy balance
  sibilance: number; // 0..1 high-noise/consonant amount
  level: number; // 0..1 vocoder output level
  eqLow: number; // dB, -18..+18
  eqMid: number; // dB
  eqHigh: number; // dB
}

export interface ReverbConfig {
  size: number; // 0..1
  decay: number; // 0..1
  tone: number; // 0..1 (damping / brightness)
  wet: number; // 0..1
}

export interface DelayConfig {
  timeMs: number; // 20..1000
  feedback: number; // 0..0.95
  filter: number; // 0..1 (low-pass on feedback)
  sync: boolean;
  division: '1/4' | '1/8' | '1/8d' | '1/16' | '1/8t';
  tempo: number; // BPM for sync
  wet: number; // 0..1
}

export interface EffectsConfig {
  reverb: ReverbConfig;
  delay: DelayConfig;
}

export interface InputConfig {
  gain: number; // 0..2 linear
  dryMonitor: number; // 0..1 dry mic monitoring level
  dryMonitorEnabled: boolean;
}

export interface MasterConfig {
  volume: number; // 0..1
  limiter: boolean;
}

export interface GestureConfig {
  confidenceThreshold: number; // 0..1
  holdMs: number; // 120..500
  swapHands: boolean;
  enabled: boolean; // gesture control on/off (manual override still works)
  pitchSmoothing: number; // 0..1
  pitchMinConfidence: number; // 0..1
}

export interface DeviceSelection {
  cameraId: string | null;
  inputId: string | null;
  outputId: string | null;
}

export interface UiPrefs {
  showLandmarks: boolean;
  headphoneAck: boolean; // user acknowledged the headphone warning
  activeVoicing: number; // last active slot 1..5
  demoMode: boolean;
}

/** The complete persisted configuration. */
export interface AppConfig {
  version: number;
  voicings: VoicingDefinition[];
  vocoder: VocoderConfig;
  effects: EffectsConfig;
  input: InputConfig;
  master: MasterConfig;
  gesture: GestureConfig;
  devices: DeviceSelection;
  ui: UiPrefs;
}

// ---- Runtime status (not persisted) ----

export type PermissionStatus = 'unknown' | 'prompt' | 'granted' | 'denied';

export type EngineStatus = 'stopped' | 'starting' | 'running' | 'error';

export interface DeviceInfo {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface HandStatus {
  present: boolean;
  gesture: string;
  confidence: number;
  candidate: string | null;
  candidateProgress: number;
}

export interface DiagnosticStatus {
  camera: 'off' | 'starting' | 'live' | 'error';
  microphone: 'off' | 'live' | 'error';
  engine: EngineStatus;
  gestureConfidence: number;
  pitchConfidence: number;
  latencyMs: number | null;
  fps: number;
}

export interface RuntimeStatus {
  cameraPermission: PermissionStatus;
  micPermission: PermissionStatus;
  engine: EngineStatus;
  demoMode: boolean;
  activeMode: AudioMode;
  activeVoicing: number;
  left: HandStatus;
  right: HandStatus;
  detectedPitchHz: number | null;
  detectedPitchNote: string | null;
  pitchVoiced: boolean;
  inputLevel: number;
  outputLevel: number;
  clipping: boolean;
  feedbackRisk: boolean;
  devices: {
    cameras: DeviceInfo[];
    inputs: DeviceInfo[];
    outputs: DeviceInfo[];
  };
  errors: string[];
  diagnostics: DiagnosticStatus;
}
