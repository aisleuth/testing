// A compact click-to-edit piano keyboard for fixed-tonic voicings. Editing sets
// the voicing's explicit MIDI notes (manualMidi); a "Use chord" action reverts
// to Roman-numeral resolution.

import { el, clear } from './widgets.ts';
import { midiToNoteName } from '../music/notes.ts';

const LOW = 48; // C3
const HIGH = 72; // C5
const WHITE_PCS = new Set([0, 2, 4, 5, 7, 9, 11]);

export interface PianoRollHandle {
  root: HTMLElement;
  /** Redraw with the current explicit notes and the resolved-chord ghost notes. */
  refresh: (explicit: number[] | null, resolved: number[]) => void;
}

export function pianoRoll(onEdit: (notes: number[]) => void): PianoRollHandle {
  const keyboard = el('div', { class: 'piano' });
  const keyEls = new Map<number, HTMLButtonElement>();

  function build(): void {
    clear(keyboard);
    keyEls.clear();
    const whiteCount = countWhite();
    const w = 100 / whiteCount; // percent width per white key
    let whiteIndex = 0;
    for (let midi = LOW; midi <= HIGH; midi++) {
      const pc = midi % 12;
      const isWhite = WHITE_PCS.has(pc);
      const name = midiToNoteName(midi);
      const key = el('button', {
        type: 'button',
        class: isWhite ? 'pkey white' : 'pkey black',
        title: name,
      }) as HTMLButtonElement;
      key.setAttribute('aria-label', name);
      if (isWhite) {
        key.style.left = `${whiteIndex * w}%`;
        key.style.width = `${w}%`;
        whiteIndex++;
      } else {
        key.style.left = `${whiteIndex * w - w * 0.3}%`;
        key.style.width = `${w * 0.6}%`;
      }
      key.addEventListener('click', () => toggle(midi));
      keyEls.set(midi, key);
      keyboard.append(key);
    }
  }

  function countWhite(): number {
    let n = 0;
    for (let m = LOW; m <= HIGH; m++) if (WHITE_PCS.has(m % 12)) n++;
    return n;
  }

  let current: number[] = [];
  function toggle(midi: number): void {
    const set = new Set(current);
    if (set.has(midi)) set.delete(midi);
    else set.add(midi);
    onEdit(Array.from(set).sort((a, b) => a - b));
  }

  function refresh(explicit: number[] | null, resolved: number[]): void {
    current = explicit ?? resolved;
    const active = new Set(current);
    const ghost = new Set(resolved);
    for (const [midi, key] of keyEls) {
      key.classList.toggle('active', active.has(midi));
      key.classList.toggle('ghost', !active.has(midi) && ghost.has(midi));
    }
  }

  build();
  const root = el('div', { class: 'piano-wrap' }, [keyboard]);
  return { root, refresh };
}
