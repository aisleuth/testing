// Assembles the full two-column UI: mirrored camera column + grouped control
// panel. Registers a single updater set that runs on every throttled status
// render and on config changes, so active states stay unmistakable.

import { el, clear, slider, selectControl, toggle, button, segmented, section, meter } from './widgets.ts';
import { cameraView } from './cameraView.ts';
import { voicingEditor } from './voicingEditor.ts';
import { deriveAppState } from './appState.ts';
import type { Store } from '../state/store.ts';
import type { Controller } from '../controller.ts';
import { type AudioMode, type DeviceInfo } from '../types.ts';
import { clearConfig } from '../state/persistence.ts';

const MODES: { mode: AudioMode; label: string; key: string; icon: string }[] = [
  { mode: 'mute', label: 'Mute', key: 'Q', icon: '✊' },
  { mode: 'vocoder-reverb', label: 'Vocoder + Reverb', key: 'W', icon: '🖐' },
  { mode: 'vocoder-dry', label: 'Vocoder (dry)', key: 'E', icon: '4' },
  { mode: 'mic-reverb', label: 'Mic + Reverb', key: 'R', icon: '👍' },
];

export function mountApp(mount: HTMLElement, store: Store, controller: Controller): void {
  const updaters: (() => void)[] = [];
  const reg = (fn: () => void) => {
    updaters.push(fn);
    fn();
  };

  const cam = cameraView(store, controller);
  controller.setVideoElement(cam.video);
  const voic = voicingEditor(store, controller);

  // ---- Header / transport ----
  const audioBtn = button('▶ Start audio', () => toggleAudio(), 'btn-primary');
  const camBtn = button('Start camera', () => void controller.startCamera(), 'btn-secondary');
  const statePill = el('div', { class: 'state-pill' });
  const demoTgl = toggle({
    label: 'Demo mode',
    checked: store.status.demoMode,
    onChange: (v) => void controller.setDemoMode(v),
    title: 'Simulate hands, pitch and levels without a camera or mic',
  });

  async function toggleAudio(): Promise<void> {
    if (store.status.engine === 'running') await controller.stopAudio();
    else await controller.startAudio();
    updateAll();
  }

  reg(() => {
    const running = store.status.engine === 'running';
    audioBtn.textContent = running ? '⏸ Stop audio' : '▶ Start audio';
    audioBtn.classList.toggle('running', running);
    camBtn.textContent = store.status.diagnostics.camera === 'live' ? 'Restart camera' : 'Start camera';
    camBtn.disabled = store.status.demoMode;
    (demoTgl.input as HTMLInputElement).checked = store.status.demoMode;
    const st = deriveAppState(store.status, store.config);
    statePill.textContent = st.title;
    statePill.dataset.sev = st.severity;
  });

  const header = el('header', { class: 'app-header' }, [
    el('div', { class: 'brand' }, [
      el('span', { class: 'brand-mark' }, ['◐']),
      el('div', {}, [
        el('h1', {}, ['Gesture Vocoder']),
        el('p', { class: 'tagline' }, ['Hands-controlled polyphonic vocoder']),
      ]),
    ]),
    el('div', { class: 'transport' }, [statePill, camBtn, demoTgl.root, audioBtn]),
  ]);

  // ---- Panel ----
  const panel = el('div', { class: 'panel', role: 'region' });
  panel.setAttribute('aria-label', 'Control panel');
  panel.append(
    buildManualControl(store, controller, reg),
    buildDevices(store, controller, reg),
    section('Voicings', voic.root, { icon: '🎹' }),
    buildVocoder(store, controller),
    buildEffects(store, controller),
    buildGesture(store, controller, reg),
    buildCalibration(store, controller, reg),
    buildMaster(store, controller, reg),
    buildDiagnostics(store, controller, reg),
  );

  const main = el('div', { class: 'app-main' }, [cam.root, panel]);
  const app = el('div', { class: 'app' }, [header, main]);
  clear(mount);
  mount.append(app);

  function updateAll(): void {
    cam.refresh();
    voic.refresh();
    for (const fn of updaters) fn();
  }
  controller.setStatusRenderer(updateAll);
  store.onConfigChange(() => {
    voic.refresh();
    for (const fn of updaters) fn();
  });
  store.onStatusChange(updateAll);

  installShortcuts(store, controller);
  window.addEventListener('beforeunload', () => store.flush());

  void controller.init().then(updateAll);
}

