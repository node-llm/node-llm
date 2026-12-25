import { LLMError } from "../errors/index.js";
import { sleep } from "./MediaRetry.js";

export const DEFAULT_VIDEO_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_VIDEO_POLL_MS = 10_000;

/** A media job the provider reports as failed, filtered or cancelled. */
export class MediaJobError extends LLMError {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly model: string,
    public readonly jobId?: string,
    /** The provider's error code or job status, such as 3 or "failed" */
    public readonly providerCode?: string | number,
    public readonly body?: unknown
  ) {
    super(message, "MEDIA_JOB_FAILED");
  }
}

/** A media job that did not finish in time. It may still finish, and be charged, on the provider. */
export class MediaTimeoutError extends LLMError {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly model: string,
    public readonly jobId?: string
  ) {
    super(message, "MEDIA_TIMEOUT");
  }
}

export interface PollOptions {
  /** Wait between status checks, in ms */
  intervalMs: number;
  /** When to give up, as a Date.now() time */
  deadline?: number;
  signal?: AbortSignal;
}

/**
 * Checks a job until `check` returns a result. Waits `intervalMs` between checks and throws
 * `onTimeout()` once the deadline passes.
 */
export async function pollUntilDone<T>(
  check: () => Promise<T | undefined>,
  options: PollOptions,
  onTimeout: () => Error
): Promise<T> {
  for (;;) {
    const result = await check();
    if (result !== undefined) return result;
    const left = options.deadline === undefined ? Infinity : options.deadline - Date.now();
    if (left <= 0) throw onTimeout();
    await sleep(Math.min(options.intervalMs, left), options.signal);
  }
}

/** The time left before a deadline, for one HTTP call: at least 1 ms, at most `cap`. */
export function timeLeft(deadline: number | undefined, cap = 120_000): number {
  return deadline === undefined ? cap : Math.max(1, Math.min(cap, deadline - Date.now()));
}

/**
 * Keeps one job's calls inside a deadline: `inTime` turns a call that fails after it into a
 * MediaTimeoutError that names the job.
 */
export function jobDeadline(options: {
  label: string;
  provider: string;
  model: string;
  timeoutMs: number;
  signal?: AbortSignal;
}) {
  const { label, provider, model, timeoutMs, signal } = options;
  const deadline = Date.now() + timeoutMs;
  const timedOut = (id?: string) =>
    new MediaTimeoutError(
      `${label} job ${id ?? ""} for ${model} did not finish within ${timeoutMs}ms. It may still finish and be charged; raise requestTimeout.`,
      provider,
      model,
      id
    );
  const inTime = async <T>(call: () => Promise<T>, id?: string): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      if (Date.now() >= deadline && !signal?.aborted) throw timedOut(id);
      throw error;
    }
  };
  return { deadline, timedOut, inTime };
}
