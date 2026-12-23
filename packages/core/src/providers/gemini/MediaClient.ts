import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { MediaRetryOptions, withMediaRetry } from "../../media/MediaRetry.js";
import { handleGeminiError } from "./Errors.js";

export interface MediaSendOptions {
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

/** Sends JSON to one of Google's two APIs: the Gemini API, or Vertex AI. */
export interface GoogleMediaClient {
  /** The provider named in errors and usage */
  readonly provider: "gemini" | "vertex";
  send<T>(
    method: "GET" | "POST",
    url: string,
    body: unknown,
    options?: MediaSendOptions
  ): Promise<T>;
}

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;

/** The Gemini API, signed in with an API key. Retries rate limits and server errors. */
export class GeminiMediaClient implements GoogleMediaClient {
  readonly provider = "gemini";

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly retry: MediaRetryOptions = {}
  ) {}

  modelUrl(model: string, method: string): string {
    const id = model.replace(/^models\//, "");
    if (!MODEL.test(id)) throw new Error(`Invalid Gemini model id: ${model}`);
    return `${this.baseUrl}/models/${id}:${method}`;
  }

  url(path: string): string {
    return `${this.baseUrl}/${path}`;
  }

  async send<T>(
    method: "GET" | "POST",
    url: string,
    body: unknown,
    options: MediaSendOptions = {}
  ): Promise<T> {
    return withMediaRetry(
      async () => {
        if (method === "POST") logger.logRequest("Gemini", method, url, body);
        const response = await fetchWithTimeout(
          url,
          {
            method,
            headers: {
              ...options.headers,
              "x-goog-api-key": this.apiKey,
              "Content-Type": "application/json"
            },
            body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
            signal: options.signal
          },
          options.timeoutMs
        );
        if (!response.ok) await handleGeminiError(response, options.model);
        const json = (await response.json()) as T;
        logger.logResponse("Gemini", response.status, response.statusText, json);
        return json;
      },
      this.retry,
      options.signal
    );
  }
}
