// Pure note / MIDI / frequency utilities. No DOM, no audio — fully testable.

export const NOTE_NAMES_SHARP = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export const NOTE_NAMES_FLAT = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

const PITCH_CLASS: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** Standard concert-pitch reference: A4 = 440 Hz = MIDI 69. */
export const A4_MIDI = 69;
export const A4_HZ = 440;

/** MIDI note number -> frequency in Hz. */
export function midiToFreq(midi: number, a4 = A4_HZ): number {
  return a4 * Math.pow(2, (midi - A4_MIDI) / 12);
}

/** Frequency in Hz -> (fractional) MIDI note number. */
export function freqToMidi(freq: number, a4 = A4_HZ): number {
  return A4_MIDI + 12 * Math.log2(freq / a4);
}

/** Round a frequency to the nearest tempered MIDI note. */
export function freqToNearestMidi(freq: number, a4 = A4_HZ): number {
  return Math.round(freqToMidi(freq, a4));
}

/**
 * Parse a note name like "C4", "F#3", "Bb5" into a MIDI number.
 * Uses scientific pitch notation where C4 = 60 (MIDI).
 * Returns null when the string is not a valid note name.
 */
export function noteNameToMidi(name: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]*)(-?\d+)$/.exec(name.trim());
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const accidentals = m[2];
  const octave = parseInt(m[3], 10);
  let semis = PITCH_CLASS[letter];
  if (semis === undefined) return null;
  for (const ch of accidentals) {
    if (ch === '#' || ch === '♯') semis += 1;
    else if (ch === 'b' || ch === '♭') semis -= 1;
  }
  // C4 = MIDI 60 -> midi = (octave + 1) * 12 + pitchClass
  return (octave + 1) * 12 + semis;
}

/** MIDI number -> note name like "C#4". `flats` chooses accidental spelling. */
export function midiToNoteName(midi: number, flats = false): string {
  const rounded = Math.round(midi);
  const pc = ((rounded % 12) + 12) % 12;
  const octave = Math.floor(rounded / 12) - 1;
  const names = flats ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  return `${names[pc]}${octave}`;
}

/** Pitch-class (0-11) of a note letter+accidental string like "C", "F#", "Bb". */
export function pitchClassOf(name: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]*)$/.exec(name.trim());
  if (!m) return null;
  let semis = PITCH_CLASS[m[1].toUpperCase()];
  if (semis === undefined) return null;
  for (const ch of m[2]) {
    if (ch === '#' || ch === '♯') semis += 1;
    else if (ch === 'b' || ch === '♭') semis -= 1;
  }
  return ((semis % 12) + 12) % 12;
}

/** Clamp a MIDI value to the audible/practical range. */
export function clampMidi(midi: number): number {
  return Math.max(0, Math.min(127, midi));
}
