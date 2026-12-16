/**
 * Token bucket mirroring Clothsy AI's limit of 12 try-on starts a minute per account.
 * Instead of letting a burst hit the API and come back as 429s, requests wait their turn
 * here (bounded), and the wait is reported in the latency breakdown.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private readonly waiters: Array<() => void> = [];

  constructor(
    readonly capacity: number,
    readonly refillPerMs: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }

  private refill(): void {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + (t - this.last) * this.refillPerMs);
    this.last = t;
  }

  /** Takes a token now if one is free. */
  tryTake(): boolean {
    this.refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      return true;
    }
    return false;
  }

  /** Milliseconds until the next token is free (0 if one is free now). */
  msUntilNext(): number {
    this.refill();
    return this.tokens >= 1 ? 0 : Math.ceil((1 - this.tokens) / this.refillPerMs);
  }

  available(): number {
    this.refill();
    return Math.floor(this.tokens);
  }

  /**
   * Waits for a token, up to maxWaitMs. Resolves with the time waited, or rejects with the
   * number of ms the caller should come back after.
   */
  async take(maxWaitMs: number, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<number> {
    const start = this.now();
    for (;;) {
      if (this.tryTake()) return this.now() - start;
      const wait = this.msUntilNext();
      if (this.now() - start + wait > maxWaitMs) throw new RateLimitedError(wait);
      await sleep(Math.min(wait, 1000));
    }
  }

  get queued(): number {
    return this.waiters.length;
  }
}

export class RateLimitedError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Rate limited, retry in ${retryAfterMs} ms`);
  }
}

/** One bucket per server instance: 12 starts a minute. */
export const tryOnStarts = new TokenBucket(12, 12 / 60_000);
/** Image uploads are free but limited to 30 a minute; keep a little headroom. */
export const imageUploads = new TokenBucket(28, 28 / 60_000);
/** Status checks: Clothsy allows 60 a minute per account. */
export const statusPolls = new TokenBucket(55, 55 / 60_000);
