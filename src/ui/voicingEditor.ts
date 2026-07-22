// The five-slot voicing editor: slot chips + a detailed editor for the selected
// slot (both reference modes, Roman input, piano roll, shaping controls, preview).

import { el, clear, slider, segmented, selectControl, button } from './widgets.ts';
import { pianoRoll } from './pianoRoll.ts';
import type { Store } from '../state/store.ts';
import type { Controller } from '../controller.ts';
import { resolveVoicing, validateRoman, type VoicingDefinition } from '../music/voicing.ts';
import { NOTE_NAMES_SHARP } from '../music/notes.ts';
import type { CarrierWave } from '../music/voicing.ts';

const WAVES: { value: CarrierWave; label: string }[] = [
  { value: 'sawtooth', label: 'Saw' },
  { value: 'square', label: 'Square' },
  { value: 'pulse', label: 'Pulse' },
  { value: 'triangle', label: 'Tri' },
  { value: 'sine', label: 'Sine' },
  { value: 'supersaw', label: 'Supersaw' },
];

export interface VoicingEditorHandle {
  root: HTMLElement;
  refresh: () => void;
}

export function voicingEditor(store: Store, controller: Controller): VoicingEditorHandle {
  let editing = store.config.ui.activeVoicing; // slot 1..5 currently being edited

  const chipsRow = el('div', { class: 'voicing-chips' });
  const editorBox = el('div', { class: 'voicing-editor' });
  const root = el('div', { class: 'voicings' }, [chipsRow, editorBox]);

  const chipEls = new Map<number, HTMLButtonElement>();

  function voicing(slot: number): VoicingDefinition {
    return store.config.voicings[slot - 1];
  }

  function commit(mutate: (v: VoicingDefinition) => void): void {
    store.updateConfig(() => mutate(voicing(editing)));
    if (editing === store.status.activeVoicing) controller.recomputeCarrier(true);
    refreshResolved();
  }

  // --- slot chips ---
  function buildChips(): void {
    clear(chipsRow);
    chipEls.clear();
    for (let slot = 1; slot <= 5; slot++) {
      const v = voicing(slot);
      const chip = el('button', {
        type: 'button',
        class: 'voicing-chip',
      }) as HTMLButtonElement;
      chip.style.setProperty('--chip-color', v.color);
      chip.append(
        el('span', { class: 'chip-index' }, [String(slot)]),
        el('span', { class: 'chip-name' }, [v.name]),
      );
      chip.addEventListener('click', () => {
        editing = slot;
        buildEditor();
        updateChipStates();
      });
      chip.title = `Edit voicing ${slot} — press ${slot} to activate`;
      chipEls.set(slot, chip);
      chipsRow.append(chip);
    }
    updateChipStates();
  }

  function updateChipStates(): void {
    for (const [slot, chip] of chipEls) {
      const v = voicing(slot);
      chip.style.setProperty('--chip-color', v.color);
      (chip.querySelector('.chip-name') as HTMLElement).textContent = v.name;
      chip.classList.toggle('editing', slot === editing);
      chip.classList.toggle('active', slot === store.status.activeVoicing);
      chip.setAttribute('aria-pressed', String(slot === store.status.activeVoicing));
    }
  }

  // --- editor body ---
  let resolvedEl: HTMLElement;
  let romanError: HTMLElement;
  let piano: ReturnType<typeof pianoRoll> | null = null;

  function buildEditor(): void {
    clear(editorBox);
    piano = null;
    const v = voicing(editing);

    // Row 1: name + color + activate/preview.
    const name = el('input', { type: 'text', class: 'name-input', value: v.name }) as HTMLInputElement;
    name.setAttribute('aria-label', 'Voicing name');
    name.addEventListener('input', () => commit((x) => (x.name = name.value)));
    const color = el('input', { type: 'color', class: 'color-input', value: v.color }) as HTMLInputElement;
    color.setAttribute('aria-label', 'Voicing color');
    color.addEventListener('input', () => commit((x) => (x.color = color.value)));

    const activateBtn = button(`Activate (${editing})`, () => controller.setVoicingManual(editing), 'btn-accent');
    const previewBtn = button('▶ Preview', () => controller.previewVoicing(editing), 'btn-ghost');

    editorBox.append(
      el('div', { class: 'editor-row editor-head' }, [
        el('span', { class: 'slot-tag' }, [`Slot ${editing}`]),
        name,
        color,
        el('div', { class: 'grow' }),
        previewBtn,
        activateBtn,
      ]),
    );

    // Row 2: reference mode.
    const modeSeg = segmented({
      label: 'Pitch reference',
      value: v.mode,
      options: [
        { value: 'input-relative', label: 'Input-relative' },
        { value: 'fixed-tonic', label: 'Fixed tonic' },
      ],
      onChange: (m) => {
        commit((x) => (x.mode = m as VoicingDefinition['mode']));
        buildEditor();
        updateChipStates();
      },
    });
    editorBox.append(modeSeg.root);

    // Mode-specific controls.
    if (v.mode === 'fixed-tonic') buildFixedTonic(v);
    else buildInputRelative(v);

    // Shared shaping controls.
    const shaping = el('div', { class: 'editor-grid' }, [
      slider({
        label: 'Octave',
        min: -2,
        max: 2,
        step: 1,
        value: v.octaveShift,
        onInput: (val) => commit((x) => (x.octaveShift = val)),
      }).root,
      slider({
        label: 'Inversion',
        min: 0,
        max: 3,
        step: 1,
        value: v.inversion,
        onInput: (val) => commit((x) => (x.inversion = val)),
      }).root,
      slider({
        label: 'Spread',
        min: 0,
        max: 3,
        step: 1,
        value: v.spread,
        onInput: (val) => commit((x) => (x.spread = val)),
      }).root,
      slider({
        label: 'Brightness',
        min: 0,
        max: 1,
        step: 0.01,
        value: v.brightness,
        format: (x) => `${Math.round(x * 100)}%`,
        onInput: (val) => commit((x) => (x.brightness = val)),
      }).root,
    ]);
    editorBox.append(shaping);

    const waveSeg = segmented({
      label: 'Carrier character',
      value: v.waveform,
      options: WAVES,
      onChange: (w) => {
        commit((x) => (x.waveform = w as CarrierWave));
        if (editing === store.status.activeVoicing) controller.recomputeCarrier(true);
      },
    });
    editorBox.append(waveSeg.root);

    // Resolved notes readout.
    resolvedEl = el('div', { class: 'resolved-notes' });
    editorBox.append(el('div', { class: 'resolved-wrap' }, [
      el('span', { class: 'resolved-label' }, ['Resolved:']),
      resolvedEl,
    ]));

    refreshResolved();
  }

  function buildFixedTonic(v: VoicingDefinition): void {
    const tonicSel = selectControl({
      label: 'Tonic',
      value: v.key.tonic,
      options: NOTE_NAMES_SHARP.map((n) => ({ value: n, label: n })),
      onChange: (t) => commit((x) => (x.key.tonic = t)),
    });
    const octSel = selectControl({
      label: 'Octave',
      value: String(v.key.octave),
      options: [2, 3, 4, 5].map((o) => ({ value: String(o), label: String(o) })),
      onChange: (o) => commit((x) => (x.key.octave = parseInt(o, 10))),
    });
    const modeSel = selectControl({
      label: 'Key',
      value: v.key.mode,
      options: [
        { value: 'major', label: 'Major' },
        { value: 'minor', label: 'Minor' },
      ],
      onChange: (m) => {
        commit((x) => (x.key.mode = m as 'major' | 'minor'));
        validateRomanInput();
      },
    });
    editorBox.append(el('div', { class: 'editor-grid three' }, [tonicSel.root, octSel.root, modeSel.root]));

    // Roman numeral input.
    const roman = el('input', {
      type: 'text',
      class: 'roman-input',
      value: v.roman,
      placeholder: 'e.g. I, IV, vi, V7, ii°7',
    }) as HTMLInputElement;
    roman.setAttribute('aria-label', 'Chord in Roman-numeral notation');
    romanError = el('div', { class: 'inline-error', role: 'alert' });
    roman.addEventListener('input', () => {
      commit((x) => {
        x.roman = roman.value;
        x.manualMidi = null; // typing a chord leaves manual-edit mode
      });
      validateRomanInput();
    });
    editorBox.append(
      el('div', { class: 'ctl ctl-text' }, [
        el('label', { class: 'ctl-label' }, ['Roman numeral chord']),
        roman,
        romanError,
      ]),
    );

    // Piano roll.
    piano = pianoRoll((notes) => {
      commit((x) => (x.manualMidi = notes.length ? notes : null));
    });
    const clearManual = button('Use chord (clear edits)', () => {
      commit((x) => (x.manualMidi = null));
      buildEditor();
    }, 'btn-ghost small');
    editorBox.append(
      el('div', { class: 'piano-section' }, [
        el('div', { class: 'piano-head' }, [
          el('span', { class: 'ctl-label' }, ['Piano roll (click to edit notes)']),
          clearManual,
        ]),
        piano.root,
      ]),
    );

    function validateRomanInput(): void {
      const cur = voicing(editing);
      const err = validateRoman(cur.roman, cur.key.mode);
      romanError.textContent = err ?? '';
      roman.classList.toggle('invalid', !!err && !cur.manualMidi);
    }
    validateRomanInput();
  }

  function buildInputRelative(v: VoicingDefinition): void {
    editorBox.append(
      el('p', { class: 'mode-hint' }, [
        'Chord is built from these semitone intervals above the detected voice pitch.',
      ]),
    );
    const intervals = el('input', {
      type: 'text',
      class: 'roman-input',
      value: v.intervals.join(', '),
      placeholder: 'e.g. 0, 4, 7',
    }) as HTMLInputElement;
    intervals.setAttribute('aria-label', 'Intervals in semitones');
    const intervalsError = el('div', { class: 'inline-error', role: 'alert' });
    intervals.addEventListener('input', () => {
      const parsed = parseIntervals(intervals.value);
      if (parsed.error) {
        intervalsError.textContent = parsed.error;
        intervals.classList.add('invalid');
      } else {
        intervalsError.textContent = '';
        intervals.classList.remove('invalid');
        commit((x) => (x.intervals = parsed.values));
      }
    });
    editorBox.append(
      el('div', { class: 'ctl ctl-text' }, [
        el('label', { class: 'ctl-label' }, ['Intervals (semitones)']),
        intervals,
        intervalsError,
      ]),
    );

    const presets: { label: string; iv: number[] }[] = [
      { label: 'Maj', iv: [0, 4, 7] },
      { label: 'Min', iv: [0, 3, 7] },
      { label: 'Maj7', iv: [0, 4, 7, 11] },
      { label: 'Dom7', iv: [0, 4, 7, 10] },
      { label: 'Power', iv: [0, 7] },
      { label: 'Oct', iv: [0, 12] },
      { label: 'Sus4', iv: [0, 5, 7] },
    ];
    const presetRow = el('div', { class: 'preset-row' });
    for (const p of presets) {
      presetRow.append(
        button(p.label, () => {
          intervals.value = p.iv.join(', ');
          intervalsError.textContent = '';
          intervals.classList.remove('invalid');
          commit((x) => (x.intervals = p.iv));
        }, 'btn-ghost small'),
      );
    }
    editorBox.append(el('div', { class: 'ctl' }, [
      el('label', { class: 'ctl-label' }, ['Chord-shape presets']),
      presetRow,
    ]));
  }

  function refreshResolved(): void {
    if (!resolvedEl) return;
    const v = voicing(editing);
    const resolved = resolveVoicing(v, controller.getDetectedTonicMidi());
    clear(resolvedEl);
    if (resolved.error) {
      resolvedEl.append(el('span', { class: 'resolved-err' }, [resolved.error]));
    } else {
      if (resolved.symbol) resolvedEl.append(el('span', { class: 'resolved-symbol' }, [resolved.symbol]));
      for (const n of resolved.noteNames) {
        resolvedEl.append(el('span', { class: 'note-pill' }, [n]));
      }
      if (resolved.usedFallbackTonic) {
        resolvedEl.append(el('span', { class: 'resolved-hint' }, ['(preview tonic — sing to track)']));
      }
    }
    if (piano) piano.refresh(v.manualMidi, resolved.notes);
  }

  buildChips();
  buildEditor();

  return {
    root,
    refresh: () => {
      updateChipStates();
      // Only refresh resolved notes live for input-relative (pitch-dependent).
      if (voicing(editing).mode === 'input-relative') refreshResolved();
    },
  };
}

function parseIntervals(text: string): { values: number[]; error: string | null } {
  const parts = text.split(/[\s,]+/).filter((p) => p.length > 0);
  if (parts.length === 0) return { values: [], error: 'Enter at least one interval' };
  const values: number[] = [];
  for (const p of parts) {
    const n = Number(p);
    if (!Number.isInteger(n) || n < -24 || n > 36) {
      return { values: [], error: `"${p}" is not a valid semitone (-24..36)` };
    }
    values.push(n);
  }
  return { values, error: null };
}