// ---------------------------------------------------------------------------
// Manual control (gesture-free fallbacks — also eases testing)
// ---------------------------------------------------------------------------

function buildManualControl(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const modeBtns = new Map<AudioMode, HTMLButtonElement>();
  const modeRow = el('div', { class: 'btn-grid modes' });
  for (const m of MODES) {
    const b = button(`${m.icon} ${m.label}`, () => controller.setModeManual(m.mode), 'mode-btn');
    b.append(el('kbd', {}, [m.key]));
    modeBtns.set(m.mode, b);
    modeRow.append(b);
  }

  const voiceBtns = new Map<number, HTMLButtonElement>();
  const voiceRow = el('div', { class: 'btn-grid voicings-row' });
  for (let s = 1; s <= 5; s++) {
    const b = button(String(s), () => controller.setVoicingManual(s), 'voice-btn');
    b.setAttribute('aria-label', `Select voicing ${s}`);
    voiceBtns.set(s, b);
    voiceRow.append(b);
  }

  reg(() => {
    for (const [mode, b] of modeBtns) {
      const on = store.status.activeMode === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const [slot, b] of voiceBtns) {
      const v = store.config.voicings[slot - 1];
      const on = store.status.activeVoicing === slot;
      b.classList.toggle('active', on);
      b.style.setProperty('--vc', v?.color ?? '#888');
      b.setAttribute('aria-pressed', String(on));
    }
  });

  const body = el('div', {}, [
    el('div', { class: 'ctl-label' }, ['Left-hand effect mode']),
    modeRow,
    el('div', { class: 'ctl-label', style: 'margin-top:10px' }, ['Right-hand voicing (keys 1–5)']),
    voiceRow,
  ]);
  return section('Manual control', body, { icon: '🎛' });
}

// ---------------------------------------------------------------------------
// Audio & devices
// ---------------------------------------------------------------------------

function buildDevices(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const camSel = deviceSelect('Camera', () => store.status.devices.cameras, () => store.config.devices.cameraId, (id) => {
    store.updateConfig((c) => (c.devices.cameraId = id));
    if (!store.status.demoMode) void controller.startCamera();
  });
  const inSel = deviceSelect('Audio input', () => store.status.devices.inputs, () => store.config.devices.inputId, (id) => {
    store.updateConfig((c) => (c.devices.inputId = id));
    if (store.status.engine === 'running' && !store.status.demoMode) void controller.startAudio();
  });
  const outSel = deviceSelect('Audio output', () => store.status.devices.outputs, () => store.config.devices.outputId, (id) => {
    void controller.setOutputDevice(id);
  });
  reg(camSel.update);
  reg(inSel.update);
  reg(outSel.update);

  const retryCam = button('Retry camera', () => void controller.startCamera(), 'btn-ghost small');
  const retryMic = button('Retry mic', () => void controller.startAudio(), 'btn-ghost small');

  const perms = el('div', { class: 'perm-badges' });
  reg(() => {
    clear(perms);
    perms.append(
      permBadge('Camera', store.status.cameraPermission),
      permBadge('Microphone', store.status.micPermission),
      permBadge('Output', store.status.devices.outputs.length ? 'granted' : 'unknown'),
    );
  });

  const inputGain = slider({
    label: 'Input gain',
    min: 0,
    max: 2,
    step: 0.01,
    value: store.config.input.gain,
    format: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => {
      store.updateConfig((c) => (c.input.gain = v));
      controller.engine?.applyInput(store.config.input);
    },
  });

  const monitorEnable = toggle({
    label: 'Dry mic monitoring',
    checked: store.config.input.dryMonitorEnabled,
    title: 'Hear your raw voice. Use headphones to avoid feedback.',
    onChange: (v) => {
      store.updateConfig((c) => (c.input.dryMonitorEnabled = v));
      controller.engine?.applyInput(store.config.input);
    },
  });
  const monitorLevel = slider({
    label: 'Monitor level',
    min: 0,
    max: 1,
    step: 0.01,
    value: store.config.input.dryMonitor,
    format: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => {
      store.updateConfig((c) => (c.input.dryMonitor = v));
      controller.engine?.applyInput(store.config.input);
    },
  });

  const hpAck = toggle({
    label: 'I’m using headphones',
    checked: store.config.ui.headphoneAck,
    onChange: (v) => store.updateConfig((c) => (c.ui.headphoneAck = v)),
  });

  const warn = el('div', { class: 'headphone-warn' }, [
    '🎧 Use headphones before enabling microphone monitoring — speakers can cause loud feedback.',
  ]);

  const body = el('div', {}, [
    el('div', { class: 'editor-grid three' }, [camSel.root, inSel.root, outSel.root]),
    el('div', { class: 'btn-inline' }, [retryCam, retryMic]),
    perms,
    inputGain.root,
    warn,
    el('div', { class: 'editor-grid' }, [monitorEnable.root, hpAck.root]),
    monitorLevel.root,
  ]);
  return section('Audio & devices', body, { icon: '🎚' });
}

