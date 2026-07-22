// Debouncing / hold logic for gesture-driven settings. Pure + testable.
//
// A candidate value must persist above a confidence threshold for `holdMs`
// before it is committed. Missing hands, low confidence, or unrecognised poses
// are ignored — the last committed value is retained (never auto-reset).

export interface StabilizerOptions {
  /** How long a new value must persist before it is committed (ms). */
  holdMs: number;
  /** Minimum sample confidence (0..1) to be considered at all. */
  confidenceThreshold: number;
}

export interface StabilizerResult<T> {
  /** The currently committed value (may be the previous one). */
  committed: T | null;
  /** True only on the tick where `committed` changed. */
  changed: boolean;
  /** A value being observed but not yet committed, for UI feedback. */
  candidate: T | null;
  /** 0..1 progress toward committing the candidate. */
  progress: number;
}

export class GestureStabilizer<T> {
  private committed: T | null;
  private candidate: T | null = null;
  private candidateSince = 0;
  private lastNow = 0;
  private opts: StabilizerOptions;

  constructor(opts: StabilizerOptions, initial: T | null = null) {
    this.opts = { ...opts };
    this.committed = initial;
  }

  setOptions(opts: Partial<StabilizerOptions>): void {
    this.opts = { ...this.opts, ...opts };
  }

  getCommitted(): T | null {
    return this.committed;
  }

  /** Force a committed value (e.g. from a manual control), clearing candidates. */
  force(value: T | null): void {
    this.committed = value;
    this.candidate = null;
  }

  /**
   * Feed one sample.
   * @param value recognised value, or null when there is no valid sample.
   * @param confidence 0..1 sample confidence.
   * @param now monotonic timestamp in ms.
   */
  update(value: T | null, confidence: number, now: number): StabilizerResult<T> {
    this.lastNow = now;
    // Ignore invalid / low-confidence samples: retain last committed value.
    if (value == null || confidence < this.opts.confidenceThreshold) {
      this.candidate = null;
      return this.result(false);
    }

    // Already committed — nothing to do.
    if (value === this.committed) {
      this.candidate = null;
      return this.result(false);
    }

    // New candidate or continuing an existing one.
    if (this.candidate !== value) {
      this.candidate = value;
      this.candidateSince = now;
    }

    if (now - this.candidateSince >= this.opts.holdMs) {
      this.committed = value;
      this.candidate = null;
      return this.result(true);
    }

    return this.result(false);
  }

  private result(changed: boolean): StabilizerResult<T> {
    return {
      committed: this.committed,
      changed,
      candidate: this.candidate,
      progress: this.progressAt(this.lastNow),
    };
  }

  /** Progress (0..1) of the current candidate toward commit, at time `now`. */
  progressAt(now: number): number {
    if (this.candidate == null || this.opts.holdMs <= 0) return 0;
    return Math.max(0, Math.min(1, (now - this.candidateSince) / this.opts.holdMs));
  }
}
