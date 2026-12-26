import { ChatRequest } from "../Provider.js";
import { handleGeminiError } from "./Errors.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";

export type GeminiMethod = "generateContent" | "streamGenerateContent" | "countTokens";

/**
 * Where Gemini requests go and how they are signed: the Gemini API with a key, or Vertex AI.
 */
export interface GeminiApi {
  /** The provider its errors name; "gemini" when left out */
  readonly provider?: string;
  /** Whether searches can leave out sites, which only Vertex AI does */
  readonly searchExcludesDomains?: boolean;
  /** The body `countTokens` takes for a request */
  countBody(model: string, payload: Record<string, unknown>): Record<string, unknown>;
  /** Sends a request and returns its successful response; an error response throws. */
  send(method: GeminiMethod, payload: unknown, request: ChatRequest): Promise<Response>;
}

export class DirectGeminiApi implements GeminiApi {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  countBody(model: string, payload: Record<string, unknown>): Record<string, unknown> {
    return { generateContentRequest: { model: `models/${model}`, ...payload } };
  }

  async send(method: GeminiMethod, payload: unknown, request: ChatRequest): Promise<Response> {
    const stream = method === "streamGenerateContent";
    const url = `${this.baseUrl}/models/${request.model}:${method}${stream ? "?alt=sse" : ""}`;
    logger.logRequest("Gemini", "POST", url, payload);
    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: { "x-goog-api-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: request.signal
      },
      request.requestTimeout,
      { coverBody: !stream }
    );
    if (!response.ok) await handleGeminiError(response, request.model);
    return response;
  }
}