function deviceSelect(
  label: string,
  getList: () => DeviceInfo[],
  getSelected: () => string | null,
  onChange: (id: string) => void,
): { root: HTMLElement; update: () => void } {
  const sel = selectControl({ label, value: '', options: [], onChange });
  const update = () => {
    const list = getList();
    const selected = getSelected();
    clear(sel.select);
    if (list.length === 0) {
      sel.select.append(el('option', { value: '' }, ['(none available)']));
    }
    for (const d of list) {
      sel.select.append(el('option', { value: d.deviceId }, [d.label]));
    }
    if (selected && list.some((d) => d.deviceId === selected)) sel.select.value = selected;
  };
  return { root: sel.root, update };
}

function permBadge(label: string, state: string): HTMLElement {
  return el('span', { class: `perm-badge ${state}` }, [`${label}: ${state}`]);
}

// ---------------------------------------------------------------------------
// Vocoder
// ---------------------------------------------------------------------------

function buildVocoder(store: Store, controller: Controller): HTMLElement {
  const apply = () => controller.engine?.applyVocoder(store.config.vocoder);
  const v = store.config.vocoder;

  const bands = segmented({
    label: 'Bands',
    value: String(v.bands),
    options: [8, 16, 24, 32].map((n) => ({ value: String(n), label: String(n) })),
    onChange: (val) => {
      store.updateConfig((c) => (c.vocoder.bands = parseInt(val, 10)));
      apply();
    },
  });

  const mk = (
    label: string,
    key: keyof typeof v,
    min: number,
    max: number,
    step: number,
    fmt?: (x: number) => string,
  ) =>
    slider({
      label,
      min,
      max,
      step,
      value: v[key] as number,
      format: fmt,
      onInput: (val) => {
        store.updateConfig((c) => ((c.vocoder[key] as number) = val));
        apply();
      },
    }).root;

  const body = el('div', {}, [
    bands.root,
    el('div', { class: 'editor-grid' }, [
      mk('Response', 'response', 0, 1, 0.01, pct),
      mk('Formant shift', 'formantShift', -12, 12, 1, (x) => `${x > 0 ? '+' : ''}${x} st`),
      mk('Carrier brightness', 'carrierBrightness', 0, 1, 0.01, pct),
      mk('Voiced ↔ breathy', 'voicedUnvoiced', 0, 1, 0.01, pct),
      mk('Sibilance', 'sibilance', 0, 1, 0.01, pct),
      mk('Vocoder level', 'level', 0, 1, 0.01, pct),
    ]),
    el('div', { class: 'ctl-label' }, ['EQ']),
    el('div', { class: 'editor-grid three' }, [
      mk('Low', 'eqLow', -18, 18, 0.5, db),
      mk('Mid', 'eqMid', -18, 18, 0.5, db),
      mk('High', 'eqHigh', -18, 18, 0.5, db),
    ]),
  ]);
  return section('Vocoder', body, { icon: '🗣' });
}

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

