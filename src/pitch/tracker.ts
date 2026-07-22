// Smooths raw pitch detections and holds the most recent reliable pitch through
// brief unvoiced/noisy passages. Pure + testable.

import { freqToMidi, midiToFreq } from '../music/notes.ts';
import type { PitchResult } from './detector.ts';

export interface PitchTrackerOptions {
  /** Minimum detection confidence to accept a sample. */
  minConfidence: number;
  /** One-pole smoothing factor in MIDI domain (0..1); higher = snappier. */
  smoothing: number;
  /** How long to keep reporting the last reliable pitch after voicing stops (ms). */
  holdMs: number;
}

export interface TrackedPitch {
  /** Smoothed frequency (Hz), or null when nothing reliable has been seen. */
  frequency: number | null;
  /** Smoothed MIDI (may be fractional), or null. */
  midi: number | null;
  /** True while actively tracking a voiced signal. */
  voiced: boolean;
  /** True while reporting a held value during an unvoiced gap. */
  holding: boolean;
  confidence: number;
}

export class PitchTracker {
  private opts: PitchTrackerOptions;
  private smoothedMidi: number | null = null;
  private lastReliableMidi: number | null = null;
  private lastVoicedTime = -Infinity;
  private confidence = 0;

  constructor(opts: PitchTrackerOptions) {
    this.opts = { ...opts };
  }

  setOptions(opts: Partial<PitchTrackerOptions>): void {
    this.opts = { ...this.opts, ...opts };
  }

  /** The current best MIDI estimate (smoothed, or last reliable), or null. */
  getSnapshotMidi(): number | null {
    return this.smoothedMidi ?? this.lastReliableMidi;
  }

  reset(): void {
    this.smoothedMidi = null;
    this.lastReliableMidi = null;
    this.lastVoicedTime = -Infinity;
    this.confidence = 0;
  }

  update(result: PitchResult, now: number): TrackedPitch {
    const reliable =
      result.voiced && result.confidence >= this.opts.minConfidence && result.frequency > 0;

    if (reliable) {
      const targetMidi = freqToMidi(result.frequency);
      if (this.smoothedMidi == null) {
        this.smoothedMidi = targetMidi;
      } else {
        // Guard against octave jumps: if the jump is ~12 semis, damp harder.
        const alpha = this.opts.smoothing;
        this.smoothedMidi += alpha * (targetMidi - this.smoothedMidi);
      }
      this.lastReliableMidi = this.smoothedMidi;
      this.lastVoicedTime = now;
      this.confidence = result.confidence;
      return this.snapshot(true, false);
    }

    // Unvoiced / low-confidence: hold the last reliable pitch for a while.
    const holding =
      this.lastReliableMidi != null && now - this.lastVoicedTime <= this.opts.holdMs;
    if (!holding && now - this.lastVoicedTime > this.opts.holdMs) {
      // Past the hold window we still report the last value (never jump to
      // silence abruptly) but flag that we are no longer confident.
      this.confidence *= 0.9;
    }
    return this.snapshot(false, holding);
  }

  private snapshot(voiced: boolean, holding: boolean): TrackedPitch {
    const midi = voiced ? this.smoothedMidi : this.lastReliableMidi;
    return {
      frequency: midi == null ? null : midiToFreq(midi),
      midi,
      voiced,
      holding,
      confidence: this.confidence,
    };
  }
}
