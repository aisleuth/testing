import type { AppConfig } from '../types.ts';
import { defaultVoicings } from '../music/voicing.ts';

export const CONFIG_VERSION = 1;

/** Sensible, musical factory defaults. */
export function defaultConfig(): AppConfig {
  return {
    version: CONFIG_VERSION,
    voicings: defaultVoicings(),
    vocoder: {
      bands: 16,
      response: 0.55,
      formantShift: 0,
      carrierBrightness: 0.6,
      voicedUnvoiced: 0.25,
      sibilance: 0.3,
      level: 0.85,
      eqLow: 0,
      eqMid: 0,
      eqHigh: 1.5,
    },
    effects: {
      reverb: { size: 0.55, decay: 0.5, tone: 0.55, wet: 0.28 },
      delay: {
        timeMs: 320,
        feedback: 0.32,
        filter: 0.6,
        sync: false,
        division: '1/8',
        tempo: 120,
        wet: 0.15,
      },
    },
    input: {
      gain: 1,
      dryMonitor: 0.5,
      dryMonitorEnabled: false, // off by default (headphone safety)
    },
    master: {
      volume: 0.8,
      limiter: true,
    },
    gesture: {
      confidenceThreshold: 0.6,
      holdMs: 200,
      swapHands: false,
      enabled: true,
      pitchSmoothing: 0.35,
      pitchMinConfidence: 0.65,
    },
    devices: {
      cameraId: null,
      inputId: null,
      outputId: null,
    },
    ui: {
      showLandmarks: true,
      headphoneAck: false,
      activeVoicing: 1,
      demoMode: false,
    },
  };
}