function buildEffects(store: Store, controller: Controller): HTMLElement {
  const apply = () => controller.engine?.applyEffects(store.config.effects);
  const r = store.config.effects.reverb;
  const d = store.config.effects.delay;

  const rvb = (label: string, key: keyof typeof r) =>
    slider({
      label,
      min: 0,
      max: 1,
      step: 0.01,
      value: r[key],
      format: pct,
      onInput: (val) => {
        store.updateConfig((c) => (c.effects.reverb[key] = val));
        apply();
      },
    }).root;

  const syncTgl = toggle({
    label: 'Tempo sync',
    checked: d.sync,
    onChange: (v) => {
      store.updateConfig((c) => (c.effects.delay.sync = v));
      apply();
    },
  });
  const divSel = selectControl({
    label: 'Division',
    value: d.division,
    options: [
      { value: '1/4', label: '1/4' },
      { value: '1/8', label: '1/8' },
      { value: '1/8d', label: '1/8 dot' },
      { value: '1/8t', label: '1/8 trip' },
      { value: '1/16', label: '1/16' },
    ],
    onChange: (val) => {
      store.updateConfig((c) => (c.effects.delay.division = val as typeof d.division));
      apply();
    },
  });

  const body = el('div', {}, [
    el('div', { class: 'ctl-label' }, ['Reverb']),
    el('div', { class: 'editor-grid' }, [rvb('Size', 'size'), rvb('Decay', 'decay'), rvb('Tone', 'tone'), rvb('Mix', 'wet')]),
    el('div', { class: 'ctl-label' }, ['Delay']),
    el('div', { class: 'editor-grid' }, [
      slider({ label: 'Time', min: 20, max: 1000, step: 5, value: d.timeMs, unit: ' ms', onInput: (val) => { store.updateConfig((c) => (c.effects.delay.timeMs = val)); apply(); } }).root,
      slider({ label: 'Feedback', min: 0, max: 0.95, step: 0.01, value: d.feedback, format: pct, onInput: (val) => { store.updateConfig((c) => (c.effects.delay.feedback = val)); apply(); } }).root,
      slider({ label: 'Filter', min: 0, max: 1, step: 0.01, value: d.filter, format: pct, onInput: (val) => { store.updateConfig((c) => (c.effects.delay.filter = val)); apply(); } }).root,
      slider({ label: 'Mix', min: 0, max: 1, step: 0.01, value: d.wet, format: pct, onInput: (val) => { store.updateConfig((c) => (c.effects.delay.wet = val)); apply(); } }).root,
    ]),
    el('div', { class: 'editor-grid' }, [
      syncTgl.root,
      divSel.root,
      slider({ label: 'Tempo', min: 40, max: 200, step: 1, value: d.tempo, unit: ' BPM', onInput: (val) => { store.updateConfig((c) => (c.effects.delay.tempo = val)); apply(); } }).root,
    ]),
  ]);
  return section('Effects', body, { icon: '✨' });
}

// ---------------------------------------------------------------------------
// Gesture tracking
// ---------------------------------------------------------------------------

function buildGesture(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const g = store.config.gesture;
  const conf = slider({
    label: 'Confidence threshold',
    min: 0.3,
    max: 0.95,
    step: 0.01,
    value: g.confidenceThreshold,
    format: pct,
    onInput: (v) => { store.updateConfig((c) => (c.gesture.confidenceThreshold = v)); controller.syncGestureOptions(); },
  });
  const hold = slider({
    label: 'Hold time',
    min: 120,
    max: 500,
    step: 10,
    value: g.holdMs,
    unit: ' ms',
    onInput: (v) => { store.updateConfig((c) => (c.gesture.holdMs = v)); controller.syncGestureOptions(); },
  });
  const swap = toggle({
    label: 'Swap hands',
    checked: g.swapHands,
    title: 'Use if left/right are detected the wrong way round',
    onChange: (v) => store.updateConfig((c) => (c.gesture.swapHands = v)),
  });
  const landmarks = toggle({
    label: 'Show landmarks',
    checked: store.config.ui.showLandmarks,
    onChange: (v) => store.updateConfig((c) => (c.ui.showLandmarks = v)),
  });
  const enable = toggle({
    label: 'Gesture control enabled',
    checked: g.enabled,
    onChange: (v) => controller.toggleGestureEnabled(v),
  });
  reg(() => {
    (enable.input as HTMLInputElement).checked = store.config.gesture.enabled;
    (swap.input as HTMLInputElement).checked = store.config.gesture.swapHands;
  });

  const body = el('div', {}, [
    el('div', { class: 'editor-grid' }, [enable.root, swap.root, landmarks.root]),
    el('div', { class: 'editor-grid' }, [conf.root, hold.root]),
    el('div', { class: 'editor-grid' }, [
      slider({ label: 'Pitch smoothing', min: 0.05, max: 0.9, step: 0.01, value: g.pitchSmoothing, format: pct, onInput: (v) => { store.updateConfig((c) => (c.gesture.pitchSmoothing = v)); controller.syncGestureOptions(); } }).root,
      slider({ label: 'Pitch min confidence', min: 0.3, max: 0.95, step: 0.01, value: g.pitchMinConfidence, format: pct, onInput: (v) => { store.updateConfig((c) => (c.gesture.pitchMinConfidence = v)); controller.syncGestureOptions(); } }).root,
    ]),
  ]);
  return section('Gesture tracking', body, { icon: '👐' });
}

