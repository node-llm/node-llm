import { APIError } from "../../errors/index.js";
import { VideoRequest, VideoResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { MediaJobError, MediaTimeoutError, pollUntilDone, timeLeft } from "../../media/MediaJob.js";
import { VertexClient } from "./VertexClient.js";

interface VeoOperation {
  name?: string;
  done?: boolean;
  error?: { code?: number; message?: string };
  response?: {
    videos?: Array<{ bytesBase64Encoded?: string; gcsUri?: string; mimeType?: string }>;
    raiMediaFilteredCount?: number;
    raiMediaFilteredReasons?: string[];
  };
}

export const DEFAULT_VIDEO_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_VIDEO_POLL_MS = 10_000;

/**
 * Veo on Vertex AI: predictLongRunning starts the job, fetchPredictOperation checks it until it
 * is done. Videos come back as base64 bytes unless the request names a storageUri.
 */
export class VertexVeo {
  constructor(
    private readonly client: VertexClient,
    private readonly region: () => string
  ) {}

  async execute(request: VideoRequest & { location?: string }): Promise<VideoResponse> {
    const model = request.model!;
    const location = request.location ?? this.region();
    const deadline = Date.now() + (request.requestTimeout ?? DEFAULT_VIDEO_TIMEOUT_MS);
    const signal = request.signal;
    const send = <T>(method: string, body: unknown) =>
      this.client.send<T>("POST", this.client.modelUrl(location, model, method), body, {
        model,
        timeoutMs: timeLeft(deadline),
        signal,
        headers: request.headers
      });

    const instance: Record<string, unknown> = { prompt: request.prompt };
    if (request.image) {
      const { data, mimeType } = await readMediaInput(request.image, "first frame");
      instance.image = { bytesBase64Encoded: data, mimeType };
    }
    if (request.lastFrame) {
      const { data, mimeType } = await readMediaInput(request.lastFrame, "last frame");
      instance.lastFrame = { bytesBase64Encoded: data, mimeType };
    }

    const parameters = definedOnly({
      aspectRatio: request.aspectRatio,
      durationSeconds: request.durationSeconds,
      generateAudio: request.generateAudio ?? false,
      resolution: request.resolution,
      negativePrompt: request.negativePrompt,
      seed: request.seed,
      sampleCount: 1,
      ...request.providerOptions
    });

    const timedOut = (jobId?: string) =>
      new MediaTimeoutError(
        `Veo job ${jobId ?? ""} for ${model} did not finish within ${request.requestTimeout ?? DEFAULT_VIDEO_TIMEOUT_MS}ms. It may still finish and be charged; raise requestTimeout for long videos.`,
        "vertex",
        model,
        jobId
      );
    const inTime = async <T>(call: () => Promise<T>, jobId?: string): Promise<T> => {
      try {
        return await call();
      } catch (error) {
        if (Date.now() >= deadline && !signal?.aborted) throw timedOut(jobId);
        throw error;
      }
    };

    const started = await inTime(() =>
      send<VeoOperation>("predictLongRunning", { instances: [instance], parameters })
    );
    const operationName = started.name;
    if (!operationName) {
      throw new APIError("Vertex AI returned no operation name", 200, started, "vertex", model);
    }

    const done = await pollUntilDone(
      async () => {
        const operation = await inTime(
          () => send<VeoOperation>("fetchPredictOperation", { operationName }),
          operationName
        );
        return operation.done ? operation : undefined;
      },
      { intervalMs: request.pollIntervalMs ?? DEFAULT_VIDEO_POLL_MS, deadline, signal },
      () => timedOut(operationName)
    );

    if (done.error) {
      throw new MediaJobError(
        `Veo job for ${model} failed: ${done.error.message ?? "unknown error"}`,
        "vertex",
        model,
        operationName,
        done.error.code,
        done.error
      );
    }
    const video = done.response?.videos?.[0];
    if (!video?.bytesBase64Encoded && !video?.gcsUri) {
      const reasons = done.response?.raiMediaFilteredReasons?.join("; ");
      throw new MediaJobError(
        `Veo returned no video for ${model}${reasons ? `: ${reasons}` : " (filtered by safety checks)"}`,
        "vertex",
        model,
        operationName,
        "filtered",
        done.response
      );
    }

    const videos = done.response?.videos?.length ?? 1;
    return {
      id: operationName,
      data: video.bytesBase64Encoded,
      url: video.gcsUri,
      mime_type: video.mimeType ?? "video/mp4",
      metadata: { operationName },
      usage: withMediaCost({
        provider: "vertex",
        model,
        count: videos,
        seconds:
          request.durationSeconds !== undefined ? request.durationSeconds * videos : undefined
      })
    };
  }
}

function definedOnly(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined));
}
