// Monophonic pitch detection via the YIN algorithm. Pure + testable.
// Operates on a frame of time-domain samples; no audio/DOM dependencies.

export interface PitchResult {
  /** Detected fundamental in Hz, or 0 when unvoiced/undetected. */
  frequency: number;
  /** 0..1 confidence (1 - normalised YIN difference at the chosen lag). */
  confidence: number;
  /** RMS level of the analysed frame (0..1-ish). */
  rms: number;
  /** True when a stable pitch was found above the confidence threshold. */
  voiced: boolean;
}

export interface YinOptions {
  sampleRate: number;
  /** YIN absolute threshold (typical 0.10–0.20). Lower = stricter. */
  threshold?: number;
  minHz?: number;
  maxHz?: number;
  /** Frames below this RMS are treated as silence. */
  rmsFloor?: number;
}

/**
 * Detect the fundamental frequency of `buffer` using YIN.
 * @param buffer time-domain samples in [-1, 1].
 */
export function detectPitchYin(buffer: Float32Array, opts: YinOptions): PitchResult {
  const { sampleRate } = opts;
  const threshold = opts.threshold ?? 0.15;
  const minHz = opts.minHz ?? 65; // ~C2
  const maxHz = opts.maxHz ?? 1000;
  const rmsFloor = opts.rmsFloor ?? 0.008;

  const n = buffer.length;

  // RMS / voicing gate.
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += buffer[i] * buffer[i];
  const rms = Math.sqrt(sumSq / n);
  if (rms < rmsFloor) {
    return { frequency: 0, confidence: 0, rms, voiced: false };
  }

  const maxTau = Math.min(Math.floor(sampleRate / minHz), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxHz));

  // Difference function.
  const diff = new Float32Array(maxTau + 1);
  for (let tau = minTau; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < n - maxTau; i++) {
      const delta = buffer[i] - buffer[i + tau];
      sum += delta * delta;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalised difference.
  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = minTau; tau <= maxTau; tau++) {
    running += diff[tau];
    cmnd[tau] = running > 0 ? (diff[tau] * (tau - minTau + 1)) / running : 1;
  }

  // Absolute threshold: first local minimum below threshold.
  let tauEstimate = -1;
  for (let tau = minTau + 1; tau < maxTau; tau++) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 < maxTau && cmnd[tau + 1] < cmnd[tau]) tau++;
      tauEstimate = tau;
      break;
    }
  }

  // Fallback: global minimum of cmnd.
  if (tauEstimate === -1) {
    let best = Infinity;
    for (let tau = minTau + 1; tau < maxTau; tau++) {
      if (cmnd[tau] < best) {
        best = cmnd[tau];
        tauEstimate = tau;
      }
    }
    // Not confident enough.
    if (tauEstimate === -1 || best > 0.5) {
      return { frequency: 0, confidence: 0, rms, voiced: false };
    }
  }

  // Parabolic interpolation around tauEstimate for sub-sample accuracy.
  const betterTau = parabolicInterpolate(cmnd, tauEstimate);
  const frequency = sampleRate / betterTau;
  const confidence = Math.max(0, Math.min(1, 1 - cmnd[tauEstimate]));
  const voiced = confidence >= 1 - threshold - 0.35 && frequency >= minHz && frequency <= maxHz;

  return { frequency, confidence, rms, voiced };
}

function parabolicInterpolate(arr: Float32Array, x: number): number {
  const x0 = x > 0 ? x - 1 : x;
  const x2 = x < arr.length - 1 ? x + 1 : x;
  if (x0 === x || x2 === x) return x;
  const s0 = arr[x0];
  const s1 = arr[x];
  const s2 = arr[x2];
  const denom = s0 + s2 - 2 * s1;
  if (denom === 0) return x;
  return x + (s0 - s2) / (2 * denom);
}

/** Generate a test/preview tone buffer (sine) — used by tests and demo mode. */
export function generateSine(freq: number, sampleRate: number, length: number): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = Math.sin((2 * Math.PI * freq * i) / sampleRate);
  }
  return buf;
}
