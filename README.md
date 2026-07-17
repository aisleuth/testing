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
