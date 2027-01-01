import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { MediaRetryOptions, withMediaRetry } from "../../media/MediaRetry.js";
import { handleGeminiError } from "../gemini/Errors.js";
import { GoogleMediaClient, MediaSendOptions } from "../gemini/MediaClient.js";
import { VertexAuth } from "./Auth.js";

/**
 * The global endpoint, a multi-region one ("us" or "eu"), or a regional one such as
 * us-central1-aiplatform.googleapis.com.
 */
export function vertexBaseUrl(location: string): string {
  if (location === "us" || location === "eu") {
    return `https://aiplatform.${location}.rep.googleapis.com`;
  }
  return location === "global"
    ? "https://aiplatform.googleapis.com"
    : `https://${location}-aiplatform.googleapis.com`;
}

const LOCATION = /^[a-z]+(?:-[a-z0-9]+)*$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._@-]*$/;

/** Sends signed-in JSON requests to Vertex AI, retrying rate limits and server errors. */
export class VertexClient implements GoogleMediaClient {
  readonly provider = "vertex";

  constructor(
    private readonly auth: VertexAuth,
    readonly projectId: string,
    private readonly retry: MediaRetryOptions = {},
    private readonly baseUrlFor: (location: string) => string = vertexBaseUrl
  ) {}

  /** The URL of a model's method, such as `veo-3.1-lite-generate-001:predictLongRunning`. */
  modelUrl(
    location: string,
    model: string,
    method: string,
    options: string | { version?: string; publisher?: string } = {}
  ): string {
    const { version = "v1", publisher = "google" } =
      typeof options === "string" ? { version: options } : options;
    if (!LOCATION.test(location)) throw new Error(`Invalid Vertex AI location: ${location}`);
    if (!MODEL.test(model)) throw new Error(`Invalid Vertex AI model id: ${model}`);
    return `${this.baseUrlFor(location)}/${version}/projects/${encodeURIComponent(this.projectId)}/locations/${location}/publishers/${publisher}/models/${model}:${method}`;
  }

  /** A project-level URL, such as `.../locations/global/interactions`. */
  projectUrl(location: string, path: string, version = "v1"): string {
    if (!LOCATION.test(location)) throw new Error(`Invalid Vertex AI location: ${location}`);
    return `${this.baseUrlFor(location)}/${version}/projects/${encodeURIComponent(this.projectId)}/locations/${location}/${path}`;
  }

  /** A token to sign one request with, for handlers that send their own. */
  accessToken(): Promise<string> {
    return this.auth.accessToken();
  }

  /** Forgets the token in use, so that the next request signs in again. */
  forgetToken(): void {
    this.auth.reset();
  }

  /**
   * Sends a chat request and returns its successful response, to read whole or as a stream. Unlike
   * `send`, it doesn't retry rate limits: the chat's own retries and fallbacks do that.
   */
  async open(
    url: string,
    body: unknown,
    options: MediaSendOptions & {
      stream?: boolean;
      onError?: (response: Response) => Promise<never>;
    }
  ): Promise<Response> {
    let response = await this.fetch("POST", url, body, options);
    if (response.status === 401 && this.auth.renewable) {
      this.auth.reset();
      response = await this.fetch("POST", url, body, options);
    }
    if (!response.ok) {
      if (options.onError) await options.onError(response);
      await handleGeminiError(response, options.model, "vertex");
    }
    return response;
  }

  async send<T>(
    method: "GET" | "POST",
    url: string,
    body: unknown,
    options: MediaSendOptions = {}
  ): Promise<T> {
    return withMediaRetry(
      async () => {
        let response = await this.fetch(method, url, body, options);
        if (response.status === 401 && this.auth.renewable) {
          // The cached token may have been revoked: sign in again once.
          this.auth.reset();
          response = await this.fetch(method, url, body, options);
        }
        if (!response.ok) await handleGeminiError(response, options.model, "vertex");
        const json = (await response.json()) as T;
        logger.logResponse("Vertex AI", response.status, response.statusText, json);
        return json;
      },
      this.retry,
      options.signal
    );
  }

  private async fetch(
    method: string,
    url: string,
    body: unknown,
    options: {
      timeoutMs?: number;
      signal?: AbortSignal;
      headers?: Record<string, string>;
      stream?: boolean;
    }
  ): Promise<Response> {
    const signature = await this.auth.headers();
    if (method === "POST") logger.logRequest("Vertex AI", method, url, body);
    return fetchWithTimeout(
      url,
      {
        method,
        headers: {
          ...options.headers,
          ...signature,
          "Content-Type": "application/json"
        },
        body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
        signal: options.signal
      },
      options.timeoutMs,
      { coverBody: !options.stream }
    );
  }
}
