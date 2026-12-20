import { VideoRequest, VideoResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { MediaJobError } from "../../media/MediaJob.js";
import { VertexClient } from "./VertexClient.js";
import { VertexInteractions } from "./Interactions.js";
import { DEFAULT_VIDEO_POLL_MS, DEFAULT_VIDEO_TIMEOUT_MS } from "./Video.js";

/**
 * Gemini Omni video on Vertex AI, through the interactions API (v1beta1). The job runs in the
 * background and is checked until done; the video comes back inline as base64.
 */
export class VertexOmni {
  private readonly interactions: VertexInteractions;

  constructor(
    client: VertexClient,
    private readonly location: () => string
  ) {
    this.interactions = new VertexInteractions(client);
  }

  async execute(request: VideoRequest & { location?: string }): Promise<VideoResponse> {
    const model = request.model!;
    const timeoutMs = request.requestTimeout ?? DEFAULT_VIDEO_TIMEOUT_MS;

    const input: Array<Record<string, unknown>> = [{ type: "text", text: request.prompt }];
    for (const [frame, what] of [
      [request.image, "first frame"],
      [request.lastFrame, "last frame"]
    ] as const) {
      if (!frame) continue;
      const { data, mimeType } = await readMediaInput(frame, what);
      input.push({ type: "image", data, mime_type: mimeType });
    }

    const format: Record<string, unknown> = { type: "video", delivery: "inline" };
    if (request.aspectRatio) format.aspect_ratio = request.aspectRatio;
    if (request.resolution) format.resolution = request.resolution;
    if (request.durationSeconds !== undefined) format.duration = `${request.durationSeconds}s`;

    const body: Record<string, unknown> = {
      model,
      background: true,
      input,
      response_format: [format],
      generation_config: {
        video_config: { task: request.image ? "image_to_video" : "text_to_video" }
      },
      ...request.providerOptions
    };

    const done = await this.interactions.run(request.location ?? this.location(), body, {
      model,
      version: "v1beta1",
      label: "Gemini Omni",
      deadline: Date.now() + timeoutMs,
      timeoutMs,
      pollIntervalMs: request.pollIntervalMs ?? DEFAULT_VIDEO_POLL_MS,
      signal: request.signal,
      headers: request.headers
    });

    const video = VertexInteractions.outputs(done).find(
      (part) => part.type === "video" && (part.data || part.uri)
    );
    if (!video) {
      throw new MediaJobError(
        `Gemini Omni returned no video for ${model}`,
        "vertex",
        model,
        done.id,
        "no_output",
        done
      );
    }

    const usage = done.usage ?? {};
    return {
      id: done.id,
      data: video.data,
      url: video.uri,
      mime_type: video.mime_type ?? "video/mp4",
      metadata: { interactionId: done.id, usage: done.usage },
      usage: withMediaCost({
        provider: "vertex",
        model,
        count: 1,
        seconds: request.durationSeconds,
        input_tokens: numberOr(usage.total_input_tokens ?? usage.input_tokens),
        output_tokens: numberOr(usage.total_output_tokens ?? usage.output_tokens)
      })
    };
  }
}

function numberOr(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}
