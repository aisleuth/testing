// Pure hand-gesture recognition from MediaPipe-style landmarks.
// No DOM, no MediaPipe imports here — the tracker feeds plain landmark arrays,
// which keeps classification fully unit-testable.

export interface Point {
  x: number;
  y: number;
  z?: number;
}

export type Landmarks = Point[]; // 21 points, MediaPipe hand topology.

export type Handedness = 'Left' | 'Right';

export interface RawHand {
  landmarks: Landmarks;
  /** MediaPipe handedness label (already mirror-aware in its model). */
  handedness: Handedness;
  /** 0..1 detection/handedness confidence. */
  score: number;
}

export type HandRole = 'left' | 'right';

export interface FingerStates {
  thumb: boolean;
  index: boolean;
  middle: boolean;
  ring: boolean;
  pinky: boolean;
}

export type LeftGesture = 'fist' | 'five' | 'four-thumb-tuck' | 'thumb-only' | 'unknown';
export type RightGesture = 'one' | 'two' | 'three' | 'four' | 'five' | 'unknown';

export interface HandAnalysis {
  role: HandRole;
  handedness: Handedness;
  fingers: FingerStates;
  extendedCount: number;
  /** Role-specific gesture name. */
  gesture: LeftGesture | RightGesture;
  /** 0..1 confidence combining detection score and pose clarity. */
  confidence: number;
  landmarks: Landmarks;
}

export interface HandsAnalysis {
  left: HandAnalysis | null;
  right: HandAnalysis | null;
}

// MediaPipe hand landmark indices.
export const LM = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_TIP: 20,
} as const;

function dist(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function centroid(...pts: Point[]): Point {
  const n = pts.length;
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of pts) {
    x += p.x;
    y += p.y;
    z += p.z ?? 0;
  }
  return { x: x / n, y: y / n, z: z / n };
}

/**
 * Confidence in a binary extended/folded decision: how far the measured value
 * sits from the decision boundary, in either direction. A decisively folded
 * finger is just as "clear" as a decisively extended one.
 */
function clarity(distanceFromBoundary: number, scale: number): number {
  return Math.max(0, Math.min(1, Math.abs(distanceFromBoundary) / scale));
}

export interface FingerClarity {
  thumb: number;
  index: number;
  middle: number;
  ring: number;
  pinky: number;
}

export interface FingerMetrics {
  states: FingerStates;
  /** Per-finger clarity 0..1 (how decisive the extended/folded decision was). */
  clarity: FingerClarity;
  handScale: number;
}

/**
 * Compute finger extension using orientation-tolerant geometry:
 * a non-thumb finger is "extended" when its tip is farther from the wrist
 * than its PIP joint (curled fingers pull the tip back toward the palm).
 * The thumb is judged by how far its tip sits from the palm centre.
 */
export function computeFingerMetrics(lm: Landmarks): FingerMetrics {
  const wrist = lm[LM.WRIST];
  const handScale = Math.max(1e-6, dist(wrist, lm[LM.MIDDLE_MCP]));

  const finger = (tip: number, pip: number) => {
    // Boundary at +0.15: curled fingers pull the tip back toward the wrist.
    const margin = (dist(lm[tip], wrist) - dist(lm[pip], wrist)) / handScale - 0.15;
    return { extended: margin > 0, c: clarity(margin, 0.5) };
  };

  const index = finger(LM.INDEX_TIP, LM.INDEX_PIP);
  const middle = finger(LM.MIDDLE_TIP, LM.MIDDLE_PIP);
  const ring = finger(LM.RING_TIP, LM.RING_PIP);
  const pinky = finger(LM.PINKY_TIP, LM.PINKY_PIP);

  // Thumb: distance from palm centre, normalised by hand scale.
  const palm = centroid(lm[LM.WRIST], lm[LM.INDEX_MCP], lm[LM.PINKY_MCP]);
  const thumbMargin = dist(lm[LM.THUMB_TIP], palm) / handScale - 0.95;
  const thumb = { extended: thumbMargin > 0, c: clarity(thumbMargin, 0.5) };

  return {
    states: {
      thumb: thumb.extended,
      index: index.extended,
      middle: middle.extended,
      ring: ring.extended,
      pinky: pinky.extended,
    },
    clarity: {
      thumb: thumb.c,
      index: index.c,
      middle: middle.c,
      ring: ring.c,
      pinky: pinky.c,
    },
    handScale,
  };
}

function classifyLeft(f: FingerStates): LeftGesture {
  const others = !f.index && !f.middle && !f.ring && !f.pinky;
  if (!f.thumb && others) return 'fist';
  if (f.thumb && f.index && f.middle && f.ring && f.pinky) return 'five';
  if (!f.thumb && f.index && f.middle && f.ring && f.pinky) return 'four-thumb-tuck';
  if (f.thumb && others) return 'thumb-only';
  return 'unknown';
}

function classifyRight(f: FingerStates): RightGesture {
  if (f.index && !f.middle && !f.ring && !f.pinky) return 'one';
  if (f.index && f.middle && !f.ring && !f.pinky) return 'two';
  if (f.index && f.middle && f.ring && !f.pinky) return 'three';
  if (f.index && f.middle && f.ring && f.pinky && !f.thumb) return 'four';
  if (f.index && f.middle && f.ring && f.pinky && f.thumb) return 'five';
  return 'unknown';
}

function analyze(hand: RawHand, role: HandRole): HandAnalysis {
  const m = computeFingerMetrics(hand.landmarks);
  const f = m.states;
  const extendedCount = Number(f.thumb) + Number(f.index) + Number(f.middle) + Number(f.ring) + Number(f.pinky);
  const gesture = role === 'left' ? classifyLeft(f) : classifyRight(f);

  // Pose clarity = the weakest finger decision; unknown poses get penalised.
  const clr = m.clarity;
  const poseClarity = Math.min(clr.thumb, clr.index, clr.middle, clr.ring, clr.pinky);
  const known = gesture !== 'unknown';
  const confidence = hand.score * (0.35 + 0.65 * poseClarity) * (known ? 1 : 0.4);

  return {
    role,
    handedness: hand.handedness,
    fingers: f,
    extendedCount,
    gesture,
    confidence: Math.max(0, Math.min(1, confidence)),
    landmarks: hand.landmarks,
  };
}

/**
 * Assign detected hands to left/right performer roles and classify each.
 *
 * MediaPipe's handedness label is mirror-aware, so it names the performer's
 * actual hand. `swapHands` flips the mapping for camera setups where that
 * detection is inverted.
 */
export function classifyHands(hands: RawHand[], swapHands = false): HandsAnalysis {
  let left: HandAnalysis | null = null;
  let right: HandAnalysis | null = null;

  for (const hand of hands) {
    let role: HandRole = hand.handedness === 'Left' ? 'left' : 'right';
    if (swapHands) role = role === 'left' ? 'right' : 'left';
    const a = analyze(hand, role);
    // If both hands claim the same role, keep the higher-confidence one.
    if (role === 'left') {
      if (!left || a.confidence > left.confidence) left = a;
    } else {
      if (!right || a.confidence > right.confidence) right = a;
    }
  }

  return { left, right };
}

/** Which voicing slot (1..5) a right-hand gesture selects, or null. */
export function rightGestureToSlot(g: RightGesture): number | null {
  switch (g) {
    case 'one':
      return 1;
    case 'two':
      return 2;
    case 'three':
      return 3;
    case 'four':
      return 4;
    case 'five':
      return 5;
    default:
      return null;
  }
}
