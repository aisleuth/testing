import { describe, it, expect } from 'vitest';
import {
  resolveVoicing,
  validateRoman,
  validateNoteName,
  defaultVoicings,
  type VoicingDefinition,
} from './voicing.ts';
import { midiToNoteName } from './notes.ts';

function base(): VoicingDefinition {
  return {
    id: 1,
    name: 'test',
    color: '#fff',
    mode: 'fixed-tonic',
    key: { tonic: 'C', octave: 3, mode: 'major' },
    roman: 'I',
    manualMidi: null,
    intervals: [0, 4, 7],
    octaveShift: 0,
    inversion: 0,
    spread: 0,
    waveform: 'sawtooth',
    brightness: 0.5,
  };
}

describe('resolveVoicing (fixed-tonic)', () => {
  it('resolves C major I to C3-E3-G3', () => {
    const r = resolveVoicing(base(), null);
    expect(r.error).toBeNull();
    // C3 = 48
    expect(r.notes).toEqual([48, 52, 55]);
    expect(r.noteNames).toEqual(['C3', 'E3', 'G3']);
    expect(r.symbol).toBe('I');
  });

  it('resolves V7 in C major to G-B-D-F', () => {
    const v = { ...base(), roman: 'V7' };
    const r = resolveVoicing(v, null);
    // G3=55, B3=59, D4=62, F4=65
    expect(r.notes).toEqual([55, 59, 62, 65]);
  });

  it('applies octave shift', () => {
    const v = { ...base(), octaveShift: 1 };
    const r = resolveVoicing(v, null);
    expect(r.notes).toEqual([60, 64, 67]);
  });

  it('applies inversion (bass moves up an octave)', () => {
    const v = { ...base(), inversion: 1 };
    const r = resolveVoicing(v, null);
    // C moves up: E3, G3, C4 -> 52, 55, 60
    expect(r.notes).toEqual([52, 55, 60]);
  });

  it('honours manual piano-roll notes over Roman input', () => {
    const v = { ...base(), manualMidi: [60, 63, 67] };
    const r = resolveVoicing(v, null);
    expect(r.notes).toEqual([60, 63, 67]);
    expect(r.symbol).toBe('Custom');
  });

  it('reports an error for invalid Roman input', () => {
    const v = { ...base(), roman: 'nope' };
    const r = resolveVoicing(v, null);
    expect(r.error).toBeTruthy();
    expect(r.notes).toEqual([]);
  });
});

describe('resolveVoicing (input-relative)', () => {
  it('builds a chord above the detected pitch', () => {
    const v: VoicingDefinition = { ...base(), mode: 'input-relative', intervals: [0, 4, 7] };
    // detected A3 = 57
    const r = resolveVoicing(v, 57);
    expect(r.notes).toEqual([57, 61, 64]);
    expect(r.usedFallbackTonic).toBe(false);
    expect(midiToNoteName(r.notes[0])).toBe('A3');
  });

  it('falls back to a default tonic for preview when no pitch is tracked', () => {
    const v: VoicingDefinition = { ...base(), mode: 'input-relative', intervals: [0, 7] };
    const r = resolveVoicing(v, null, 60);
    expect(r.usedFallbackTonic).toBe(true);
    expect(r.notes).toEqual([60, 67]);
  });
});

describe('validation helpers', () => {
  it('validates Roman numerals', () => {
    expect(validateRoman('V7', 'major')).toBeNull();
    expect(validateRoman('zzz', 'major')).toBeTruthy();
  });

  it('validates note names', () => {
    expect(validateNoteName('C4')).toBeNull();
    expect(validateNoteName('C')).toBeTruthy();
  });
});

describe('defaultVoicings', () => {
  it('provides five voicings that all resolve', () => {
    const vs = defaultVoicings();
    expect(vs).toHaveLength(5);
    for (const v of vs) {
      const r = resolveVoicing(v, 57);
      expect(r.error).toBeNull();
      expect(r.notes.length).toBeGreaterThan(0);
    }
  });

  it('includes both reference modes', () => {
    const modes = new Set(defaultVoicings().map((v) => v.mode));
    expect(modes.has('fixed-tonic')).toBe(true);
    expect(modes.has('input-relative')).toBe(true);
  });
});
