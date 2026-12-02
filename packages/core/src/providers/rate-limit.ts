import type { LlmChatRequest, LlmChatResponse, LlmProvider, ProviderKind } from '../types.ts';
import { systemClock, type Clock } from './clock.ts';
import { isLlmError } from './errors.ts';

/**
 * Keeps us under a free tier's requests-per-minute limit.
 * Sliding window: at most `rpm` requests in any 60 s.
 */
export class RateLimiter {
  private readonly stamps: number[] = [];
  private readonly rpm: number;
  private readonly clock: Clock;

  constructor(rpm: number, clock: Clock = systemClock) {
    this.rpm = rpm;
    this.clock = clock;
    if (!(rpm > 0)) throw new Error(`rate limit: rpm must be > 0, got ${rpm}`);
  }

  /** Wait until one more request is allowed, then count it. */
  async acquire(signal?: AbortSignal): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      while (this.stamps.length > 0 && now - (this.stamps[0] ?? 0) >= 60_000) this.stamps.shift();
      if (this.stamps.length < this.rpm) {
        this.stamps.push(now);
        return;
      }
      const waitMs = 60_000 - (now - (this.stamps[0] ?? now)) + 1;
      await this.clock.sleep(waitMs, signal);
    }
  }
}

export interface RetryOptions {
  /** Extra tries after the first one. Default 4. */
  maxRetries?: number;
  /** First wait when the server gives no `Retry-After`. Default 2000 ms. */
  baseDelayMs?: number;
  /** Never wait longer than this for one try. Default 60 000 ms. */
  maxDelayMs?: number;
  clock?: Clock;
}

/** Back off and retry on HTTP 429 (`rate_limited`) and on network / 5xx errors. */
export async function withBackoff<T>(
  fn: () => Promise<T>,
  opts: RetryOptions = {},
  signal?: AbortSignal,
): Promise<T> {
  const maxRetries = opts.maxRetries ?? 4;
  const base = opts.baseDelayMs ?? 2000;
  const maxDelay = opts.maxDelayMs ?? 60_000;
  const clock = opts.clock ?? systemClock;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const retryable = isLlmError(e) && (e.code === 'rate_limited' || e.code === 'network');
      if (!retryable || attempt >= maxRetries) throw e;
      const fromServer = e.code === 'rate_limited' ? e.retryAfterMs : undefined;
      const delay = Math.min(maxDelay, fromServer ?? base * 2 ** attempt);
      await clock.sleep(delay, signal);
    }
  }
}

/** Wraps a provider with the rpm limiter and 429 backoff. */
export class RateLimitedProvider implements LlmProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  private readonly limiter: RateLimiter | undefined;
  private readonly inner: LlmProvider;
  private readonly retry: RetryOptions;

  constructor(
    inner: LlmProvider,
    opts: { rpm?: number; retry?: RetryOptions; clock?: Clock } = {},
  ) {
    this.inner = inner;
    this.kind = inner.kind;
    this.model = inner.model;
    const clock = opts.clock ?? systemClock;
    this.limiter = opts.rpm === undefined ? undefined : new RateLimiter(opts.rpm, clock);
    this.retry = { clock, ...opts.retry };
  }

  chat(req: LlmChatRequest, opts?: { signal?: AbortSignal }): Promise<LlmChatResponse> {
    const signal = opts?.signal;
    return withBackoff(
      async () => {
        await this.limiter?.acquire(signal);
        return this.inner.chat(req, opts);
      },
      this.retry,
      signal,
    );
  }
}
