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
import { falErrorMessage } from "../fal/Errors.js";

const PROVIDER = "elevenlabs";

/**
 * ElevenLabs puts the reason in `detail`: a list of validation errors (422), or an object with a
 * status such as "quota_exceeded" and a message.
 */
export async function handleElevenLabsError(response: Response, model?: string): Promise<never> {
  const status = response.status;
  const text = await response.text().catch(() => "");
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // Not JSON: keep the text
  }
  const detail = (body as { detail?: { status?: string; code?: string; message?: string } })
    ?.detail;
  const message = detail?.message ?? falErrorMessage(body, `ElevenLabs error (${status})`);
  const outOfCredit = [detail?.status, detail?.code].includes("quota_exceeded");

  // Running out of characters can arrive as a 401, which would read as a bad key.
  if (outOfCredit || isBillingProblem(status, message)) {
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
    case 503:
      throw new ServiceUnavailableError(message, status, body, PROVIDER);
  }
  if (status >= 500) throw new ServerError(message, status, body, PROVIDER, model);
  throw new APIError(message, status, body, PROVIDER, model);
}
