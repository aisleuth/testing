import { describe, it, expect } from 'vitest';
import {
  midiToFreq,
  freqToMidi,
  freqToNearestMidi,
  noteNameToMidi,
  midiToNoteName,
  pitchClassOf,
} from './notes.ts';

describe('notes', () => {
  it('maps A4 to 440 Hz and MIDI 69', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(freqToMidi(440)).toBeCloseTo(69, 6);
  });

  it('maps middle C4 to MIDI 60 (~261.6 Hz)', () => {
    expect(noteNameToMidi('C4')).toBe(60);
    expect(midiToFreq(60)).toBeCloseTo(261.6256, 3);
  });

  it('round-trips note names', () => {
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(61)).toBe('C#4');
    expect(midiToNoteName(69)).toBe('A4');
    expect(midiToNoteName(70, true)).toBe('Bb4');
  });

  it('parses accidentals and octaves', () => {
    expect(noteNameToMidi('F#3')).toBe(54);
    expect(noteNameToMidi('Bb5')).toBe(82);
    expect(noteNameToMidi('C-1')).toBe(0);
    expect(noteNameToMidi('nonsense')).toBeNull();
  });

  it('snaps frequencies to the nearest MIDI note', () => {
    expect(freqToNearestMidi(261)).toBe(60);
    expect(freqToNearestMidi(445)).toBe(69);
  });

  it('computes pitch classes', () => {
    expect(pitchClassOf('C')).toBe(0);
    expect(pitchClassOf('F#')).toBe(6);
    expect(pitchClassOf('Bb')).toBe(10);
    expect(pitchClassOf('bad')).toBeNull();
  });
});
