import { describe, it, expect, beforeEach } from 'vitest';
import { loadConfig, saveConfig, clearConfig } from './persistence.ts';
import { defaultConfig } from './defaults.ts';

// Minimal localStorage shim for the Node test environment.
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
});

describe('persistence', () => {
  it('returns defaults when nothing is stored', () => {
    const c = loadConfig();
    expect(c.master.volume).toBeCloseTo(defaultConfig().master.volume);
    expect(c.voicings).toHaveLength(5);
  });

  it('round-trips a saved config', () => {
    const c = defaultConfig();
    c.master.volume = 0.42;
    c.gesture.holdMs = 333;
    c.voicings[0].name = 'My Chord';
    saveConfig(c);
    const loaded = loadConfig();
    expect(loaded.master.volume).toBeCloseTo(0.42);
    expect(loaded.gesture.holdMs).toBe(333);
    expect(loaded.voicings[0].name).toBe('My Chord');
  });

  it('fills missing fields from defaults (forward-compat)', () => {
    // Simulate an older/partial saved payload.
    localStorage.setItem(
      'gesture-vocoder:config:v1',
      JSON.stringify({ master: { volume: 0.1 } }),
    );
    const loaded = loadConfig();
    expect(loaded.master.volume).toBeCloseTo(0.1);
    // A field absent from the payload should equal the default.
    expect(loaded.vocoder.bands).toBe(defaultConfig().vocoder.bands);
    expect(loaded.gesture.confidenceThreshold).toBeCloseTo(
      defaultConfig().gesture.confidenceThreshold,
    );
  });

  it('ignores corrupt JSON and returns defaults', () => {
    localStorage.setItem('gesture-vocoder:config:v1', '{not valid json');
    const loaded = loadConfig();
    expect(loaded.voicings).toHaveLength(5);
  });

  it('clearConfig removes stored data', () => {
    saveConfig(defaultConfig());
    clearConfig();
    expect(localStorage.getItem('gesture-vocoder:config:v1')).toBeNull();
  });
});
