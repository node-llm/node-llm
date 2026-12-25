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
  /** Sends a request and returns its successful response; an error response throws. */
  send(body: AnthropicMessageRequest, request: ChatRequest): Promise<Response>;
}

export class DirectAnthropicApi implements AnthropicApi {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async send(body: AnthropicMessageRequest, request: ChatRequest): Promise<Response> {
    const headers: Record<string, string> = {
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      ...request.headers
    };
    if (hasPdf(body)) headers["anthropic-beta"] = "pdfs-2024-09-25";

    const url = `${this.baseUrl}/messages`;
    logger.logRequest("Anthropic", "POST", url, body);
    const response = await fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(body), signal: request.signal },
      request.requestTimeout,
      { coverBody: !body.stream }
    );
    if (!response.ok) await handleAnthropicError(response, request.model);
    return response;
  }
}
