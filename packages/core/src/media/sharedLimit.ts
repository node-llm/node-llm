import { ConcurrencyLimit } from "./ConcurrencyLimit.js";

const limits = new Map<string, { max: number; limit: ConcurrencyLimit }>();

/**
 * The concurrency limit for a provider account, shared by every provider instance in the process
 * that uses the same account and maximum, so `mediaConcurrency: 1` holds across createLLM() calls.
 * No maximum means no limit.
 */
export function sharedLimit(
  account: string,
  max: number | undefined
): ConcurrencyLimit | undefined {
  if (max === undefined || max === Infinity) return undefined;
  const existing = limits.get(account);
  if (existing && existing.max === max) return existing.limit;
  const limit = new ConcurrencyLimit(max);
  limits.set(account, { max, limit });
  return limit;
}

/** The limit key for a provider's media calls, so its images and videos share one limit. */
export function mediaAccount(providerId: string): string {
  return `${providerId.toLowerCase()}:media`;
}
