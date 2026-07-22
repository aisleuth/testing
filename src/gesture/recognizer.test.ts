import { describe, it, expect } from 'vitest';
import {
  classifyHands,
  computeFingerMetrics,
  rightGestureToSlot,
  type Landmarks,
  type RawHand,
  LM,
} from './recognizer.ts';

/**
 * Build a synthetic 21-point hand. Fingers point "up" (negative y).
 * Extended fingers place their tip far from the wrist; folded fingers curl the
 * tip back near the palm. The thumb is placed away from / near the palm centre.
 */
function buildHand(spec: {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}): Landmarks {
  const lm: Point[] = new Array(21).fill(null).map(() => ({ x: 0, y: 0, z: 0 }));
  type Point = { x: number; y: number; z: number };
  const wrist = { x: 0, y: 0, z: 0 };
  lm[LM.WRIST] = wrist;
  // Middle MCP sets the hand scale (distance 1 from wrist).
  lm[LM.MIDDLE_MCP] = { x: 0, y: -1, z: 0 };
  lm[LM.INDEX_MCP] = { x: -0.3, y: -0.9, z: 0 };
  lm[LM.RING_MCP] = { x: 0.3, y: -0.9, z: 0 };
  lm[LM.PINKY_MCP] = { x: 0.6, y: -0.8, z: 0 };

  // Per-finger: PIP at ~1.4 from wrist; extended tip at 2.2, folded tip at 0.6.
  const setFinger = (mcpX: number, pip: number, tip: number, extended: boolean) => {
    lm[pip] = { x: mcpX, y: -1.4, z: 0 };
    lm[tip] = extended ? { x: mcpX, y: -2.2, z: 0 } : { x: mcpX, y: -0.6, z: 0 };
  };
  setFinger(-0.3, LM.INDEX_PIP, LM.INDEX_TIP, spec.index);
  setFinger(0, LM.MIDDLE_PIP, LM.MIDDLE_TIP, spec.middle);
  setFinger(0.3, LM.RING_PIP, LM.RING_TIP, spec.ring);
  setFinger(0.6, LM.PINKY_PIP, LM.PINKY_TIP, spec.pinky);

  // Palm centre ~ (0.1, -0.57). Extended thumb sits far to the side; folded
  // thumb tucks across the palm near the centre.
  lm[LM.THUMB_CMC] = { x: -0.4, y: -0.3, z: 0 };
  lm[LM.THUMB_MCP] = { x: -0.6, y: -0.5, z: 0 };
  lm[LM.THUMB_IP] = { x: -0.8, y: -0.6, z: 0 };
  lm[LM.THUMB_TIP] = spec.thumb ? { x: -1.2, y: -0.7, z: 0 } : { x: 0.1, y: -0.55, z: 0 };
  return lm;
}

function hand(handedness: 'Left' | 'Right', spec: Parameters<typeof buildHand>[0]): RawHand {
  return { landmarks: buildHand(spec), handedness, score: 0.95 };
}

describe('computeFingerMetrics', () => {
  it('detects an open hand (all extended)', () => {
    const m = computeFingerMetrics(
      buildHand({ thumb: true, index: true, middle: true, ring: true, pinky: true }),
    );
    expect(m.states).toEqual({
      thumb: true,
      index: true,
      middle: true,
      ring: true,
      pinky: true,
    });
  });

  it('detects a closed fist (none extended)', () => {
    const m = computeFingerMetrics(
      buildHand({ thumb: false, index: false, middle: false, ring: false, pinky: false }),
    );
    expect(Object.values(m.states).every((v) => v === false)).toBe(true);
  });
});

describe('left-hand gesture classification', () => {
  const cases: Array<[Parameters<typeof buildHand>[0], string]> = [
    [{ thumb: false, index: false, middle: false, ring: false, pinky: false }, 'fist'],
    [{ thumb: true, index: true, middle: true, ring: true, pinky: true }, 'five'],
    [{ thumb: false, index: true, middle: true, ring: true, pinky: true }, 'four-thumb-tuck'],
    [{ thumb: true, index: false, middle: false, ring: false, pinky: false }, 'thumb-only'],
  ];
  for (const [spec, expected] of cases) {
    it(`classifies ${expected}`, () => {
      const { left } = classifyHands([hand('Left', spec)]);
      expect(left?.gesture).toBe(expected);
      expect(left?.confidence).toBeGreaterThan(0.5);
    });
  }
});

describe('right-hand gesture classification', () => {
  const cases: Array<[Parameters<typeof buildHand>[0], string, number]> = [
    [{ thumb: false, index: true, middle: false, ring: false, pinky: false }, 'one', 1],
    [{ thumb: false, index: true, middle: true, ring: false, pinky: false }, 'two', 2],
    [{ thumb: false, index: true, middle: true, ring: true, pinky: false }, 'three', 3],
    [{ thumb: false, index: true, middle: true, ring: true, pinky: true }, 'four', 4],
    [{ thumb: true, index: true, middle: true, ring: true, pinky: true }, 'five', 5],
  ];
  for (const [spec, expected, slot] of cases) {
    it(`classifies ${expected} -> slot ${slot}`, () => {
      const { right } = classifyHands([hand('Right', spec)]);
      expect(right?.gesture).toBe(expected);
      expect(rightGestureToSlot(right!.gesture as never)).toBe(slot);
    });
  }
});

describe('hand role assignment', () => {
  it('assigns both hands from a two-hand frame', () => {
    const res = classifyHands([
      hand('Left', { thumb: false, index: false, middle: false, ring: false, pinky: false }),
      hand('Right', { thumb: false, index: true, middle: false, ring: false, pinky: false }),
    ]);
    expect(res.left?.gesture).toBe('fist');
    expect(res.right?.gesture).toBe('one');
  });

  it('swapHands flips role assignment', () => {
    const res = classifyHands(
      [hand('Left', { thumb: false, index: true, middle: false, ring: false, pinky: false })],
      true,
    );
    // A "Left"-labelled hand becomes the right role when swapped.
    expect(res.right).not.toBeNull();
    expect(res.left).toBeNull();
    expect(res.right?.gesture).toBe('one');
  });
});
