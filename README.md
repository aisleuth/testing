# Gesture Vocoder

A **local, offline-capable Chrome web app** that turns webcam-recognised hand
gestures into live controls for a **polyphonic channel vocoder**. Your left hand
routes effects; your right hand selects one of five customisable chord voicings;
your voice is the modulator and a synthesised chord is the carrier — processed
through a *real* vocoder (not pitch-shifting or a voice effect).

Everything runs on-device in the browser. No accounts, no cloud, no backend, and
no internet connection is required after `npm install`.

<p align="center">
  <em>Left hand = effect mode · Right hand = voicing 1–5 · Your voice = the vocoder modulator</em>
</p>

---

## Quick start

```bash
npm install      # installs deps (also vendors MediaPipe WASM + model locally)
npm run dev      # starts Vite at http://127.0.0.1:5173
```

Open **http://127.0.0.1:5173** in **Google Chrome**, put on **headphones**, then:

1. Click **Start camera** and allow camera access.
2. Click **Start audio** and allow microphone access.
3. Raise both hands. Perform gestures, or explore hands-free with **Demo mode**.

Production build / local preview:

```bash
npm run build    # type-check + bundle to dist/ (assets fully self-contained)
npm run preview  # serves the built app at http://127.0.0.1:4173
```

> **Why localhost?** Chrome only grants camera/microphone access on secure
> origins. `localhost` / `127.0.0.1` counts as secure, so no HTTPS setup is
> needed for local use.

---

## Controls

### Left hand — effect mode

| Gesture | Mode | Result |
| --- | --- | --- |
| ✊ Closed fist | **Mute** | All app output muted (smooth ramp) |
| 🖐 Five fingers | **Vocoder + Reverb** | Vocoded voice with reverb |
| ✋ Four fingers, thumb tucked | **Vocoder (dry)** | Vocoded voice, no reverb |
| 👍 Thumb only | **Mic + Reverb** | Dry microphone with reverb, no vocoder |

### Right hand — voicing select

| Gesture | Selects |
| --- | --- |
| ☝ Index (1 finger) | Voicing 1 |
| ✌ Index + middle (2) | Voicing 2 |
| Index + middle + ring (3) | Voicing 3 |
| Four fingers (4) | Voicing 4 |
| 🖐 All five (5) | Voicing 5 |

A newly detected gesture must stay stable for the **hold time** (~200 ms,
adjustable) before it changes anything. Confidence thresholds, smoothing and
debouncing prevent accidental switching. **If a hand disappears or a pose is
unrecognised, the last valid setting is kept** — nothing resets or mutes on its
own.

The webcam preview is **mirrored** (like a mirror). Left/right refer to your
**actual** hands. If they are detected the wrong way round, toggle **Swap hands**
in *Gesture tracking* or *Calibration*.

### Keyboard & mouse fallbacks (every gesture has one)

| Key | Action |
| --- | --- |
| `1`–`5` | Select voicing 1–5 |
| `Q` / `W` / `E` / `R` | Mute / Vocoder+Reverb / Vocoder(dry) / Mic+Reverb |
| `G` | Toggle gesture control on/off |
| `D` | Toggle Demo mode |
| `Space` | Start / stop audio |

The **Manual control** panel has clickable buttons for all four modes and all
five voicings. All controls are keyboard-accessible with visible focus states,
text labels (not colour alone) and reasonable contrast.

---

## Voicings

Five customisable slots. Each has a **name**, **colour**, **carrier waveform**
(saw / square / pulse / triangle / sine / supersaw), **brightness**, and
**octave / inversion / spread** shaping. Each slot independently chooses one of
two pitch-reference modes:

- **Input-relative** — the app tracks the **stable fundamental of your voice**,
  treats it as the tonic, and builds the chord from **semitone intervals** above
  it (e.g. `0, 4, 7`). Pitch tracking is smoothed to prevent carrier jitter, and
  the **most recent reliable pitch is held** through brief unvoiced/noisy gaps.
