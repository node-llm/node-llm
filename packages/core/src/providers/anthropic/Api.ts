import { ChatRequest } from "../Provider.js";
import { handleAnthropicError } from "./Errors.js";
import { AnthropicMessageRequest } from "./types.js";
import { hasPdf } from "./Utils.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";

/**
 * Where Messages requests go and how they are signed: Anthropic's own API, or a service hosting
 * Claude under another address, such as Vertex AI.
 */
export interface AnthropicApi {
  /** The provider its errors name; "anthropic" when left out */
  readonly provider?: string;
  /** Sends a request and returns its successful response; an error response throws. */
  send(body: AnthropicMessageRequest, request: ChatRequest): Promise<Response>;
  /** Asks how many input tokens a request has; an error response throws. */
  countTokens(body: CountTokensBody, request: ChatRequest): Promise<Response>;
}

/** The fields that shape a request's input, which is all `count_tokens` takes */
export type CountTokensBody = Pick<
  AnthropicMessageRequest,
  "model" | "messages" | "system" | "tools" | "tool_choice" | "thinking"
>;

export class DirectAnthropicApi implements AnthropicApi {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async send(body: AnthropicMessageRequest, request: ChatRequest): Promise<Response> {
    return this.post("/messages", body, request, !!body.stream);
  }

  async countTokens(body: CountTokensBody, request: ChatRequest): Promise<Response> {
    return this.post("/messages/count_tokens", body, request);
  }

  private async post(
    path: string,
    body: CountTokensBody,
    request: ChatRequest,
    stream = false
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      ...request.headers
    };
    if (hasPdf(body)) headers["anthropic-beta"] = "pdfs-2024-09-25";

    const url = `${this.baseUrl}${path}`;
    logger.logRequest("Anthropic", "POST", url, body);
    const response = await fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(body), signal: request.signal },
      request.requestTimeout,
      { coverBody: !stream }
    );
    if (!response.ok) await handleAnthropicError(response, request.model);
    return response;
  }
}
