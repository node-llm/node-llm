import {
  BadRequestError,
  UnsupportedParameterError,
  ContextWindowExceededError,
  InsufficientQuotaError,
  InvalidModelError,
  NotFoundError,
  AuthenticationError,
  RateLimitError,
  ServerError,
  ServiceUnavailableError,
  APIError
} from "../../errors/index.js";
import { isBillingProblem } from "../../errors/billing.js";

export async function handleOpenAIError(response: Response, model?: string): Promise<never> {
  const status = response.status;
  let body: any;
  let message = `OpenAI error (${status})`;
  let code: string | undefined;
  let param: string | undefined;

  try {
    body = await response.json();
    if (body && typeof body === "object") {
      if ("error" in body) {
        const err = body.error;
        if (typeof err === "string") {
          message = err;
        } else if (err && typeof err === "object") {
          if (err.message) message = err.message;
          if (err.code) code = err.code;
          if (typeof err.param === "string") param = err.param;
        }
      } else if ("message" in body) {
        message = (body as any).message;
      }
    }
  } catch {
    // If not JSON, use the status text
    body = await response.text().catch(() => "Unknown error");
    message = `OpenAI error (${status}): ${body}`;
  }

  const provider = "openai";

  if (isBillingProblem(status, message, code)) {
    throw new InsufficientQuotaError(message, body, provider, model);
  }

  if (status === 400) {
    if (
      code === "context_length_exceeded" ||
      message.includes("context length") ||
      message.includes("too many tokens")
    ) {
      throw new ContextWindowExceededError(message, body, provider, model);
    }
    const unsupported = unsupportedParameter(code, param, message);
    if (unsupported) {
      throw new UnsupportedParameterError(message, unsupported, body, provider, model);
    }
    throw new BadRequestError(message, body, provider, model);
  }

  if (status === 401 || status === 403) {
    throw new AuthenticationError(message, status, body, provider);
  }

  if (status === 404) {
    if (code === "model_not_found") {
      throw new InvalidModelError(message, body, provider, model);
    }
    throw new NotFoundError(message, status, body, provider, model);
  }

  if (status === 429) {
    const retryAfterHeader = response.headers?.get("retry-after");
    const retryAfterMsHeader = response.headers?.get("retry-after-ms");
    let retryAfterSeconds: number | undefined;
    if (retryAfterMsHeader) {
      const ms = Number(retryAfterMsHeader);
      if (Number.isFinite(ms) && ms > 0) retryAfterSeconds = ms / 1000;
    } else if (retryAfterHeader) {
      const sec = Number(retryAfterHeader);
      if (Number.isFinite(sec) && sec > 0) retryAfterSeconds = sec;
    }
    if (!retryAfterSeconds && typeof message === "string") {
      retryAfterSeconds = retryDelayFromMessage(message);
    }
    throw new RateLimitError(message, body, provider, model, retryAfterSeconds);
  }

  if (status === 502 || status === 503) {
    throw new ServiceUnavailableError(message, status, body, provider, model);
  }

  if (status >= 500) {
    throw new ServerError(message, status, body, provider, model);
  }

  throw new APIError(message, status, body, provider, model);
}

/**
 * The parameter a 400 says the model does not take: OpenAI answers
 * `code: "unsupported_parameter"` or `"unsupported_value"` with `param` naming it, and writes
 * "Unsupported parameter: 'temperature' is not supported with this model."
 */
function unsupportedParameter(
  code: string | undefined,
  param: string | undefined,
  message: string
): string | undefined {
  if ((code === "unsupported_parameter" || code === "unsupported_value") && param) return param;
  return message.match(/Unsupported (?:parameter|value): '([A-Za-z0-9_.]+)'/)?.[1];
}

const DELAY_UNIT_SECONDS: Record<string, number> = { ms: 0.001, s: 1, m: 60, h: 3600 };

/**
 * Seconds to wait from a rate-limit message. OpenAI writes the delay as "try again in 1.898s",
 * "try again in 20ms" or "try again in 7m12s"; other servers write "retry after 3 seconds".
 */
function retryDelayFromMessage(message: string): number | undefined {
  const phrase = message.match(
    /(?:retry after|try again in)\s+((?:\d+(?:\.\d+)?\s*(?:ms|seconds?|secs?|s|m|h)(?![a-z])\s*)+)/i
  );
  if (!phrase?.[1]) return undefined;
  let seconds = 0;
  for (const part of phrase[1].matchAll(/(\d+(?:\.\d+)?)\s*(ms|seconds?|secs?|s|m|h)/gi)) {
    const unit = part[2]!.toLowerCase();
    seconds += Number(part[1]) * (DELAY_UNIT_SECONDS[unit] ?? 1);
  }
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}
