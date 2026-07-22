// Central application state. `config` is the persisted, user-editable settings;
// `status` is high-frequency runtime state read directly by the render loop
// (never through subscriptions, to avoid per-frame churn).

import type { AppConfig, RuntimeStatus } from '../types.ts';
import { loadConfig, makeDebouncedSaver, saveConfig } from './persistence.ts';

function initialStatus(): RuntimeStatus {
  const emptyHand = {
    present: false,
    gesture: 'none',
    confidence: 0,
    candidate: null,
    candidateProgress: 0,
  };
  return {
    cameraPermission: 'unknown',
    micPermission: 'unknown',
    engine: 'stopped',
    demoMode: false,
    activeMode: 'vocoder-reverb',
    activeVoicing: 1,
    left: { ...emptyHand },
    right: { ...emptyHand },
    detectedPitchHz: null,
    detectedPitchNote: null,
    pitchVoiced: false,
    inputLevel: 0,
    outputLevel: 0,
    clipping: false,
    feedbackRisk: false,
    devices: { cameras: [], inputs: [], outputs: [] },
    errors: [],
    diagnostics: {
      camera: 'off',
      microphone: 'off',
      engine: 'stopped',
      gestureConfidence: 0,
      pitchConfidence: 0,
      latencyMs: null,
      fps: 0,
    },
  };
}

type Listener = () => void;

export class Store {
  config: AppConfig;
  status: RuntimeStatus;

  private configListeners = new Set<Listener>();
  private statusListeners = new Set<Listener>();
  private debouncedSave = makeDebouncedSaver();

  constructor() {
    this.config = loadConfig();
    this.status = initialStatus();
    this.status.demoMode = this.config.ui.demoMode;
    this.status.activeVoicing = this.config.ui.activeVoicing;
  }

  /** Subscribe to configuration changes (control edits, gesture-driven changes). */
  onConfigChange(fn: Listener): () => void {
    this.configListeners.add(fn);
    return () => this.configListeners.delete(fn);
  }

  /** Subscribe to structural status changes (permission/engine/device changes). */
  onStatusChange(fn: Listener): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  /** Mutate config, notify listeners, and persist (debounced). */
  updateConfig(mutator: (c: AppConfig) => void, persist = true): void {
    mutator(this.config);
    for (const fn of this.configListeners) fn();
    if (persist) this.debouncedSave(this.config);
  }

  /** Force an immediate save (e.g. before unload). */
  flush(): void {
    saveConfig(this.config);
  }

  /** Notify structural status subscribers (call after non-per-frame changes). */
  notifyStatus(): void {
    for (const fn of this.statusListeners) fn();
  }

  addError(message: string): void {
    if (!this.status.errors.includes(message)) {
      this.status.errors.push(message);
      this.notifyStatus();
    }
  }

  clearErrors(): void {
    if (this.status.errors.length > 0) {
      this.status.errors = [];
      this.notifyStatus();
    }
  }
}
