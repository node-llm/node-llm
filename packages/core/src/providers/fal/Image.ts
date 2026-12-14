import { ImageRequest, ImageResponse } from "../Provider.js";
import { FalQueue } from "./Queue.js";

export const DEFAULT_FAL_IMAGE_MODEL = "fal-ai/flux-pro/v1.1";

/** ImageRequest fields NodeLLM maps itself, or that are options rather than model input. */
const RESERVED = new Set([
  "model",
  "prompt",
  "images",
  "mask",
  "size",
  "quality",
  "n",
  "headers",
  "requestTimeout",
  "assumeModelExists",
  "middlewares"
]);

interface FalImageFile {
  url?: string;
  content_type?: string;
  width?: number;
  height?: number;
  [key: string]: unknown;
}

interface FalImageOutput {
  images?: FalImageFile[];
  image?: FalImageFile;
  seed?: number;
  prompt?: string;
  revised_prompt?: string;
  has_nsfw_concepts?: boolean[];
  [key: string]: unknown;
}

export class FalImage {
  constructor(private readonly queue: FalQueue) {}

  async execute(request: ImageRequest): Promise<ImageResponse> {
    const model = request.model || DEFAULT_FAL_IMAGE_MODEL;
    const input = this.buildInput(request);

    const { requestId, data, inferenceTime } = await this.queue.run<FalImageOutput>(model, input, {
      timeoutMs: request.requestTimeout,
      headers: request.headers
    });

    const images = data.images ?? (data.image ? [data.image] : []);
    const first = images[0];
    if (!first?.url) {
      throw new Error(`fal returned no image for request ${requestId} (${model})`);
    }

    const metadata: Record<string, unknown> = {
      request_id: requestId,
      model,
      images
    };
    if (data.seed !== undefined) metadata.seed = data.seed;
    if (data.has_nsfw_concepts !== undefined) metadata.has_nsfw_concepts = data.has_nsfw_concepts;
    if (inferenceTime !== undefined) metadata.inference_time = inferenceTime;

    const dataUri = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(first.url);
    if (dataUri && dataUri[2]) {
      return {
        data: dataUri[3],
        mime_type: first.content_type ?? dataUri[1] ?? "image/png",
        revised_prompt: data.revised_prompt,
        metadata
      };
    }

    return {
      url: first.url,
      mime_type: first.content_type ?? "image/jpeg",
      revised_prompt: data.revised_prompt,
      metadata
    };
  }

  private buildInput(request: ImageRequest): Record<string, unknown> {
    const input: Record<string, unknown> = { prompt: request.prompt };

    if (request.size) {
      const match = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(request.size.trim());
      // "1024x768" becomes a custom size; a fal preset such as "landscape_16_9" is passed as is.
      input.image_size = match
        ? { width: Number(match[1]), height: Number(match[2]) }
        : request.size;
    }
    if (request.n) input.num_images = request.n;

    const images = request.images ?? [];
    if (images.length === 1) input.image_url = images[0];
    else if (images.length > 1) input.image_urls = images;
    if (request.mask) input.mask_url = request.mask;

    // Any other option is fal model input, such as seed, output_format or safety_tolerance.
    for (const [key, value] of Object.entries(request)) {
      if (!RESERVED.has(key) && value !== undefined) input[key] = value;
    }
    return input;
  }
}
