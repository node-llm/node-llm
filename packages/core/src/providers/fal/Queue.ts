import { APIError, ConfigurationError, LLMError } from "../../errors/index.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { handleFalError } from "./Errors.js";

/** A fal request that timed out on the client. The request is cancelled on fal when it can be. */
export class FalTimeoutError extends LLMError {
  constructor(
    message: string,
    public readonly requestId: string,
    public readonly model: string
  ) {
    super(message, "FAL_TIMEOUT");
  }
}

export interface FalQueueOptions {
  /** First wait between status checks, in ms. */
  pollIntervalMs?: number;
  /** Longest wait between status checks, in ms; the wait doubles up to it. */
  maxPollIntervalMs?: number;
}

export interface FalRunOptions {
  /** Time for the whole request: submit, wait in the queue, run, fetch the result. */
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface FalQueueResult<T> {
  /** fal's request id, for matching a request to fal's usage and billing records. */
  requestId: string;
  data: T;
  /** Seconds the model ran, when fal reports it. */
  inferenceTime?: number;
}

interface FalSubmitResponse {
  request_id: string;
  status_url?: string;
  response_url?: string;
  cancel_url?: string;
}

interface FalStatusResponse {
  status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED" | string;
  queue_position?: number;
  response_url?: string;
  error?: string;
  error_type?: string;
  metrics?: { inference_time?: number };
}

const MODEL_ID = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/;

/**
 * fal's queue API: submit a request, check its status until it completes, then fetch the result.
 * See https://fal.ai/docs/model-apis/model-endpoints/queue
 */
export class FalQueue {
  private readonly pollIntervalMs: number;
  private readonly maxPollIntervalMs: number;

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    options: FalQueueOptions = {}
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.pollIntervalMs = options.pollIntervalMs ?? 500;
    this.maxPollIntervalMs = options.maxPollIntervalMs ?? 2000;
  }

  async run<T>(
    model: string,
    input: unknown,
    options: FalRunOptions = {}
  ): Promise<FalQueueResult<T>> {
    if (!MODEL_ID.test(model) || model.split("/").includes("..")) {
      throw new ConfigurationError(
        `fal model ids look like "fal-ai/flux-pro/v1.1", got ${JSON.stringify(model)}`
      );
    }

    const deadline =
      options.timeoutMs && options.timeoutMs > 0 ? Date.now() + options.timeoutMs : undefined;
    const remaining = () =>
      deadline === undefined ? undefined : Math.max(1, deadline - Date.now());
    const headers = {
      ...options.headers,
      Authorization: `Key ${this.apiKey}`
    };

    const submitUrl = `${this.baseUrl}/${model}`;
    logger.logRequest("fal", "POST", submitUrl, input);
    const submitResponse = await fetchWithTimeout(
      submitUrl,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(input ?? {})
      },
      remaining()
    );
    if (!submitResponse.ok) {
      await handleFalError(submitResponse, model);
    }
    const submitted = (await submitResponse.json()) as FalSubmitResponse;
    logger.logResponse("fal", submitResponse.status, submitResponse.statusText, submitted);

    const requestId = submitted.request_id;
    if (!requestId) {
      throw new APIError(
        "fal did not return a request_id",
        submitResponse.status,
        submitted,
        "fal",
        model
      );
    }

    const appUrl = `${this.baseUrl}/${model.split("/").slice(0, 2).join("/")}/requests/${encodeURIComponent(requestId)}`;
    const statusUrl = this.trusted(submitted.status_url) ?? `${appUrl}/status`;
    let responseUrl = this.trusted(submitted.response_url) ?? appUrl;
    const cancelUrl = this.trusted(submitted.cancel_url) ?? `${appUrl}/cancel`;

    const timedOut = async (): Promise<never> => {
      await this.cancel(cancelUrl, headers);
      throw new FalTimeoutError(
        `fal request ${requestId} for ${model} did not finish within ${options.timeoutMs}ms; it was cancelled. Raise requestTimeout for slow models.`,
        requestId,
        model
      );
    };

    let wait = this.pollIntervalMs;
    let status: FalStatusResponse;
    for (;;) {
      if (deadline !== undefined && Date.now() >= deadline) await timedOut();

      let statusResponse: Response;
      try {
        statusResponse = await fetchWithTimeout(statusUrl, { method: "GET", headers }, remaining());
      } catch (error) {
        if (deadline !== undefined && Date.now() >= deadline) await timedOut();
        throw error;
      }
      if (!statusResponse.ok) {
        await handleFalError(statusResponse, model);
      }
      status = (await statusResponse.json()) as FalStatusResponse;
      logger.debug(`fal request ${requestId}: ${status.status}`, {
        queue_position: status.queue_position
      });

      if (status.status === "COMPLETED") break;

      const pause =
        deadline === undefined ? wait : Math.min(wait, Math.max(0, deadline - Date.now()));
      await new Promise((resolve) => setTimeout(resolve, pause));
      wait = Math.min(wait * 2, this.maxPollIntervalMs);
    }

    responseUrl = this.trusted(status.response_url) ?? responseUrl;
    const resultResponse = await fetchWithTimeout(
      responseUrl,
      { method: "GET", headers },
      remaining()
    );
    if (!resultResponse.ok) {
      await handleFalError(resultResponse, model);
    }
    const data = (await resultResponse.json()) as T;
    logger.logResponse("fal", resultResponse.status, resultResponse.statusText, data);

    if (status.error) {
      // fal marks a failed request as COMPLETED with an error; its result normally fails above.
      throw new APIError(
        `fal request ${requestId} failed: ${status.error}`,
        500,
        { ...status, result: data },
        "fal",
        model
      );
    }

    return { requestId, data, inferenceTime: status.metrics?.inference_time };
  }

  /** A URL fal returned, only when it points at the queue the key was sent to. */
  private trusted(url: string | undefined): string | undefined {
    if (!url) return undefined;
    try {
      return new URL(url).origin === new URL(this.baseUrl).origin ? url : undefined;
    } catch {
      return undefined;
    }
  }

  private async cancel(url: string, headers: Record<string, string>): Promise<void> {
    try {
      await fetchWithTimeout(url, { method: "PUT", headers }, 5000);
    } catch (error) {
      logger.debug("fal: could not cancel request", { error: String(error) });
    }
  }
}
