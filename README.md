# testing — demo apps

This repo hosts a couple of self-contained, single-file web demos. No build
step, no dependencies — open the HTML file in a browser (or serve the folder).

## Gesture Vocoder — `vocoder.html`

A hand-controlled vocoder. It uses the **webcam** to detect hand signals and the
**microphone** to feed a real-time channel vocoder built on the Web Audio API.
Speak into the mic and steer the robot voice with your hands.

```sh
python3 -m http.server 8000
# → http://localhost:8000/vocoder.html
```

Serve over `http://localhost` or `https://` — browsers only grant camera/mic
access on secure origins. Use earbuds to avoid feedback. On first run it fetches
the MediaPipe hand-tracking model, so it needs internet once.

**Mic input:** pick any input from the dropdown — the computer's built-in mic, an
external/USB mic, or an AirPods mic. You can switch on the fly.

**Left hand — output & reverb**
- ✊ closed fist → mute all output
- 🖐 all five fingers up → full output **with** reverb
- ✋ four fingers up, thumb tucked → full output, **no** reverb

**Right hand — voicing (fingers) & pitch (height)**
- ☝️ index → voicing 1
- ✌️ index + middle → voicing 2
- 🤟 index + middle + ring → voicing 3
- index + middle + ring + pinky → voicing 4
- 🖐 all five fingers → voicing 5
- Raise / lower the right hand to glide the pitch (snapped to a major scale).

Each voicing stacks more carrier voices (unison → fifth → triad → maj7 → add9).
If your left/right hands are detected reversed, toggle **swap L/R** in the UI.

---

# Lumos — AR Contact Lens Website

A single-page, interactive marketing site for **Lumos**, a concept augmented-reality
contact lens that projects a heads-up display directly onto the retina.

Everything lives in one self-contained file — no build step, no dependencies.

## Run it

Open `index.html` in any browser, or serve it:

```sh
python3 -m http.server 8000
# → http://localhost:8000
```

## What's inside

- **Hero** with an animated lens, HUD boot sequence, and floating info chips
- **Interactive demo** — four scenes (Navigate, Dine, Stargaze, Train) rendered as
  inline SVG, with:
  - AR information overlays showing what the lens adds (directions, translations,
    nutrition, allergen alerts, constellations, pace/heart-rate, and more)
  - a **HUD on/off toggle** to compare the world with and without Lumos
  - clickable **hotspots** that expand detail cards
  - gaze-style **parallax** that follows the cursor
- Features, "how it works", specs, and a waitlist form with a success state
- Scroll-reveal animations and `prefers-reduced-motion` support