// ---------------------------------------------------------------------------
// Calibration
// ---------------------------------------------------------------------------

function buildCalibration(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const checks: { key: string; label: string; test: () => boolean }[] = [
    { key: 'fist', label: '✊ Left: Fist (mute)', test: () => store.status.left.gesture === 'fist' },
    { key: 'five', label: '🖐 Left: Five (vocoder+reverb)', test: () => store.status.left.gesture === 'five' },
    { key: 'four', label: 'Left: Four, thumb tucked', test: () => store.status.left.gesture === 'four-thumb-tuck' },
    { key: 'thumb', label: '👍 Left: Thumb only', test: () => store.status.left.gesture === 'thumb-only' },
    { key: 'r1', label: '☝ Right: 1–5 fingers', test: () => ['one', 'two', 'three', 'four', 'five'].includes(store.status.right.gesture) },
  ];
  const rows = new Map<string, HTMLElement>();
  const list = el('div', { class: 'calib-list' });
  for (const c of checks) {
    const dot = el('span', { class: 'calib-dot' });
    const row = el('div', { class: 'calib-row' }, [dot, el('span', {}, [c.label])]);
    rows.set(c.key, row);
    list.append(row);
  }
  reg(() => {
    for (const c of checks) rows.get(c.key)?.classList.toggle('ok', c.test());
  });

  const demoHint = el('p', { class: 'mode-hint' }, [
    'In Demo mode, use the buttons below to fire each gesture and confirm the pipeline reacts. On a real camera, perform each gesture and watch it light up.',
  ]);

  const demoRow = el('div', { class: 'btn-inline wrap' }, [
    button('✊ Fist', () => setDemoLeft('fist'), 'btn-ghost small'),
    button('🖐 Five', () => setDemoLeft('five'), 'btn-ghost small'),
    button('4 tuck', () => setDemoLeft('four-thumb-tuck'), 'btn-ghost small'),
    button('👍 Thumb', () => setDemoLeft('thumb-only'), 'btn-ghost small'),
    button('Right 1', () => setDemoRight(1), 'btn-ghost small'),
    button('Right 3', () => setDemoRight(3), 'btn-ghost small'),
    button('Right 5', () => setDemoRight(5), 'btn-ghost small'),
    button('Low-conf', () => { controller.demo.lowConfidence = !controller.demo.lowConfidence; }, 'btn-ghost small'),
    button('Hide L hand', () => { controller.demo.leftPresent = !controller.demo.leftPresent; }, 'btn-ghost small'),
  ]);

  function setDemoLeft(g: 'fist' | 'five' | 'four-thumb-tuck' | 'thumb-only'): void {
    controller.demo.leftGesture = g;
    if (!store.status.demoMode) void controller.setDemoMode(true);
  }
  function setDemoRight(slot: number): void {
    controller.demo.rightSlot = slot;
    if (!store.status.demoMode) void controller.setDemoMode(true);
  }

  const guidance = el('p', { class: 'calib-guidance' }, [
    'Recognition problem vs audio problem? If a gesture below does not light up, it is a recognition issue (lighting, framing, swap-hands). If gestures light up but you hear nothing, it is an audio issue (start audio, check devices, master/mute).',
  ]);

  const body = el('div', {}, [
    el('p', { class: 'mode-hint' }, ['Camera orientation: the preview is mirrored like a mirror. Your real left hand controls effects; your real right hand selects voicings. Toggle Swap hands (Gesture tracking) if they are reversed.']),
    list,
    demoHint,
    demoRow,
    guidance,
  ]);
  return section('Calibration', body, { icon: '🎯' });
}

// ---------------------------------------------------------------------------
// Master output
// ---------------------------------------------------------------------------

