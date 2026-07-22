// Derives the single most important "app state" descriptor from runtime status,
// covering every required state so the UI can communicate what the app currently
// sees, hears and outputs.

import type { RuntimeStatus, AppConfig } from '../types.ts';

export type AppStateKey =
  | 'first-launch'
  | 'waiting-permissions'
  | 'permission-denied'
  | 'no-camera'
  | 'no-microphone'
  | 'device-disconnected'
  | 'engine-stopped'
  | 'demo'
  | 'no-hands'
  | 'one-hand'
  | 'both-hands'
  | 'low-confidence'
  | 'clipping'
  | 'normal';

export interface AppStateDescriptor {
  key: AppStateKey;
  severity: 'info' | 'good' | 'warn' | 'error';
  title: string;
  message: string;
  /** Whether this should be shown as a prominent banner over the camera. */
  banner: boolean;
}

export function deriveAppState(status: RuntimeStatus, config: AppConfig): AppStateDescriptor {
  const started = status.engine === 'running' || status.diagnostics.camera === 'live';

  if (status.clipping || status.feedbackRisk) {
    return {
      key: 'clipping',
      severity: 'error',
      title: 'Output hot — feedback / clipping risk',
      message:
        'The output is near full scale. Lower master or input gain, use headphones, or turn off dry monitoring. The limiter is protecting your output.',
      banner: true,
    };
  }

  if (status.cameraPermission === 'denied' || status.micPermission === 'denied') {
    return {
      key: 'permission-denied',
      severity: 'error',
      title: 'Permission denied',
      message:
        'Camera and/or microphone access was blocked. Enable them in Chrome’s site settings (padlock icon), then use the Retry buttons — no reload needed. Or switch to Demo mode.',
      banner: true,
    };
  }

  if (status.demoMode) {
    return {
      key: 'demo',
      severity: 'info',
      title: 'Demo mode',
      message: 'Simulated hands, pitch and levels drive the real audio engine. No camera or microphone is used.',
      banner: !started,
    };
  }

  if (status.diagnostics.camera === 'error' || status.diagnostics.microphone === 'error') {
    return {
      key: 'device-disconnected',
      severity: 'warn',
      title: 'A device was disconnected',
      message: 'Reselect an available camera or microphone in Audio & devices, then Retry. Your settings are kept.',
      banner: true,
    };
  }

  if (status.devices.cameras.length === 0 && !status.demoMode) {
    return {
      key: 'no-camera',
      severity: 'warn',
      title: 'No camera found',
      message: 'Connect a webcam and click Retry camera, or use Demo mode to explore the app.',
      banner: true,
    };
  }

  if (status.engine === 'stopped') {
    return {
      key: 'engine-stopped',
      severity: 'info',
      title: 'Audio engine stopped',
      message: 'Put on headphones, then press Start audio to begin. The vocoder is silent until then.',
      banner: !started,
    };
  }

  if (status.micPermission !== 'granted' && status.engine !== 'running') {
    return {
      key: 'waiting-permissions',
      severity: 'info',
      title: 'Waiting for permissions',
      message: 'Allow camera and microphone access when Chrome asks. Nothing is recorded or uploaded.',
      banner: !started,
    };
  }

  if (status.devices.inputs.length === 0) {
    return {
      key: 'no-microphone',
      severity: 'warn',
      title: 'No microphone found',
      message: 'Connect a microphone or audio interface and Retry, or use Demo mode.',
      banner: true,
    };
  }

  const both = status.left.present && status.right.present;
  const one = status.left.present !== status.right.present;
  const lowConf =
    (status.left.present || status.right.present) &&
    status.diagnostics.gestureConfidence < config.gesture.confidenceThreshold;

  if (!status.left.present && !status.right.present) {
    return {
      key: 'no-hands',
      severity: 'info',
      title: 'No hands detected',
      message: 'Raise your hands into view. The last settings are held until a new stable gesture is seen.',
      banner: false,
    };
  }
  if (lowConf) {
    return {
      key: 'low-confidence',
      severity: 'warn',
      title: 'Low-confidence gesture',
      message: 'Hold your hand steadier or improve lighting. Settings will not change until recognition is confident.',
      banner: false,
    };
  }
  if (one) {
    return {
      key: 'one-hand',
      severity: 'good',
      title: 'One hand detected',
      message: 'Both hands can be used at once — left controls effects, right selects voicings.',
      banner: false,
    };
  }
  if (both) {
    return {
      key: 'both-hands',
      severity: 'good',
      title: 'Both hands detected',
      message: 'Performing normally.',
      banner: false,
    };
  }

  return {
    key: 'normal',
    severity: 'good',
    title: 'Ready',
    message: 'Performing normally.',
    banner: false,
  };
}
