// Voicing definitions and resolution to concrete MIDI pitches. Pure + testable.

import { clampMidi, midiToNoteName, noteNameToMidi, pitchClassOf } from './notes.ts';
import { parseRoman, type KeyMode } from './chords.ts';

export type CarrierWave = 'sawtooth' | 'square' | 'triangle' | 'sine' | 'pulse' | 'supersaw';
export type VoicingMode = 'input-relative' | 'fixed-tonic';

export interface FixedTonicKey {
  /** Tonic note letter+accidental, e.g. "C", "F#", "Bb". */
  tonic: string;
  /** Octave of the tonic in scientific pitch notation (C4 = middle C). */
  octave: number;
  mode: KeyMode;
}

export interface VoicingDefinition {
  id: number;
  name: string;
  color: string;
  mode: VoicingMode;

  // Fixed-tonic settings.
  key: FixedTonicKey;
  roman: string;
  /** When set (piano-roll edit), overrides Roman resolution in fixed-tonic mode. */
  manualMidi: number[] | null;

  // Input-relative settings: semitone offsets from the detected tonic.
  intervals: number[];

  // Shared shaping controls.
  octaveShift: number; // -2 .. +2
  inversion: number; // 0 .. 3 additional inversion on top of any Roman figure
  spread: number; // 0 .. 3 (open-voicing width)

  // Carrier character.
  waveform: CarrierWave;
  brightness: number; // 0..1 per-voicing carrier tone
}

export interface ResolvedVoicing {
  notes: number[]; // MIDI note numbers, ascending
  noteNames: string[];
  symbol: string | null; // resolved chord symbol (fixed-tonic Roman) if applicable
  usedFallbackTonic: boolean;
  error: string | null;
}

/** MIDI number of a fixed-tonic key's tonic. */
export function keyTonicMidi(key: FixedTonicKey): number {
  const pc = pitchClassOf(key.tonic) ?? 0;
  return (key.octave + 1) * 12 + pc;
}

function applyInversion(notes: number[], inversion: number): number[] {
  const out = notes.slice().sort((a, b) => a - b);
  const inv = ((inversion % out.length) + out.length) % out.length;
  for (let k = 0; k < inv; k++) {
    const lowest = out.shift();
    if (lowest === undefined) break;
    out.push(lowest + 12);
  }
  return out.sort((a, b) => a - b);
}

function applySpread(notes: number[], spread: number): number[] {
  if (spread <= 0) return notes.slice();
  const sorted = notes.slice().sort((a, b) => a - b);
  return sorted.map((n, idx) => (idx % 2 === 1 ? n + 12 * spread : n)).sort((a, b) => a - b);
}

/**
 * Resolve a voicing to concrete MIDI notes.
 * @param detectedTonicMidi rounded MIDI of the tracked input pitch, or null.
 * @param fallbackTonicMidi tonic to use for input-relative preview when no pitch is tracked.
 */
export function resolveVoicing(
  v: VoicingDefinition,
  detectedTonicMidi: number | null,
  fallbackTonicMidi = 57, // A3
): ResolvedVoicing {
  let baseNotes: number[] = [];
  let symbol: string | null = null;
  let usedFallbackTonic = false;
  const error: string | null = null;

  if (v.mode === 'fixed-tonic') {
    if (v.manualMidi && v.manualMidi.length > 0) {
      baseNotes = v.manualMidi.slice();
      symbol = 'Custom';
    } else {
      const parsed = parseRoman(v.roman, v.key.mode);
      if (!parsed.ok || !parsed.chord) {
        return {
          notes: [],
          noteNames: [],
          symbol: null,
          usedFallbackTonic: false,
          error: parsed.error ?? 'Invalid chord',
        };
      }
      const tonicMidi = keyTonicMidi(v.key);
      const rootMidi = tonicMidi + parsed.chord.rootOffsetFromTonic;
      baseNotes = parsed.chord.intervals.map((iv) => rootMidi + iv);
      baseNotes = applyInversion(baseNotes, parsed.chord.inversion);
      symbol = parsed.chord.symbol;
    }
  } else {
    let tonic = detectedTonicMidi;
    if (tonic == null) {
      tonic = fallbackTonicMidi;
      usedFallbackTonic = true;
    }
    const rounded = Math.round(tonic);
    baseNotes =
      v.intervals.length > 0 ? v.intervals.map((iv) => rounded + iv) : [rounded];
  }

  // Shared shaping.
  baseNotes = applyInversion(baseNotes, v.inversion);
  baseNotes = applySpread(baseNotes, v.spread);
  baseNotes = baseNotes.map((n) => clampMidi(n + 12 * v.octaveShift));
  baseNotes = Array.from(new Set(baseNotes)).sort((a, b) => a - b);

  return {
    notes: baseNotes,
    noteNames: baseNotes.map((n) => midiToNoteName(n)),
    symbol,
    usedFallbackTonic,
    error,
  };
}

/** Validate a Roman-numeral string for a given mode; returns an error message or null. */
export function validateRoman(roman: string, mode: KeyMode): string | null {
  const r = parseRoman(roman, mode);
  return r.ok ? null : (r.error ?? 'Invalid chord');
}

/** Validate a note name like "C4"; returns error or null. */
export function validateNoteName(name: string): string | null {
  return noteNameToMidi(name) == null ? `"${name}" is not a valid note` : null;
}

/** The five factory-default voicings, spanning both reference modes. */
export function defaultVoicings(): VoicingDefinition[] {
  const common = {
    manualMidi: null,
    octaveShift: 0,
    inversion: 0,
    spread: 0,
    brightness: 0.5,
  };
  return [
    {
      ...common,
      id: 1,
      name: 'Tonic',
      color: '#38bdf8',
      mode: 'fixed-tonic',
      key: { tonic: 'C', octave: 3, mode: 'major' },
      roman: 'I',
      intervals: [0, 4, 7],
      waveform: 'sawtooth',
    },
    {
      ...common,
      id: 2,
      name: 'Subdominant',
      color: '#34d399',
      mode: 'fixed-tonic',
      key: { tonic: 'C', octave: 3, mode: 'major' },
      roman: 'IV',
      intervals: [0, 5, 9],
      waveform: 'sawtooth',
    },
    {
      ...common,
      id: 3,
      name: 'Dominant 7',
      color: '#fbbf24',
      mode: 'fixed-tonic',
      key: { tonic: 'C', octave: 3, mode: 'major' },
      roman: 'V7',
      intervals: [0, 4, 7, 10],
      waveform: 'square',
    },
    {
      ...common,
      id: 4,
      name: 'Minor vi',
      color: '#a78bfa',
      mode: 'fixed-tonic',
      key: { tonic: 'C', octave: 3, mode: 'major' },
      roman: 'vi',
      intervals: [0, 3, 7],
      waveform: 'sawtooth',
    },
    {
      ...common,
      id: 5,
      name: 'Live Major',
      color: '#fb7185',
      mode: 'input-relative',
      key: { tonic: 'C', octave: 3, mode: 'major' },
      roman: 'I',
      intervals: [0, 4, 7, 12],
      waveform: 'supersaw',
      brightness: 0.62,
    },
  ];
}
