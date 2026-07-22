import { describe, it, expect } from 'vitest';
import { parseRoman } from './chords.ts';

describe('parseRoman', () => {
  it('parses a major tonic triad', () => {
    const r = parseRoman('I', 'major');
    expect(r.ok).toBe(true);
    expect(r.chord?.quality).toBe('major');
    expect(r.chord?.intervals).toEqual([0, 4, 7]);
    expect(r.chord?.rootOffsetFromTonic).toBe(0);
  });

  it('lowercase numeral is minor', () => {
    const r = parseRoman('vi', 'major');
    expect(r.chord?.quality).toBe('minor');
    expect(r.chord?.intervals).toEqual([0, 3, 7]);
    // vi in C major -> A, 9 semitones above tonic
    expect(r.chord?.rootOffsetFromTonic).toBe(9);
  });

  it('parses a dominant seventh', () => {
    const r = parseRoman('V7', 'major');
    expect(r.chord?.seventh).toBe('dom');
    expect(r.chord?.intervals).toEqual([0, 4, 7, 10]);
    expect(r.chord?.rootOffsetFromTonic).toBe(7);
  });

  it('parses a major seventh', () => {
    const r = parseRoman('Imaj7', 'major');
    expect(r.chord?.seventh).toBe('maj');
    expect(r.chord?.intervals).toEqual([0, 4, 7, 11]);
  });

  it('parses a diminished triad and fully-diminished seventh', () => {
    const dim = parseRoman('vii°', 'major');
    expect(dim.chord?.quality).toBe('diminished');
    expect(dim.chord?.intervals).toEqual([0, 3, 6]);

    const dim7 = parseRoman('vii°7', 'major');
    expect(dim7.chord?.seventh).toBe('dim');
    expect(dim7.chord?.intervals).toEqual([0, 3, 6, 9]);
  });

  it('parses a half-diminished seventh', () => {
    const r = parseRoman('iiø7', 'major');
    expect(r.chord?.seventh).toBe('half-dim');
    expect(r.chord?.intervals).toEqual([0, 3, 6, 10]);
  });

  it('parses augmented and suspended chords', () => {
    expect(parseRoman('III+', 'major').chord?.intervals).toEqual([0, 4, 8]);
    expect(parseRoman('Isus4', 'major').chord?.intervals).toEqual([0, 5, 7]);
    expect(parseRoman('Isus2', 'major').chord?.intervals).toEqual([0, 2, 7]);
  });

  it('applies leading accidentals to the root', () => {
    const r = parseRoman('bVII', 'major');
    // VII in major is 11 semitones; flat -> 10
    expect(r.chord?.rootOffsetFromTonic).toBe(10);
  });

  it('uses the minor scale for root placement', () => {
    // III in a minor key is 3 semitones above tonic (e.g. Eb in C minor)
    const r = parseRoman('III', 'minor');
    expect(r.chord?.rootOffsetFromTonic).toBe(3);
  });

  it('reads figured-bass inversions', () => {
    expect(parseRoman('I6', 'major').chord?.inversion).toBe(1);
    expect(parseRoman('I64', 'major').chord?.inversion).toBe(2);
    expect(parseRoman('V65', 'major').chord?.inversion).toBe(1);
    expect(parseRoman('V43', 'major').chord?.inversion).toBe(2);
    expect(parseRoman('V42', 'major').chord?.inversion).toBe(3);
    // Seventh present in inversion figures
    expect(parseRoman('V65', 'major').chord?.seventh).toBe('dom');
  });

  it('rejects nonsense', () => {
    expect(parseRoman('', 'major').ok).toBe(false);
    expect(parseRoman('H9', 'major').ok).toBe(false);
    expect(parseRoman('xyz', 'major').ok).toBe(false);
  });
});
