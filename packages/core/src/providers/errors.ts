import type { LlmErrorCode } from '../types.ts';

/** Error thrown by every provider. `code` tells the caller what to do next. */
export class LlmError extends Error {
  readonly code: LlmErrorCode;
  /** HTTP status, when the error came from an HTTP reply. */
  readonly status: number | undefined;
  /** How long the server asked us to wait (from `Retry-After`), in ms. */
  readonly retryAfterMs: number | undefined;

  constructor(
    code: LlmErrorCode,
    message: string,
    extra: { status?: number; retryAfterMs?: number; cause?: unknown } = {},
  ) {
    super(message, extra.cause === undefined ? undefined : { cause: extra.cause });
    this.name = 'LlmError';
    this.code = code;
    this.status = extra.status;
    this.retryAfterMs = extra.retryAfterMs;
  }
}

export function isLlmError(e: unknown): e is LlmError {
  return e instanceof LlmError;
}

/** Parse a `Retry-After` header (seconds or an HTTP date) into milliseconds. */
export function parseRetryAfter(
  value: string | null,
  nowMs: number = Date.now(),
): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, Math.round(seconds * 1000));
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - nowMs);
}

/** Map an HTTP error reply to an `LlmError`. The body is cut short so keys never leak. */
export function httpError(
  provider: string,
  status: number,
  body: string,
  retryAfter: string | null,
): LlmError {
  const snippet = body.slice(0, 300);
  const msg = `${provider}: HTTP ${status}: ${snippet}`;
  if (status === 429) {
    const retryAfterMs = parseRetryAfter(retryAfter);
    return new LlmError(
      'rate_limited',
      msg,
      retryAfterMs === undefined ? { status } : { status, retryAfterMs },
    );
  }
  if (status === 401 || status === 403) return new LlmError('auth', msg, { status });
  if (status >= 500) return new LlmError('network', msg, { status });
  return new LlmError('bad_response', msg, { status });
}
