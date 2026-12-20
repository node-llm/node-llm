/**
 * NodeLLM Error Hierarchy
 *
 * **Stability Contract**: These error types and their semantics are part of the
 * public API and will not change without a major version bump.
 *
 * - Error names are stable
 * - Error codes are stable
 * - Error semantics (when they're thrown) are stable
 * - New errors may be added (non-breaking)
 * - Existing error meanings will not change
 *
 * @see ARCHITECTURE.md for error contract details
 */

import type { Usage } from "../providers/Provider.js";
import type { ToolCall } from "../chat/Tool.js";
import { redactForLog, redactSecrets } from "../utils/redact.js";

/**
 * Base class for all NodeLLM errors
 */
export class LLMError extends Error {
  constructor(
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Errors occurring during API calls to providers
 */
export class APIError extends LLMError {
  /**
   * The provider's response body. Values that look like keys or tokens are masked, as in the
   * message, so logging or showing the error doesn't leak them.
   */
  public readonly body: unknown;

  constructor(
    message: string,
    public readonly status: number,
    body: unknown,
    public readonly provider?: string,
    public readonly model?: string
  ) {
    super(redactSecrets(message), "API_ERROR");
    this.body = redactForLog(body);
  }
}

/**
 * 400 - Invalid request parameters
 */
export class BadRequestError extends APIError {
  constructor(message: string, body: unknown, provider?: string, model?: string) {
    super(message, 400, body, provider, model);
    this.name = "BadRequestError";
  }
}

/**
 * 400 - Specifically for context window/token limit issues
 */
export class ContextWindowExceededError extends BadRequestError {
  constructor(message: string, body: unknown, provider?: string, model?: string) {
    super(message, body, provider, model);
    this.name = "ContextWindowExceededError";
  }
}

/**
 * 400 - The model does not take a request parameter, such as `temperature` on a reasoning model.
 * `parameter` names it as the provider does. A `BadRequestError`, so existing handlers still match.
 * With `chat.withDropUnsupported()`, the chat retries without the parameter instead of failing.
 */
export class UnsupportedParameterError extends BadRequestError {
  constructor(
    message: string,
    public readonly parameter: string,
    body: unknown,
    provider?: string,
    model?: string
  ) {
    super(message, body, provider, model);
    // Keeps the name existing code may already match on; check with `instanceof` instead.
  }
}

/**
 * 401 - Invalid or missing API key
 */
export class UnauthorizedError extends APIError {
  constructor(message: string, body: unknown, provider?: string) {
    super(message, 401, body, provider);
    this.name = "UnauthorizedError";
  }
}

/**
 * 402 - Payment required (billing issues)
 */
export class PaymentRequiredError extends APIError {
  constructor(message: string, body: unknown, provider?: string) {
    super(message, 402, body, provider);
    this.name = "PaymentRequiredError";
  }
}

/**
 * 403 - Permission denied
 */
export class ForbiddenError extends APIError {
  constructor(message: string, body: unknown, provider?: string) {
    super(message, 403, body, provider);
    this.name = "ForbiddenError";
  }
}

/**
 * 401/403 - API key or permission issues
 * @deprecated Use UnauthorizedError (401) or ForbiddenError (403) for granular handling
 */
export class AuthenticationError extends APIError {
  constructor(message: string, status: number, body: unknown, provider?: string) {
    super(message, status, body, provider);
    this.name = "AuthenticationError";
  }
}

/**
 * 429 - Rate limit exceeded
 */
export class RateLimitError extends APIError {
  /** Seconds to wait before retrying, parsed from a `Retry-After` response header when present. */
  public retryAfter?: number;

  constructor(
    message: string,
    body: unknown,
    provider?: string,
    model?: string,
    retryAfter?: number
  ) {
    super(message, 429, body, provider, model);
    this.name = "RateLimitError";
    this.retryAfter = retryAfter;
  }
}

/**
 * 429 - Out of credits or monthly quota exceeded
 */
export class InsufficientQuotaError extends RateLimitError {
  constructor(message: string, body: unknown, provider?: string, model?: string) {
    super(message, body, provider, model);
    this.name = "InsufficientQuotaError";
  }
}

/**
 * 500+ - Provider server error
 */
export class ServerError extends APIError {
  constructor(message: string, status: number, body: unknown, provider?: string, model?: string) {
    super(message, status, body, provider, model);
    this.name = "ServerError";
  }
}

/**
 * 502/503/529 - Service overloaded/unavailable
 */
export class ServiceUnavailableError extends ServerError {
  constructor(message: string, status: number, body: unknown, provider?: string, model?: string) {
    super(message, status, body, provider, model);
    this.name = "ServiceUnavailableError";
  }
}

/**
 * The provider could not be reached: the connection failed, was refused or was reset before a
 * response came back. Retried like a server error. `cause` is the error fetch threw.
 */
export class NetworkError extends LLMError {
  constructor(
    message: string,
    /** The host that could not be reached */
    public readonly host?: string,
    options?: { cause?: unknown }
  ) {
    super(message, "NETWORK_ERROR");
    if (options && "cause" in options) (this as { cause?: unknown }).cause = options.cause;
  }
}

/**
 * A request to a custom base URL was refused: its host is, or resolves to, a cloud metadata
 * address (or a private one, when ApiBaseSecurity.blockPrivateNetwork is set), or it redirected
 * to another host. Not retried.
 */
export class ApiBaseRefusedError extends LLMError {
  constructor(
    message: string,
    /** The host that was refused */
    public readonly host?: string
  ) {
    super(message, "API_BASE_REFUSED");
  }
}

/**
 * Misconfiguration (e.g. missing API key)
 */
export class ConfigurationError extends LLMError {
  constructor(message: string) {
    super(message, "CONFIGURATION_ERROR");
  }
}

/**
 * Requested model or provider not found
 */
export class NotFoundError extends APIError {
  constructor(
    message: string,
    status: number = 404,
    body: unknown = null,
    provider?: string,
    model?: string
  ) {
    super(message, status, body, provider, model);
    this.name = "NotFoundError";
  }
}

/**
 * Specifically when the requested model ID is invalid/unknown
 */
export class InvalidModelError extends NotFoundError {
  constructor(message: string, body: unknown, provider?: string, model?: string) {
    super(message, 404, body, provider, model);
    this.name = "InvalidModelError";
  }
}

/**
 * Model does not support requested capability
 */
export class CapabilityError extends LLMError {
  constructor(message: string) {
    super(message, "CAPABILITY_ERROR");
  }
}

/**
 * Thrown when LLM provider is not configured
 */
export class ProviderNotConfiguredError extends LLMError {
  constructor() {
    super("LLM provider not configured", "PROVIDER_NOT_CONFIGURED");
  }
}

/**
 * Thrown when a provider doesn't support a requested feature
 */
export class UnsupportedFeatureError extends LLMError {
  constructor(
    public readonly provider: string,
    public readonly feature: string
  ) {
    super(`${provider} does not support ${feature}`, "UNSUPPORTED_FEATURE");
  }
}

/**
 * Thrown when a model doesn't support a requested capability
 */
export class ModelCapabilityError extends LLMError {
  constructor(
    public readonly model: string,
    public readonly capability: string
  ) {
    super(`Model ${model} does not support ${capability}`, "MODEL_CAPABILITY_ERROR");
  }
}
/**
 * Thrown when a tool execution fails
 */
export class ToolError extends LLMError {
  constructor(
    message: string,
    public readonly toolName?: string,
    public readonly fatal: boolean = false
  ) {
    super(message, "TOOL_ERROR");
    this.name = "ToolError";
  }
}

/**
 * Thrown when the model still wants to call tools after `maxToolCalls` rounds of tool calls.
 * Its pending calls are answered with an error result, so the chat can be asked again.
 */
/**
 * An ask spent its `maxCost` before finishing its tool loop. The tool calls it stopped before
 * running are answered in the history, so the chat can be asked again.
 */
export class CostLimitError extends LLMError {
  constructor(
    /** The limit, in US dollars */
    public readonly limit: number,
    /** Usage of every request in the ask that reached the limit */
    public readonly usage: Usage
  ) {
    super(`[NodeLLM] Cost limit ($${limit}) reached.`, "COST_LIMIT");
  }
}

export class ToolCallLimitError extends LLMError {
  constructor(
    public readonly limit: number,
    /** Usage of every request in the ask that reached the limit */
    public readonly usage: Usage
  ) {
    super(`[NodeLLM] Maximum tool execution calls (${limit}) exceeded.`, "TOOL_CALL_LIMIT");
  }
}

/**
 * The model ended its turn without calling the tool set with `endWith`, even after it was
 * reminded once.
 */
export class EndToolNotCalledError extends LLMError {
  constructor(
    /** The tool the model had to call */
    public readonly tool: string,
    /** Usage of every request in the ask */
    public readonly usage: Usage
  ) {
    super(
      `[NodeLLM] The model ended its turn without calling the ${tool} tool, even when reminded.`,
      "END_TOOL_NOT_CALLED"
    );
  }
}

/** Why a tool loop was stopped as stalled; see StallGuard. */
export type StallReason = "repeated" | "no_progress";

/**
 * A tool loop stopped by its StallGuard: the model repeated the same call with the same result,
 * or made a run of calls with no progress. Every call that was run has its result in the history,
 * so the chat can be asked again.
 */
export class StalledError extends LLMError {
  constructor(
    public readonly reason: StallReason,
    /** The repeated call, or the calls in a row that made no progress */
    public readonly calls: ToolCall[],
    /** How many times the call was repeated, or how many calls made no progress */
    public readonly count: number,
    /** Usage of every request in the ask */
    public readonly usage: Usage
  ) {
    const last = calls[calls.length - 1];
    super(
      reason === "repeated"
        ? `[NodeLLM] Stalled: the model called ${describeCall(last)} ${count} times with the same result.`
        : `[NodeLLM] Stalled: ${count} tool calls in a row made no progress (last: ${describeCall(last)}).`,
      "STALLED"
    );
  }
}

function describeCall(call: ToolCall | undefined): string {
  if (!call) return "a tool";
  const args = call.function.arguments || "";
  return `${call.function.name}(${args.length > 60 ? `${args.slice(0, 57)}...` : args})`;
}

/** Subagents nested deeper than the limit: an agent's tool started an agent, and so on. */
export class AgentDepthError extends LLMError {
  constructor(public readonly limit: number) {
    super(
      `[NodeLLM] Subagents nested more than ${limit} deep; an agent may be handing tasks to itself.`,
      "AGENT_DEPTH"
    );
  }
}
