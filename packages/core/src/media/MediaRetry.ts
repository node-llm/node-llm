import {
  InsufficientQuotaError,
  NetworkError,
  RateLimitError,
  ServerError
} from "../errors/index.js";

export interface MediaRetryOptions {
  /** Tries per HTTP call, the first included. Default 4; 1 turns retries off. */
  attempts?: number;
  /** First wait before a retry, in ms. It doubles on each retry. Default 2000. */
  delayMs?: number;
  /** Longest wait between retries, in ms. Default 30000. */
  maxDelayMs?: number;
}

const DEFAULTS: Required<MediaRetryOptions> = { attempts: 4, delayMs: 2000, maxDelayMs: 30_000 };

/** A rate limit (429), a server error (5xx) or a dropped connection: worth another try. */
export function isTransientMediaError(error: unknown): boolean {
  if (error instanceof InsufficientQuotaError) return false;
  return (
    error instanceof RateLimitError || error instanceof ServerError || error instanceof NetworkError
  );
}

/**
 * Runs one HTTP call, retrying rate limits (429), server errors (5xx) and dropped connections
 * with exponential back-off. A `Retry-After` the provider sent is waited out when it is longer.
 */
export async function withMediaRetry<T>(
  call: () => Promise<T>,
  options: MediaRetryOptions = {},
  signal?: AbortSignal
): Promise<T> {
  const { attempts, delayMs, maxDelayMs } = { ...DEFAULTS, ...definedOnly(options) };
  let wait = delayMs;
  for (let attempt = 1; ; attempt++) {
    if (signal?.aborted) throw abortError(signal);
    try {
      return await call();
    } catch (error) {
      if (attempt >= attempts || !isTransientMediaError(error)) throw error;
      const retryAfterMs =
        error instanceof RateLimitError && error.retryAfter ? error.retryAfter * 1000 : 0;
      const jitter = Math.random() * 0.25 * wait;
      await sleep(Math.min(Math.max(wait + jitter, retryAfterMs), maxDelayMs), signal);
      wait = Math.min(wait * 2, maxDelayMs);
    }
  }
}

/** Waits `ms`, or rejects at once when the signal aborts. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError(signal));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal!));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** The reason a signal aborted, or a standard AbortError. */
export function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("This operation was aborted", "AbortError");
}
