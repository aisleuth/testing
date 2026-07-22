// Builds synthetic MediaPipe-style landmark hands from a finger spec. Shared by
// demo mode (and available to tests) so simulated input flows through exactly
// the same recognition pipeline as real camera input.

import { LM, type Landmarks, type Point } from './recognizer.ts';

export interface FingerSpec {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

/**
 * Construct a 21-point hand pointing "up" (−y). Extended fingers place the tip
 * far from the wrist; folded fingers curl it back toward the palm. `jitter`
 * adds small random motion so the demo overlay looks alive.
 */
export function buildSyntheticHand(spec: FingerSpec, jitter = 0): Landmarks {
  const j = () => (jitter ? (Math.random() - 0.5) * jitter : 0);
  const p = (x: number, y: number): Point => ({ x: x + j(), y: y + j(), z: 0 });

  const lm: Landmarks = new Array(21).fill(null).map(() => p(0, 0));
  lm[LM.WRIST] = p(0, 0);
  lm[LM.MIDDLE_MCP] = p(0, -1);
  lm[LM.INDEX_MCP] = p(-0.3, -0.9);
  lm[LM.RING_MCP] = p(0.3, -0.9);
  lm[LM.PINKY_MCP] = p(0.6, -0.8);

  const setFinger = (mcpX: number, pip: number, tip: number, extended: boolean) => {
    lm[pip] = p(mcpX, -1.4);
    lm[tip] = extended ? p(mcpX, -2.2) : p(mcpX, -0.6);
  };
  setFinger(-0.3, LM.INDEX_PIP, LM.INDEX_TIP, spec.index);
  setFinger(0, LM.MIDDLE_PIP, LM.MIDDLE_TIP, spec.middle);
  setFinger(0.3, LM.RING_PIP, LM.RING_TIP, spec.ring);
  setFinger(0.6, LM.PINKY_PIP, LM.PINKY_TIP, spec.pinky);

  lm[LM.THUMB_CMC] = p(-0.4, -0.3);
  lm[LM.THUMB_MCP] = p(-0.6, -0.5);
  lm[LM.THUMB_IP] = p(-0.8, -0.6);
  lm[LM.THUMB_TIP] = spec.thumb ? p(-1.2, -0.7) : p(0.1, -0.55);
  return lm;
}

/** Finger spec for a right-hand voicing selection (1..5). */
export function rightSlotSpec(slot: number): FingerSpec {
  return {
    thumb: slot >= 5,
    index: slot >= 1,
    middle: slot >= 2,
    ring: slot >= 3,
    pinky: slot >= 4,
  };
}

export type DemoLeftGesture = 'fist' | 'five' | 'four-thumb-tuck' | 'thumb-only';

/** Finger spec for a left-hand effect gesture. */
export function leftGestureSpec(g: DemoLeftGesture): FingerSpec {
  switch (g) {
    case 'fist':
      return { thumb: false, index: false, middle: false, ring: false, pinky: false };
    case 'five':
      return { thumb: true, index: true, middle: true, ring: true, pinky: true };
    case 'four-thumb-tuck':
      return { thumb: false, index: true, middle: true, ring: true, pinky: true };
    case 'thumb-only':
      return { thumb: true, index: false, middle: false, ring: false, pinky: false };
  }
}
