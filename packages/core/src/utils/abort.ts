/**
 * The signal a provider passes to fetch for a streaming request.
 *
 * It aborts when the caller's signal aborts (`request.signal`, e.g. a client
 * disconnect) and when the provider's own controller aborts (the consumer
 * stopped reading early, or `stream.abort()` was called).
 */
export function streamSignal(external: unknown, own: AbortSignal): AbortSignal {
  return external instanceof AbortSignal ? AbortSignal.any([external, own]) : own;
}
