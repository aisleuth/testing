import { describe, it, expect } from 'vitest';
import {
  logBandFrequencies,
  bandQ,
  responseToCutoff,
  makeRectifierCurve,
  dbToGain,
  gainToDb,
  formantRatio,
  voiceGainForCount,
  rms,
  peak,
  amplitudeToMeter,
} from './dsp.ts';

describe('logBandFrequencies', () => {
  it('spans the requested range with the requested count', () => {
    const f = logBandFrequencies(16, 130, 7000);
    expect(f).toHaveLength(16);
    expect(f[0]).toBeCloseTo(130, 5);
    expect(f[15]).toBeCloseTo(7000, 2);
  });

  it('is monotonically increasing and log-spaced', () => {
    const f = logBandFrequencies(8, 100, 6400);
    for (let i = 1; i < f.length; i++) expect(f[i]).toBeGreaterThan(f[i - 1]);
    // constant ratio between neighbours
    const r0 = f[1] / f[0];
    const r1 = f[2] / f[1];
    expect(r1).toBeCloseTo(r0, 5);
  });
});

describe('bandQ', () => {
  it('produces positive, bounded Q values matching band count', () => {
    const f = logBandFrequencies(24, 130, 7000);
    const q = bandQ(f);
    expect(q).toHaveLength(24);
    for (const v of q) {
      expect(v).toBeGreaterThanOrEqual(1.5);
      expect(v).toBeLessThanOrEqual(18);
    }
  });

  it('more bands give higher (narrower) Q than fewer bands', () => {
    const qFew = bandQ(logBandFrequencies(8, 130, 7000));
    const qMany = bandQ(logBandFrequencies(32, 130, 7000));
    const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    expect(avg(qMany)).toBeGreaterThan(avg(qFew));
  });
});

describe('scalar helpers', () => {
  it('responseToCutoff maps 0..1 into a musical range', () => {
    expect(responseToCutoff(0)).toBeCloseTo(6, 5);
    expect(responseToCutoff(1)).toBeCloseTo(50, 5);
    expect(responseToCutoff(0.5)).toBeGreaterThan(6);
  });

  it('dB <-> gain round-trips', () => {
    expect(dbToGain(0)).toBeCloseTo(1, 6);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 2);
    expect(gainToDb(dbToGain(-12))).toBeCloseTo(-12, 4);
  });

  it('formantRatio is an octave at ±12 semitones', () => {
    expect(formantRatio(12)).toBeCloseTo(2, 6);
    expect(formantRatio(-12)).toBeCloseTo(0.5, 6);
    expect(formantRatio(0)).toBeCloseTo(1, 6);
  });

  it('voiceGainForCount normalises polyphony', () => {
    expect(voiceGainForCount(0)).toBe(0);
    expect(voiceGainForCount(1)).toBeCloseTo(1, 6);
    expect(voiceGainForCount(4)).toBeCloseTo(0.5, 6);
  });
});

describe('metering', () => {
  it('rectifier curve is symmetric |x|', () => {
    const c = makeRectifierCurve(1024);
    expect(c[0]).toBeCloseTo(1, 3); // x=-1 -> 1
    expect(c[c.length - 1]).toBeCloseTo(1, 3); // x=1 -> 1
    expect(c[Math.floor(c.length / 2)]).toBeCloseTo(0, 2); // x~0 -> 0
  });

  it('rms and peak of a sine', () => {
    const n = 1000;
    const buf = new Float32Array(n);
    for (let i = 0; i < n; i++) buf[i] = Math.sin((2 * Math.PI * i) / 100);
    expect(peak(buf)).toBeCloseTo(1, 1);
    expect(rms(buf)).toBeCloseTo(Math.SQRT1_2, 1);
  });

  it('amplitudeToMeter is monotonic and bounded', () => {
    expect(amplitudeToMeter(0)).toBe(0);
    expect(amplitudeToMeter(1)).toBeCloseTo(1, 5);
    expect(amplitudeToMeter(0.5)).toBeGreaterThan(0);
    expect(amplitudeToMeter(0.5)).toBeLessThan(1);
  });
});
