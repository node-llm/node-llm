import { randomUUID } from "node:crypto";
import { APIError, ConfigurationError } from "../../errors/index.js";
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
import { withMediaRetry } from "../../media/MediaRetry.js";
import { BedrockConfig, getBedrockEndpoint } from "./config.js";
import { handleBedrockError } from "./Errors.js";
import { bedrockHeaders } from "./headers.js";

export const DEFAULT_BEDROCK_VIDEO_MODEL = "luma.ray-v2:0";
/** Ray2's length when none is asked for */
const DEFAULT_SECONDS = 5;

interface AsyncInvoke {
  invocationArn?: string;
  status?: "InProgress" | "Completed" | "Failed" | string;
  failureMessage?: string;
  outputDataConfig?: { s3OutputDataConfig?: { s3Uri?: string } };
}

/**
 * Luma Ray2 on Amazon Bedrock, through asynchronous invocation: POST /async-invoke starts a job
 * and GET /async-invoke/{arn} checks it. Bedrock writes the video to an S3 bucket of yours, so
 * the result is an s3:// address, not bytes.
 */
export class BedrockVideo {
  private readonly baseUrl: string;

  constructor(private readonly config: BedrockConfig) {
    this.baseUrl = getBedrockEndpoint(config.region, config.apiBase);
  }

  async execute(request: VideoRequest): Promise<VideoResponse> {
    const model = request.model ?? DEFAULT_BEDROCK_VIDEO_MODEL;
    const s3Uri = (request.s3Uri as string | undefined) ?? this.config.videoS3Uri;
    if (!s3Uri?.startsWith("s3://")) {
      throw new ConfigurationError(
        "Bedrock writes videos to S3: set bedrockVideoS3Uri in config, or pass s3Uri, such as s3://my-bucket/videos"
      );
    }
    const { signal } = request;
    const { deadline, timedOut, inTime } = jobDeadline({
      label: "Bedrock video",
      provider: "bedrock",
      model,
      timeoutMs: request.requestTimeout ?? DEFAULT_VIDEO_TIMEOUT_MS,
      signal
    });

    const ignored = (["negativePrompt", "seed", "generateAudio"] as const).filter(
      (option) => request[option]
    );
    if (ignored.length) {
      logger.warn(`[Bedrock] Ignoring ${ignored.join(", ")}: Luma Ray2 has no such option.`);
    }

    const keyframes = {
      ...(request.image ? { frame0: await keyframe(request.image, "first frame") } : {}),
      ...(request.lastFrame ? { frame1: await keyframe(request.lastFrame, "last frame") } : {})
    };
    const seconds = request.durationSeconds ?? DEFAULT_SECONDS;
    const body = {
      modelId: model,
      // The same token on a retry makes Bedrock return the first job instead of starting another.
      clientRequestToken: randomUUID(),
      modelInput: {
        prompt: request.prompt,
        duration: `${seconds}s`,
        ...(request.aspectRatio ? { aspect_ratio: request.aspectRatio } : {}),
        ...(request.resolution ? { resolution: request.resolution } : {}),
        ...(Object.keys(keyframes).length ? { keyframes } : {}),
        ...request.providerOptions
      },
      outputDataConfig: { s3OutputDataConfig: { s3Uri } }
    };

    const call = (method: "GET" | "POST", url: string, payload?: unknown): Promise<AsyncInvoke> =>
      withMediaRetry(
        async () => {
          const text = payload === undefined ? "" : JSON.stringify(payload);
          if (payload !== undefined) logger.logRequest("BedrockVideo", method, url, payload);
          const response = await fetchWithTimeout(
            url,
            {
              method,
              headers: bedrockHeaders(this.config, method, url, text, request.headers),
              body: payload === undefined ? undefined : text,
              signal
            },
            timeLeft(deadline)
          );
          if (!response.ok) await handleBedrockError(response, model);
          const json = (await response.json()) as AsyncInvoke;
          logger.logResponse("BedrockVideo", response.status, response.statusText, json);
          return json;
        },
        this.config.mediaRetry,
        signal
      );

    const started = await inTime(() => call("POST", `${this.baseUrl}/async-invoke`, body));
    const arn = started.invocationArn;
    if (!arn) {
      throw new APIError("Bedrock returned no invocation ARN", 200, started, "bedrock", model);
    }

    const statusUrl = `${this.baseUrl}/async-invoke/${encodeURIComponent(arn)}`;
    const job = await pollUntilDone(
      async () => {
        const current = await inTime(() => call("GET", statusUrl), arn);
        return current.status === "InProgress" ? undefined : current;
      },
      { intervalMs: request.pollIntervalMs ?? DEFAULT_VIDEO_POLL_MS, deadline, signal },
      () => timedOut(arn)
    );
    if (job.status !== "Completed") {
      throw new MediaJobError(
        `Bedrock video job for ${model} failed: ${job.failureMessage ?? job.status ?? "unknown error"}`,
        "bedrock",
        model,
        arn,
        job.status,
        job
      );
    }

    return {
      id: arn,
      url: job.outputDataConfig?.s3OutputDataConfig?.s3Uri ?? s3Uri,
      mime_type: "video/mp4",
      metadata: { invocationArn: arn },
      usage: withMediaCost({ provider: "bedrock", model, count: 1, seconds })
    };
  }
}

async function keyframe(input: MediaInput, what: string): Promise<Record<string, unknown>> {
  const { data, mimeType } = await readMediaInput(input, what);
  return { type: "image", source: { type: "base64", media_type: mimeType, data } };
}
