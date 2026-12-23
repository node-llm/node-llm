import { APIError } from "../../errors/index.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { MediaInput, VideoRequest, VideoResponse } from "../Provider.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { readMediaInput } from "../../media/MediaInput.js";
import {
  DEFAULT_VIDEO_POLL_MS,
  DEFAULT_VIDEO_TIMEOUT_MS,
  MediaJobError,
  jobDeadline,
  pollUntilDone,
  timeLeft
} from "../../media/MediaJob.js";
import { MediaRetryOptions, withMediaRetry } from "../../media/MediaRetry.js";
import { handleXAIError } from "./Errors.js";
import { XAIMediaUsage, costOf } from "./usage.js";

export const DEFAULT_XAI_VIDEO_MODEL = "grok-imagine-video-1.5";

interface VideoJob {
  status?: "pending" | "done" | "failed" | string;
  video?: { url?: string; duration?: number; respect_moderation?: boolean };
  error?: { code?: string; message?: string };
  usage?: XAIMediaUsage;
}

/**
 * Grok Imagine video: POST /videos/generations starts a job and GET /videos/{id} checks it. xAI
 * returns a temporary link, so the video is downloaded at once.
 */
export class XAIVideo {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly retry: MediaRetryOptions = {}
  ) {}

  async execute(request: VideoRequest): Promise<VideoResponse> {
    const model = request.model ?? DEFAULT_XAI_VIDEO_MODEL;
    const { signal } = request;
    const { deadline, timedOut, inTime } = jobDeadline({
      label: "xAI video",
      provider: "xai",
      model,
      timeoutMs: request.requestTimeout ?? DEFAULT_VIDEO_TIMEOUT_MS,
      signal
    });

    const ignored = (["negativePrompt", "seed"] as const).filter(
      (option) => request[option] !== undefined
    );
    if (ignored.length) {
      logger.warn(`[xAI] Ignoring ${ignored.join(", ")}: Grok Imagine video has no such option.`);
    }

    // Sound is on by default at xAI and off in NodeLLM. Only the 1.5 model documents the switch,
    // so the other models get it only when it is asked for.
    const sound = request.generateAudio ?? (model === DEFAULT_XAI_VIDEO_MODEL ? false : undefined);
    const body = Object.fromEntries(
      Object.entries({
        model,
        prompt: request.prompt,
        image: request.image && (await frame(request.image, "first frame")),
        last_frame: request.lastFrame && (await frame(request.lastFrame, "last frame")),
        duration: request.durationSeconds,
        aspect_ratio: request.aspectRatio,
        resolution: request.resolution,
        generate_audio: sound,
        ...request.providerOptions
      }).filter(([, value]) => value !== undefined)
    );

    const call = <T>(method: "GET" | "POST", path: string, payload?: unknown): Promise<T> =>
      withMediaRetry(
        async () => {
          const url = `${this.baseUrl}${path}`;
          if (payload !== undefined) logger.logRequest("xAI", method, url, payload);
          const response = await fetchWithTimeout(
            url,
            {
              method,
              headers: {
                ...request.headers,
                Authorization: `Bearer ${this.apiKey}`,
                "Content-Type": "application/json"
              },
              body: payload !== undefined ? JSON.stringify(payload) : undefined,
              signal
            },
            timeLeft(deadline)
          );
          if (!response.ok) await handleXAIError(response, model);
          const json = (await response.json()) as T;
          logger.logResponse("xAI", response.status, response.statusText, json);
          return json;
        },
        this.retry,
        signal
      );

    const started = await inTime(() =>
      call<{ request_id?: string }>("POST", "/videos/generations", body)
    );
    const id = started.request_id;
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new APIError("xAI returned no video request id", 200, started, "xai", model);
    }

    const job = await pollUntilDone(
      async () => {
        const current = await inTime(() => call<VideoJob>("GET", `/videos/${id}`), id);
        return current.status === "pending" ? undefined : current;
      },
      { intervalMs: request.pollIntervalMs ?? DEFAULT_VIDEO_POLL_MS, deadline, signal },
      () => timedOut(id)
    );

    const url = job.video?.url;
    if (job.status !== "done" || !url) {
      // A video that moderation holds back is "done" with an empty link.
      const filtered = job.status === "done" && job.video?.respect_moderation === false;
      const reason = job.error?.message ?? (filtered ? "held back by moderation" : "no video");
      throw new MediaJobError(
        `xAI video job ${id} for ${model} failed: ${reason}`,
        "xai",
        model,
        id,
        job.error?.code ?? (filtered ? "filtered" : job.status),
        job
      );
    }

    return {
      id,
      data: await this.download(url, timeLeft(deadline), signal),
      url,
      mime_type: "video/mp4",
      metadata: { requestId: id },
      usage: withMediaCost({
        provider: "xai",
        model,
        count: 1,
        seconds: job.video?.duration ?? request.durationSeconds,
        cost: costOf(job.usage)
      })
    };
  }

  /**
   * The video's bytes, fetched without the API key: the link is not on the API's host. The video
   * is already made and charged, so a failed download leaves the caller the link instead of an error.
   */
  private async download(
    url: string,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<string | undefined> {
    try {
      return await withMediaRetry(
        async () => {
          const response = await fetchWithTimeout(url, { signal }, timeoutMs);
          if (!response.ok) await handleXAIError(response);
          return Buffer.from(await response.arrayBuffer()).toString("base64");
        },
        this.retry,
        signal
      );
    } catch (error) {
      if (signal?.aborted) throw error;
      logger.warn(`[xAI] Could not download the video, returning its temporary link: ${error}`);
      return undefined;
    }
  }
}

/** Links are passed on for xAI to read; anything else is sent inline. */
async function frame(input: MediaInput, what: string): Promise<{ url: string }> {
  if (typeof input === "string" && /^https:\/\//i.test(input)) return { url: input };
  const { data, mimeType } = await readMediaInput(input, what);
  return { url: `data:${mimeType};base64,${data}` };
}
