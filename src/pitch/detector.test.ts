import { describe, it, expect } from 'vitest';
import { detectPitchYin, generateSine } from './detector.ts';
import { PitchTracker } from './tracker.ts';

const SR = 44100;

describe('detectPitchYin', () => {
  it('detects a 220 Hz sine accurately', () => {
    const buf = generateSine(220, SR, 2048);
    const r = detectPitchYin(buf, { sampleRate: SR });
    expect(r.voiced).toBe(true);
    expect(r.frequency).toBeCloseTo(220, 0);
    expect(r.confidence).toBeGreaterThan(0.8);
  });

  it('detects a 440 Hz sine accurately', () => {
    const buf = generateSine(440, SR, 2048);
    const r = detectPitchYin(buf, { sampleRate: SR });
    expect(r.frequency).toBeCloseTo(440, 0);
  });

  it('detects a low male-voice fundamental (~110 Hz)', () => {
    const buf = generateSine(110, SR, 4096);
    const r = detectPitchYin(buf, { sampleRate: SR });
    expect(r.frequency).toBeCloseTo(110, 0);
  });

  it('reports unvoiced for silence', () => {
    const buf = new Float32Array(2048); // all zeros
    const r = detectPitchYin(buf, { sampleRate: SR });
    expect(r.voiced).toBe(false);
    expect(r.frequency).toBe(0);
  });

  it('reports unvoiced/low-confidence for white noise', () => {
    const buf = new Float32Array(2048);
    let seed = 1;
    for (let i = 0; i < buf.length; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      buf[i] = (seed / 0x7fffffff) * 2 - 1;
    }
    const r = detectPitchYin(buf, { sampleRate: SR });
    // Noise should not produce a high-confidence stable pitch.
    expect(r.confidence).toBeLessThan(0.9);
  });
});

describe('PitchTracker', () => {
  const opts = { minConfidence: 0.6, smoothing: 0.4, holdMs: 300 };

  it('tracks and smooths a voiced pitch', () => {
    const t = new PitchTracker(opts);
    const r = t.update({ frequency: 220, confidence: 0.9, rms: 0.2, voiced: true }, 0);
    expect(r.voiced).toBe(true);
    expect(r.frequency).toBeCloseTo(220, 0);
  });

  it('holds the last reliable pitch during a brief unvoiced gap', () => {
    const t = new PitchTracker(opts);
    t.update({ frequency: 330, confidence: 0.9, rms: 0.2, voiced: true }, 0);
    const gap = t.update({ frequency: 0, confidence: 0, rms: 0, voiced: false }, 100);
    expect(gap.holding).toBe(true);
    expect(gap.frequency).toBeCloseTo(330, 0); // retained, not dropped to null
  });

  it('does not accept low-confidence samples', () => {
    const t = new PitchTracker(opts);
    const r = t.update({ frequency: 440, confidence: 0.2, rms: 0.2, voiced: true }, 0);
    expect(r.voiced).toBe(false);
    expect(r.frequency).toBeNull();
  });

  it('smooths toward a new pitch rather than jumping', () => {
    const t = new PitchTracker({ ...opts, smoothing: 0.25 });
    t.update({ frequency: 220, confidence: 0.9, rms: 0.2, voiced: true }, 0);
    const r = t.update({ frequency: 261.6, confidence: 0.9, rms: 0.2, voiced: true }, 20);
    // Should be between the two, not fully at the target.
    expect(r.frequency!).toBeGreaterThan(220);
    expect(r.frequency!).toBeLessThan(261.6);
  });
});