function buildMaster(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const vol = slider({
    label: 'Master volume',
    min: 0,
    max: 1,
    step: 0.01,
    value: store.config.master.volume,
    format: pct,
    onInput: (v) => {
      store.updateConfig((c) => (c.master.volume = v));
      controller.engine?.applyMaster(store.config.master);
    },
  });
  const limiter = toggle({
    label: 'Output limiter (clip protection)',
    checked: store.config.master.limiter,
    onChange: (v) => {
      store.updateConfig((c) => (c.master.limiter = v));
      controller.engine?.applyMaster(store.config.master);
    },
  });
  const inMeter = meter('Input');
  const outMeter = meter('Output');
  reg(() => {
    inMeter.set(store.status.inputLevel, false);
    outMeter.set(store.status.outputLevel, store.status.clipping);
  });

  const body = el('div', {}, [
    el('div', { class: 'meters' }, [inMeter.root, outMeter.root]),
    vol.root,
    limiter.root,
  ]);
  return section('Master output', body, { icon: '📢' });
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

function buildDiagnostics(store: Store, controller: Controller, reg: (fn: () => void) => void): HTMLElement {
  const grid = el('div', { class: 'diag-grid' });
  const fields: [string, () => string][] = [
    ['Camera', () => store.status.diagnostics.camera],
    ['Microphone', () => store.status.diagnostics.microphone],
    ['Audio engine', () => store.status.diagnostics.engine],
    ['Gesture conf.', () => `${Math.round(store.status.diagnostics.gestureConfidence * 100)}%`],
    ['Pitch conf.', () => `${Math.round(store.status.diagnostics.pitchConfidence * 100)}%`],
    ['Latency', () => (store.status.diagnostics.latencyMs != null ? `${store.status.diagnostics.latencyMs.toFixed(0)} ms` : '—')],
    ['FPS', () => String(store.status.diagnostics.fps)],
  ];
  const valueEls = new Map<string, HTMLElement>();
  for (const [label] of fields) {
    const val = el('span', { class: 'diag-value' }, ['—']);
    valueEls.set(label, val);
    grid.append(el('div', { class: 'diag-cell' }, [el('span', { class: 'diag-label' }, [label]), val]));
  }
  reg(() => {
    for (const [label, getter] of fields) {
      const e = valueEls.get(label)!;
      e.textContent = getter();
    }
  });

  const errors = el('div', { class: 'error-list' });
  reg(() => {
    clear(errors);
    for (const msg of store.status.errors) {
      errors.append(el('div', { class: 'error-item' }, ['⚠ ', msg]));
    }
  });

  const recover = el('div', { class: 'btn-inline wrap' }, [
    button('Clear errors', () => store.clearErrors(), 'btn-ghost small'),
    button('Restart audio', async () => { await controller.stopAudio(); await controller.startAudio(); }, 'btn-ghost small'),
    button('Retry camera', () => void controller.startCamera(), 'btn-ghost small'),
    button('Reset settings', () => {
      if (confirm('Reset all settings to defaults? This clears saved preferences.')) {
        clearConfig();
        location.reload();
      }
    }, 'btn-ghost small danger'),
  ]);

  const body = el('div', {}, [grid, errors, recover]);
  return section('Diagnostics & recovery', body, { icon: '🩺' });
}

// ---------------------------------------------------------------------------
// Keyboard shortcuts
// ---------------------------------------------------------------------------

function installShortcuts(store: Store, controller: Controller): void {
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k >= '1' && k <= '5') {
      controller.setVoicingManual(parseInt(k, 10));
      e.preventDefault();
    } else if (k === 'q') controller.setModeManual('mute');
    else if (k === 'w') controller.setModeManual('vocoder-reverb');
    else if (k === 'e') controller.setModeManual('vocoder-dry');
    else if (k === 'r') controller.setModeManual('mic-reverb');
    else if (k === 'g') controller.toggleGestureEnabled(!store.config.gesture.enabled);
    else if (k === 'd') void controller.setDemoMode(!store.status.demoMode);
    else if (k === ' ') {
      if (store.status.engine === 'running') void controller.stopAudio();
      else void controller.startAudio();
      e.preventDefault();
    }
  });
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const db = (x: number) => `${x > 0 ? '+' : ''}${x} dB`;
