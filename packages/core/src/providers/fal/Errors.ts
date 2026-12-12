import {
  APIError,
  AuthenticationError,
  BadRequestError,
  InsufficientQuotaError,
  NotFoundError,
  RateLimitError,
  ServerError,
  ServiceUnavailableError
} from "../../errors/index.js";
import { isBillingProblem } from "../../errors/billing.js";

const PROVIDER = "fal";

/** The message in a fal error body: `detail` as a string, or a list of validation errors. */
export function falErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object") return fallback;
  const record = body as Record<string, unknown>;
  const detail = record.detail ?? record.error ?? record.message;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const parts = detail.map((d) => {
      if (d && typeof d === "object") {
        const item = d as { loc?: unknown[]; msg?: string };
        const loc = Array.isArray(item.loc) ? item.loc.join(".") : undefined;
        return loc && item.msg ? `${loc}: ${item.msg}` : (item.msg ?? JSON.stringify(d));
      }
      return String(d);
    });
    if (parts.length > 0) return parts.join("; ");
  }
  if (detail && typeof detail === "object") return JSON.stringify(detail);
  return fallback;
}

export async function handleFalError(response: Response, model?: string): Promise<never> {
  const status = response.status;
  const text = await response.text().catch(() => "");
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON: keep the text
  }
  const fallback = `fal error (${status})${typeof body === "string" && body ? `: ${body}` : ""}`;
  const message = falErrorMessage(body, fallback);

  if (isBillingProblem(status, message)) {
    throw new InsufficientQuotaError(message, body, PROVIDER, model);
  }

  switch (status) {
    case 400:
    case 422:
      throw new BadRequestError(message, body, PROVIDER, model);
    case 401:
    case 403:
      throw new AuthenticationError(message, status, body, PROVIDER);
    case 404:
      throw new NotFoundError(message, status, body, PROVIDER, model);
    case 429:
      throw new RateLimitError(message, body, PROVIDER, model);
  }

  if (status === 503) {
    throw new ServiceUnavailableError(message, status, body, PROVIDER);
  }
  if (status >= 500) {
    throw new ServerError(message, status, body, PROVIDER, model);
  }
  throw new APIError(message, status, body, PROVIDER, model);
}
