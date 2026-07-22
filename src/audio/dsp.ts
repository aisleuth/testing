// Pure DSP helper math for the channel vocoder. No Web Audio here so it can be
// unit-tested in Node; audio/engine.ts wires these values into real nodes.

/** Log-spaced band centre frequencies between minHz and maxHz (inclusive). */
export function logBandFrequencies(count: number, minHz = 130, maxHz = 7000): number[] {
  if (count < 1) return [];
  if (count === 1) return [Math.sqrt(minHz * maxHz)];
  const out: number[] = [];
  const ratio = Math.pow(maxHz / minHz, 1 / (count - 1));
  let f = minHz;
  for (let i = 0; i < count; i++) {
    out.push(f);
    f *= ratio;
  }
  return out;
}

/**
 * Per-band filter Q from neighbour spacing (centre / bandwidth). Wider bands
 * (fewer of them) get a lower Q; more bands get a higher, narrower Q.
 */
export function bandQ(frequencies: number[]): number[] {
  const n = frequencies.length;
  return frequencies.map((f, i) => {
    const lower = i > 0 ? frequencies[i - 1] : f / (frequencies[1] / frequencies[0]);
    const upper = i < n - 1 ? frequencies[i + 1] : f * (frequencies[1] / frequencies[0]);
    const bandwidth = Math.max(1, (upper - lower) / 2);
    return Math.max(1.5, Math.min(18, f / bandwidth));
  });
}

/** Envelope-follower low-pass cutoff (Hz) from a 0..1 response control. */
export function responseToCutoff(response: number): number {
  const r = Math.max(0, Math.min(1, response));
  return 6 + r * 44; // 6 Hz (smooth) .. 50 Hz (snappy)
}

/** WaveShaper curve implementing full-wave rectification (|x|). */
export function makeRectifierCurve(length = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const x = (i / (length - 1)) * 2 - 1;
    curve[i] = Math.abs(x);
  }
  return curve;
}

/** Soft-clip curve (tanh-like) for the output limiter's shaper stage. */
export function makeSoftClipCurve(amount = 2.2, length = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(length);
  const k = amount;
  for (let i = 0; i < length; i++) {
    const x = (i / (length - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return curve;
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  return 20 * Math.log10(Math.max(1e-6, gain));
}

/** Frequency ratio for a formant/spectral shift in semitones. */
export function formantRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

/** Equal-power-ish carrier gain for a chord of `n` notes to avoid summing clip. */
export function voiceGainForCount(n: number): number {
  if (n <= 0) return 0;
  return 1 / Math.sqrt(n);
}

/** RMS of a time-domain frame. */
export function rms(buffer: Float32Array): number {
  let s = 0;
  for (let i = 0; i < buffer.length; i++) s += buffer[i] * buffer[i];
  return Math.sqrt(s / buffer.length);
}

/** Peak absolute sample of a frame. */
export function peak(buffer: Float32Array): number {
  let p = 0;
  for (let i = 0; i < buffer.length; i++) {
    const a = Math.abs(buffer[i]);
    if (a > p) p = a;
  }
  return p;
}

/** Map a linear amplitude to a 0..1 meter position (dBFS scaled). */
export function amplitudeToMeter(amp: number, floorDb = -60): number {
  const db = gainToDb(amp);
  return Math.max(0, Math.min(1, (db - floorDb) / -floorDb));
}