- **Fixed-tonic** — choose a **tonic note + octave + major/minor key**, and enter
  a chord in **Roman-numeral notation** (`I`, `IV`, `iv`, `V7`, `ii°7`, `bVII`,
  figured-bass inversions like `V65`…). The **resolved pitches** are shown, and
  you can **edit notes directly on the piano roll** (which overrides the Roman
  chord until you click *Use chord*). Invalid notation shows a helpful inline
  error.

Every slot has a **Preview** button that auditions the chord **without needing a
hand gesture**. The active slot is highlighted in the chip row, the HUD and the
Manual-control buttons.

---

## Audio & routing

- **Modulator:** the selected microphone (built-in, USB, interface, AirPods…).
  Captured raw (echo-cancellation / noise-suppression / AGC disabled) to preserve
  vocal dynamics.
- **Carrier:** a polyphonic synth built from the active voicing's notes.
- **Vocoder:** a true **channel vocoder** — modulator and carrier are each split
  into log-spaced bands (8/16/24/32). Each modulator band's amplitude envelope
  (band-pass → full-wave rectify → low-pass) modulates, **at audio rate**, the
  gain of the matching carrier band. A noise carrier handles sibilant consonants.
- **Effects:** convolution **reverb** (size / decay / tone / mix) and a
  filtered feedback **delay** (time or tempo-sync / feedback / filter / mix).
- **Master:** volume, low/mid/high EQ, input & output meters, and an **output
  limiter** for clip protection.

**Mode transitions are click-free** — routing uses short gain ramps (~40 ms)
rather than connecting/disconnecting nodes.

**Dry microphone monitoring is OFF by default** for feedback safety, except that
the thumb-only *Mic + Reverb* mode intentionally routes the mic to the output.
The app warns you to use headphones before monitoring, flags **clipping /
feedback risk**, and protects the output with the limiter.

### Devices

Select **camera**, **audio input**, **audio output**, **input gain**, and
**dry-monitor level** from the *Audio & devices* section. Devices connected,
disconnected or changed **while running** are re-detected; if an in-use device
disappears you get a clear message and can reselect without reloading.

> **Output routing note:** choosing an audio **output** device uses
> `AudioContext.setSinkId`, available in **Chrome 110+**. On older builds the app
> tells you it cannot route to a chosen output and falls back to the system
> default. Camera / microphone / output **permission states** are shown as badges.

---

## States the UI communicates

First launch · waiting for permissions · permission denied · no camera · no
microphone · device disconnected · audio engine stopped · no hands · one hand ·
both hands · low-confidence gesture · invalid musical notation · clipping /
feedback risk · normal performance · demo mode. Each is surfaced through the
state pill, camera banner, per-hand HUD, meters and the **Diagnostics** panel
(camera / mic / engine status, gesture & pitch confidence, latency, FPS) with
one-click **recovery** actions (retry camera, retry mic, restart audio, clear
errors, reset settings).

---

## Demo mode (no hardware required)

If a real camera or microphone is unavailable, enable **Demo mode**. It simulates
left/right gestures, input pitch, audio levels and device errors — and drives the
**same application state transitions and the same audio engine** as live input
(synthetic landmarks flow through the real recogniser; a synthetic voice feeds
the real vocoder). Use the buttons in *Calibration* to fire each gesture and
confirm the pipeline reacts.

---

## Calibration

A short calibration section confirms camera orientation and handedness, shows a
live checklist of whether each required gesture is recognised, lets you adjust
the **confidence threshold** and **hold duration**, and helps you tell a
**recognition** problem (a gesture doesn't light up → lighting / framing /
swap-hands) from an **audio** problem (gestures light up but no sound → start
audio, check devices, master/mute).

---

## Privacy

