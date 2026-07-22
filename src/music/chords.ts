// Roman-numeral chord parsing. Pure and fully testable.
//
// Supports: diatonic numerals I–VII / i–vii, leading accidentals (b/#),
// qualities (major/minor via case, ° diminished, + augmented, sus2/sus4),
// sevenths (7 dominant, maj7/M7/Δ, m7, °7 fully-diminished, ø7 half-diminished),
// and figured-bass inversions (6, 64 for triads; 7, 65, 43, 42/2 for sevenths).

export type KeyMode = 'major' | 'minor';
export type TriadQuality = 'major' | 'minor' | 'diminished' | 'augmented' | 'sus2' | 'sus4';
export type SeventhKind = null | 'dom' | 'maj' | 'min' | 'dim' | 'half-dim';

export interface ParsedChord {
  /** Original text that was parsed. */
  input: string;
  /** 1–7 scale degree. */
  degree: number;
  /** Accidental applied to the root, in semitones (…, -1, 0, +1, …). */
  rootAccidental: number;
  quality: TriadQuality;
  seventh: SeventhKind;
  /** 0 = root position, 1 = first inversion, etc. */
  inversion: number;
  /** Semitone offsets of the root above the key tonic (before inversion). */
  rootOffsetFromTonic: number;
  /** Chord tones as semitone offsets from the chord root (root position). */
  intervals: number[];
  /** A tidy display symbol, e.g. "V7", "iv", "vii°7". */
  symbol: string;
}

export interface ParseResult {
  ok: boolean;
  chord?: ParsedChord;
  error?: string;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]; // natural minor

const ROMAN_TO_DEGREE: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
};

function triadIntervals(q: TriadQuality): number[] {
  switch (q) {
    case 'major':
      return [0, 4, 7];
    case 'minor':
      return [0, 3, 7];
    case 'diminished':
      return [0, 3, 6];
    case 'augmented':
      return [0, 4, 8];
    case 'sus2':
      return [0, 2, 7];
    case 'sus4':
      return [0, 5, 7];
  }
}

function seventhInterval(kind: Exclude<SeventhKind, null>): number {
  switch (kind) {
    case 'dom':
      return 10;
    case 'maj':
      return 11;
    case 'min':
      return 10;
    case 'dim':
      return 9;
    case 'half-dim':
      return 10;
  }
}

/**
 * Parse a Roman-numeral chord symbol against a key.
 * `keyMode` selects the diatonic scale used to place the chord root.
 */
export function parseRoman(rawInput: string, keyMode: KeyMode): ParseResult {
  const input = rawInput.trim();
  if (input === '') return { ok: false, error: 'Empty chord' };

  // Leading root accidentals: b / # / ♭ / ♯ (allow multiple).
  let i = 0;
  let rootAccidental = 0;
  while (i < input.length && '#b♯♭'.includes(input[i])) {
    rootAccidental += input[i] === '#' || input[i] === '♯' ? 1 : -1;
    i++;
  }

  // Roman numeral letters (I/V case-sensitive to infer quality).
  const romanMatch = /^(iii|ii|iv|vii|vi|v|i|III|II|IV|VII|VI|V|I)/.exec(input.slice(i));
  if (!romanMatch) {
    return { ok: false, error: `Expected a Roman numeral (I–VII), got "${input}"` };
  }
  const roman = romanMatch[0];
  const isUpper = roman === roman.toUpperCase();
  const degree = ROMAN_TO_DEGREE[roman.toUpperCase()];
  i += roman.length;

  const rest = input.slice(i);

  // Determine quality from case + symbols.
  let quality: TriadQuality = isUpper ? 'major' : 'minor';
  let seventh: SeventhKind = null;

  const lower = rest.toLowerCase();
  const hasDim = rest.includes('°') || rest.includes('o') || lower.includes('dim');
  const hasHalfDim = rest.includes('ø') || lower.includes('m7b5') || lower.includes('halfdim');
  const hasAug = rest.includes('+') || lower.includes('aug');
  const hasSus2 = lower.includes('sus2');
  const hasSus4 = lower.includes('sus4') || (lower.includes('sus') && !lower.includes('sus2'));
  const hasMaj7 = /maj7|Δ|M7/.test(rest);

  if (hasSus2) quality = 'sus2';
  else if (hasSus4) quality = 'sus4';
  else if (hasHalfDim) quality = 'diminished';
  else if (hasDim) quality = 'diminished';
  else if (hasAug) quality = 'augmented';

  // Figured bass / seventh detection. Strip quality words first.
  const figures = rest
    .replace(/maj7|M7|Δ/g, 'MAJ7')
    .replace(/dim|aug|sus2|sus4|sus|halfdim|m7b5/gi, '')
    .replace(/[°oø+]/g, '');

  let inversion = 0;
  const hasSeventhFigure =
    /MAJ7|(^|[^0-9])7|65|43|42|(^|[^0-9])2($|[^0-9])/.test(figures) || hasMaj7;

  if (/65/.test(figures)) {
    inversion = 1;
  } else if (/43/.test(figures)) {
    inversion = 2;
  } else if (/42|(^|[^0-9])2($|[^0-9])/.test(figures)) {
    inversion = 3;
  } else if (/64/.test(figures)) {
    inversion = 2;
  } else if (/(^|[^0-9])6($|[^0-9])/.test(figures)) {
    inversion = 1;
  }

  if (hasSeventhFigure) {
    if (hasMaj7 || /MAJ7/.test(figures)) {
      seventh = quality === 'minor' ? 'maj' : 'maj';
    } else if (hasHalfDim) {
      seventh = 'half-dim';
    } else if (hasDim) {
      seventh = 'dim';
    } else if (quality === 'minor') {
      seventh = 'min';
    } else {
      seventh = 'dom';
    }
  }

  // Build intervals.
  const intervals = triadIntervals(quality).slice();
  if (seventh) intervals.push(seventhInterval(seventh));

  // Root placement in the key.
  const scale = keyMode === 'major' ? MAJOR_SCALE : MINOR_SCALE;
  const rootOffsetFromTonic = scale[degree - 1] + rootAccidental;

  const symbol = buildSymbol(roman, rootAccidental, quality, seventh, inversion, isUpper);

  return {
    ok: true,
    chord: {
      input,
      degree,
      rootAccidental,
      quality,
      seventh,
      inversion,
      rootOffsetFromTonic,
      intervals,
      symbol,
    },
  };
}

function buildSymbol(
  roman: string,
  acc: number,
  quality: TriadQuality,
  seventh: SeventhKind,
  inversion: number,
  isUpper: boolean,
): string {
  let s = '';
  if (acc > 0) s += '#'.repeat(acc);
  if (acc < 0) s += 'b'.repeat(-acc);
  // Normalise case to quality where it is a plain triad.
  let base = roman;
  if (quality === 'minor' || quality === 'diminished') base = roman.toLowerCase();
  if (quality === 'major' || quality === 'augmented') base = roman.toUpperCase();
  s += base;
  if (quality === 'diminished') s += seventh === 'half-dim' ? 'ø' : '°';
  if (quality === 'augmented') s += '+';
  if (quality === 'sus2') s += 'sus2';
  if (quality === 'sus4') s += 'sus4';
  if (seventh === 'maj') s += 'maj7';
  else if (seventh && quality !== 'diminished') s += '7';
  else if (seventh && quality === 'diminished') s += '7';
  if (inversion === 1) s += ' (1st inv)';
  else if (inversion === 2) s += ' (2nd inv)';
  else if (inversion === 3) s += ' (3rd inv)';
  void isUpper;
  return s;
}
