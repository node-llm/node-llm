import { APIError } from "../../errors/index.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { VideoRequest, VideoResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { MediaRetryOptions, withMediaRetry } from "../../media/MediaRetry.js";
import { MediaJobError, MediaTimeoutError, pollUntilDone, timeLeft } from "../../media/MediaJob.js";
import { handleOpenAIError } from "../openai/Errors.js";

interface VideoJob {
  id?: string;
  polling_url?: string;
  status?: string;
  generation_id?: string;
  error?: string | { message?: string; code?: string | number };
  usage?: { cost?: number | string; is_byok?: boolean };
  unsigned_urls?: string[];
}

/** A video model OpenRouter offers, from GET /videos/models */
export interface OpenRouterVideoModel {
  id: string;
  name?: string;
  supported_durations?: number[];
  supported_resolutions?: string[];
  supported_aspect_ratios?: string[];
  supported_frame_images?: string[];
  generate_audio?: boolean;
  /** Prices as strings of US dollars, such as { duration_seconds_without_audio: "0.20" } */
  pricing_skus?: Record<string, string>;
  [key: string]: unknown;
}

const RUNNING = new Set(["pending", "queued", "in_progress", "processing"]);
const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_POLL_MS = 10_000;
const JOB_ID = /^[A-Za-z0-9_-]+$/;

/**
 * OpenRouter's video API: POST /videos starts a job, GET /videos/{id} checks it, and
 * GET /videos/{id}/content downloads the video once it is completed.
 */
export class OpenRouterVideo {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly retry: MediaRetryOptions = {}
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async execute(request: VideoRequest): Promise<VideoResponse> {
    const model = request.model!;
    const timeoutMs = request.requestTimeout ?? DEFAULT_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;
    const signal = request.signal;

    const frames: Array<Record<string, unknown>> = [];
    for (const [frame, frameType] of [
      [request.image, "first_frame"],
      [request.lastFrame, "last_frame"]
    ] as const) {
      if (!frame) continue;
      const { data, mimeType } = await readMediaInput(frame, frameType.replace("_", " "));
      frames.push({
        type: "image_url",
        image_url: { url: `data:${mimeType};base64,${data}` },
        frame_type: frameType
      });
    }

    const body = definedOnly({
      model,
      prompt: request.prompt,
      duration: request.durationSeconds,
      resolution: request.resolution,
      aspect_ratio: request.aspectRatio,
      generate_audio: request.generateAudio ?? false,
      seed: request.seed,
      frame_images: frames.length ? frames : undefined,
      ...request.providerOptions
    });

    const timedOut = (id?: string) =>
      new MediaTimeoutError(
        `OpenRouter video job ${id ?? ""} for ${model} did not finish within ${timeoutMs}ms. It may still finish and be charged; raise requestTimeout.`,
        "openrouter",
        model,
        id
      );
    const inTime = async <T>(call: () => Promise<T>, id?: string): Promise<T> => {
      try {
        return await call();
      } catch (error) {
        if (Date.now() >= deadline && !signal?.aborted) throw timedOut(id);
        throw error;
      }
    };
    const call = (method: string, url: string, payload?: unknown) =>
      withMediaRetry(
        async () => {
          if (payload !== undefined) logger.logRequest("OpenRouter", method, url, payload);
          const response = await fetchWithTimeout(
            url,
            {
              method,
              headers: {
                ...request.headers,
                Authorization: `Bearer ${this.apiKey}`,
                ...(payload !== undefined ? { "Content-Type": "application/json" } : {})
              },
              body: payload !== undefined ? JSON.stringify(payload) : undefined,
              signal
            },
            timeLeft(deadline)
          );
          if (!response.ok) await handleOpenAIError(response, model);
          return response;
        },
        this.retry,
        signal
      );

    const started = await inTime(async () => {
      const response = await call("POST", `${this.baseUrl}/videos`, body);
      return (await response.json()) as VideoJob;
    });
    const id = started.id;
    if (!id || !JOB_ID.test(id)) {
      throw new APIError("OpenRouter returned no video job id", 200, started, "openrouter", model);
    }

    const job = await pollUntilDone(
      async () => {
        const current = await inTime(async () => {
          const response = await call("GET", `${this.baseUrl}/videos/${id}`);
          return (await response.json()) as VideoJob;
        }, id);
        logger.debug(`OpenRouter video ${id}: ${current.status}`);
        return current.status && RUNNING.has(current.status) ? undefined : current;
      },
      { intervalMs: request.pollIntervalMs ?? DEFAULT_POLL_MS, deadline, signal },
      () => timedOut(id)
    );

    if (job.status !== "completed") {
      const reason = typeof job.error === "string" ? job.error : job.error?.message;
      throw new MediaJobError(
        `OpenRouter video job ${id} for ${model} ${job.status ?? "failed"}${reason ? `: ${reason}` : ""}`,
        "openrouter",
        model,
        id,
        job.status,
        job
      );
    }

    const content = await inTime(
      () => call("GET", `${this.baseUrl}/videos/${id}/content?index=0`),
      id
    );
    const bytes = Buffer.from(await content.arrayBuffer());
    const cost = Number(job.usage?.cost);

    return {
      id,
      data: bytes.toString("base64"),
      mime_type: content.headers.get("content-type")?.split(";")[0] || "video/mp4",
      metadata: { generationId: job.generation_id, isByok: job.usage?.is_byok },
      usage: withMediaCost({
        provider: "openrouter",
        model,
        count: 1,
        seconds: request.durationSeconds,
        cost: Number.isFinite(cost) ? cost : undefined
      })
    };
  }

  async listModels(): Promise<OpenRouterVideoModel[]> {
    const response = await withMediaRetry(async () => {
      const res = await fetchWithTimeout(
        `${this.baseUrl}/videos/models`,
        { headers: { Authorization: `Bearer ${this.apiKey}` } },
        30_000
      );
      if (!res.ok) await handleOpenAIError(res);
      return res;
    }, this.retry);
    const json = (await response.json()) as { data?: OpenRouterVideoModel[] };
    return json.data ?? [];
  }
}

function definedOnly(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}