All video and audio are processed **entirely on your device**. **No camera image
or microphone recording is ever stored or uploaded.** Only non-sensitive
preferences are saved locally (in `localStorage`): voicing definitions, audio &
effects settings, gesture thresholds, the swap-hands setting, device selections
and UI preferences. Use **Reset settings** to clear them.

---

## Architecture

Testable, single-responsibility modules with real-time work kept off the
render path where practical (native Web Audio nodes do the DSP; the analysis loop
avoids allocations and only re-sends carrier notes when they actually change).

```
src/
  music/       notes, Roman-numeral chords, voicing resolution   (pure, tested)
  gesture/     landmark→gesture recogniser, debounce stabiliser,  (pure, tested)
               MediaPipe hand-tracker wrapper, synthetic hands
  pitch/       YIN detector + smoothing/hold tracker              (pure, tested)
  audio/       DSP math (tested) + the Web Audio engine (vocoder,
               carrier, effects, routing, metering, limiter)
  devices/     enumeration, permissions, hot-plug, stream capture
  state/       reactive store, defaults, localStorage persistence (tested)
  demo/        gesture/pitch/level/error simulator
  ui/          camera view + overlay, control panel, voicing editor,
               piano roll, calibration, diagnostics, app-state
  controller.ts  orchestration hub + single analysis/render loop
```

**Tech:** TypeScript + Vite, Web Audio API (native-node channel vocoder),
[`@mediapipe/tasks-vision`](https://www.npmjs.com/package/@mediapipe/tasks-vision)
for hand landmarks (WASM runtime + model **vendored under `public/` for offline
use**), Vitest for unit tests, ESLint for linting.

---

## Development & validation

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint, zero warnings
npm run test        # vitest (74 unit tests)
npm run build       # type-check + production bundle
npm run check       # all of the above
```

Unit tests cover musical-note & Roman-numeral resolution, voicing reference-mode
switching, gesture classification for all four left-hand modes and five
right-hand selections, gesture debouncing & last-valid-setting behaviour, pitch
detection/tracking with hold, DSP band math, and persistence.

### What was verified in this environment

Because this development environment has **no physical webcam or microphone**,
hardware-dependent behaviour was validated through **Demo mode** driving the real
pipeline in headless Chromium:

- ✅ App loads with **no console/runtime errors**; analysis loop runs ~57–60 fps.
- ✅ Left gestures switch modes; right gestures select voicings — **with
  debounce/hold**; last-valid setting retained on hand loss.
- ✅ Real audio flows through the vocoder (measured input/output levels), pitch
  detected from the modulator (e.g. 160 Hz → `D#3`, confidence ~1.0), ~42 ms
  reported latency.
- ✅ Fixed-tonic ↔ input-relative switching; Roman resolution and inline errors
  for invalid notation; piano-roll editing.
- ✅ Two-column desktop layout and single-column responsive layout at laptop and
  narrow widths; active states unmistakable; no overflow/clipping.

### Remaining checks that require real hardware

These need a physical device and should be confirmed on a real machine:

- Recognition accuracy/robustness of **real hands** across lighting, distance and
  skin tones (thresholds and *Swap hands* are provided to tune this).
- **Live microphone → vocoder** intelligibility and latency on your interface.
- **Output device routing** via `setSinkId` to a specific non-default output.
- **Physical hot-plug** of a real camera / mic / interface mid-session.
- Real-world **feedback** behaviour with speakers vs headphones.

---

## Browser support & limitations

- Designed and tested for **Google Chrome** (desktop). Uses AudioWorklet-class
  Web Audio, `getUserMedia`, `enumerateDevices`, and `AudioContext.setSinkId`
  (Chrome 110+ for output selection).
- Requires a **secure context** (`localhost` or HTTPS) for device access.
- **Headphones strongly recommended** whenever the microphone reaches the output
  (Mic + Reverb mode or dry monitoring) to avoid feedback.
- First hand-tracking init loads a ~7.8 MB model from the local `public/` folder
  (no network) — expect a brief startup delay.
