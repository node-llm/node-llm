import { ChatChunk, ChatRequest, Provider } from "../providers/Provider.js";
import { logger } from "../utils/logger.js";
import { ConfigurationError } from "../errors/index.js";
import { resolveModelAlias } from "../model_aliases.js";
import {
  LLMError,
  NetworkError,
  RateLimitError,
  ServerError,
  UnsupportedParameterError
} from "../errors/index.js";

/** A model to try when the chat's model fails. A string is a model id on the same provider. */
export type FallbackTarget = string | { model: string; provider?: string };

/** Details of one fallback attempt, passed to `chat.onFallback` handlers. */
export interface FallbackEvent {
  /** The error that triggered this attempt. */
  error: unknown;
  from: { model: string; provider: string };
  to: { model: string; provider: string };
  /** Attempt number, starting at 1. */
  attempt: number;
}

/**
 * Whether an error may move on to a fallback: rate limits (including an
 * exhausted quota, which another provider may not share), server errors and
 * network failures. Bad requests, auth errors and cancellations never do.
 */
export function isFallbackError(error: unknown): boolean {
  if (
    error instanceof RateLimitError ||
    error instanceof ServerError ||
    error instanceof NetworkError
  )
    return true;
  if (error instanceof LLMError) return false;
  if (error instanceof Error && error.name === "AbortError") return false;
  // fetch() rejects with a TypeError when the connection fails.
  return (
    error instanceof TypeError &&
    /fetch failed|network|ECONN|ETIMEDOUT/i.test(
      `${error.message} ${String((error as { cause?: unknown }).cause ?? "")}`
    )
  );
}

export interface ResolvedFallback {
  provider: Provider;
  model: string;
}

/** Resolves a fallback target to a provider instance and model id. */
export type FallbackResolver = (target: FallbackTarget, current: Provider) => ResolvedFallback;

/** Resolves a fallback target against the chat's current provider. */
export function resolveFallbackTarget(
  target: FallbackTarget,
  current: Provider,
  resolveProvider?: (name: string) => Provider
): ResolvedFallback {
  const { model, provider: name } = typeof target === "string" ? { model: target } : target;
  const sameProvider = !name || name.toLowerCase() === current.id.toLowerCase();
  if (!sameProvider && !resolveProvider) {
    throw new ConfigurationError(`Cannot resolve fallback provider '${name}'`);
  }
  const provider = sameProvider ? current : resolveProvider!(name!);
  return { provider, model: resolveModelAlias(model, provider.id) };
}

/**
 * Streams from the chat's provider, moving on to each fallback when a stream
 * fails with a fallback error before it yields anything. Once a chunk has been
 * yielded, an error is thrown as is: the caller has already seen part of an answer.
 */
export async function* streamWithFallbacks(
  provider: Provider,
  request: ChatRequest,
  fallbacks: FallbackTarget[] | undefined,
  resolveProvider: ((name: string) => Provider) | undefined,
  onFallback?: (event: FallbackEvent) => void | Promise<void>,
  /** Retry each model without a parameter it rejects; see `chat.withDropUnsupported`. */
  dropUnsupported?: boolean
): AsyncGenerator<ChatChunk> {
  const attempts: Array<() => ResolvedFallback> = [
    () => ({ provider, model: request.model }),
    ...(fallbacks ?? []).map((t) => () => resolveFallbackTarget(t, provider, resolveProvider))
  ];
  let lastError: unknown;
  let from = { model: request.model, provider: provider.id };
  let attempt = 0;

  for (const [index, candidate] of attempts.entries()) {
    let target: ResolvedFallback;
    try {
      target = candidate();
    } catch {
      continue;
    }
    if (!target.provider.stream) continue;
    if (index > 0) {
      attempt++;
      const to = { model: target.model, provider: target.provider.id };
      await onFallback?.({ error: lastError, from, to, attempt });
      from = to;
    }

    let yielded = false;
    let attemptRequest =
      index > 0
        ? requestForFallback(target.provider, request, target.model)
        : { ...request, model: target.model };
    for (let dropped = 0; ; dropped++) {
      try {
        for await (const chunk of target.provider.stream(attemptRequest)) {
          yielded = true;
          yield chunk;
        }
        return;
      } catch (error) {
        const without =
          dropUnsupported && !yielded && dropped < MAX_DROPPED_PARAMETERS
            ? withoutUnsupportedParameter(attemptRequest, error)
            : undefined;
        if (without) {
          attemptRequest = without;
          continue;
        }
        if (yielded || !isFallbackError(error)) throw error;
        lastError = error;
        break;
      }
    }
  }
  throw lastError;
}

/**
 * The request as sent to a fallback model. It was built for the chat's own
 * model, so settings the fallback model doesn't take (temperature, thinking,
 * prompt caching, web search, a forced tool choice, a predicted output) are left out
 * rather than failing the fallback with a bad request.
 */
export function requestForFallback(
  provider: Provider,
  request: ChatRequest,
  model: string
): ChatRequest {
  const capabilities = provider.capabilities;
  const adapted: ChatRequest = { ...request, model };
  const dropped: string[] = [];
  const drop = (key: keyof ChatRequest, unsupported: boolean | undefined) => {
    if (adapted[key] === undefined || !unsupported) return;
    delete adapted[key];
    dropped.push(String(key));
  };

  drop("temperature", capabilities?.supportsTemperature?.(model) === false);
  drop("thinking", capabilities ? !capabilities.supportsReasoning(model) : false);
  drop("promptCache", !capabilities?.supportsPromptCaching?.(model));
  drop("tool_choice", capabilities?.supportsToolChoice?.(model) === false);
  drop("webSearch", !capabilities?.supportsWebSearch?.(model));
  drop("prediction", !capabilities?.supportsPrediction?.(model));

  if (dropped.length) {
    logger.debug(
      `Fallback ${provider.id}/${model} does not take ${dropped.join(", ")}; sending the request without them.`
    );
  }
  return adapted;
}

/** The request keys that carry each body parameter a provider may reject. */
const PARAMETER_KEYS: Record<string, string[]> = {
  max_tokens: ["max_tokens", "max_completion_tokens"],
  max_completion_tokens: ["max_tokens", "max_completion_tokens"],
  reasoning_effort: ["thinking", "reasoning_effort"],
  reasoning: ["thinking", "reasoning"]
};

/**
 * The request without the parameter an `UnsupportedParameterError` names, or undefined when the
 * error names none or the request does not set it, so the caller throws the error as is.
 */
export function withoutUnsupportedParameter(
  request: ChatRequest,
  error: unknown
): ChatRequest | undefined {
  if (!(error instanceof UnsupportedParameterError)) return undefined;
  const parameter = error.parameter.split(".")[0]!;
  const keys = (PARAMETER_KEYS[parameter] ?? [parameter]).filter(
    (key) => request[key] !== undefined && key !== "model" && key !== "messages"
  );
  if (keys.length === 0) return undefined;
  const adapted: ChatRequest = { ...request };
  for (const key of keys) delete adapted[key];
  logger.debug(`${request.model} does not take ${parameter}; sending the request without it.`);
  return adapted;
}

/** The most parameters a request drops before its error is thrown as is. */
export const MAX_DROPPED_PARAMETERS = 5;
