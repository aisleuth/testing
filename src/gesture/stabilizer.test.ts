import { describe, it, expect } from 'vitest';
import { GestureStabilizer } from './stabilizer.ts';

describe('GestureStabilizer', () => {
  const opts = { holdMs: 200, confidenceThreshold: 0.6 };

  it('commits a new value only after the hold duration', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    expect(s.update('b', 0.9, 0).changed).toBe(false);
    expect(s.update('b', 0.9, 100).changed).toBe(false);
    expect(s.getCommitted()).toBe('a');
    const r = s.update('b', 0.9, 200);
    expect(r.changed).toBe(true);
    expect(r.committed).toBe('b');
  });

  it('resets the hold timer if the candidate changes mid-hold', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.update('b', 0.9, 0);
    s.update('c', 0.9, 100); // candidate switches to c, timer restarts
    expect(s.update('c', 0.9, 250).changed).toBe(false); // only 150ms of c
    expect(s.update('c', 0.9, 300).changed).toBe(true); // 200ms of c
    expect(s.getCommitted()).toBe('c');
  });

  it('ignores low-confidence samples and retains the last value', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.update('b', 0.3, 0);
    s.update('b', 0.3, 500);
    expect(s.getCommitted()).toBe('a'); // low confidence never commits
  });

  it('retains the last committed value when the hand disappears (null)', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.update('b', 0.9, 0);
    s.update('b', 0.9, 200); // commit b
    expect(s.getCommitted()).toBe('b');
    // Hand disappears for a while.
    s.update(null, 0, 300);
    s.update(null, 0, 1000);
    expect(s.getCommitted()).toBe('b'); // not reset to null
  });

  it('a brief dropout does not reset an in-progress candidate to committed', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.update('b', 0.9, 0);
    s.update(null, 0, 50); // dropout cancels candidate
    // b must build up its hold again from scratch
    s.update('b', 0.9, 100);
    expect(s.update('b', 0.9, 250).changed).toBe(false);
    expect(s.update('b', 0.9, 300).changed).toBe(true);
  });

  it('reports candidate progress for UI feedback', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.update('b', 0.9, 0);
    const r = s.update('b', 0.9, 100);
    expect(r.candidate).toBe('b');
    expect(r.progress).toBeCloseTo(0.5, 2);
  });

  it('force() sets the value immediately (manual control)', () => {
    const s = new GestureStabilizer<string>(opts, 'a');
    s.force('z');
    expect(s.getCommitted()).toBe('z');
  });
});
