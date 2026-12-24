import { APIError } from "../../errors/index.js";
import { ImageRequest, ImageResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { drawWithGemini } from "../gemini/NativeImage.js";
import { VertexClient } from "./VertexClient.js";

interface PredictResponse {
  predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }>;
}

/**
 * Pictures on Vertex AI. Gemini image models (Nano Banana) use generateContent, with reference
 * pictures sent inline; Imagen models use predict.
 */
export class VertexImage {
  constructor(
    private readonly client: VertexClient,
    private readonly location: () => string,
    private readonly region: () => string
  ) {}

  async execute(request: ImageRequest & { location?: string }): Promise<ImageResponse> {
    const model = request.model!;
    return model.startsWith("imagen")
      ? this.predict(model, request)
      : drawWithGemini(
          this.client,
          this.client.modelUrl(request.location ?? this.location(), model, "generateContent"),
          model,
          request
        );
  }

  private async predict(
    model: string,
    request: ImageRequest & { location?: string }
  ): Promise<ImageResponse> {
    const instance: Record<string, unknown> = { prompt: request.prompt };
    if (request.images?.[0]) {
      const { data, mimeType } = await readMediaInput(request.images[0], "image");
      instance.image = { bytesBase64Encoded: data, mimeType };
    }
    const parameters: Record<string, unknown> = {
      sampleCount: 1,
      ...(typeof request.aspectRatio === "string" ? { aspectRatio: request.aspectRatio } : {}),
      ...(request.providerOptions as Record<string, unknown> | undefined)
    };

    const location = request.location ?? this.region();
    const json = await this.client.send<PredictResponse>(
      "POST",
      this.client.modelUrl(location, model, "predict"),
      { instances: [instance], parameters },
      {
        model,
        timeoutMs: request.requestTimeout,
        signal: request.signal as AbortSignal | undefined,
        headers: request.headers
      }
    );
    const prediction = json.predictions?.[0];
    if (!prediction?.bytesBase64Encoded) {
      throw new APIError("Vertex AI returned no picture", 200, json, "vertex", model);
    }
    return {
      data: prediction.bytesBase64Encoded,
      mime_type: prediction.mimeType ?? "image/png",
      usage: withMediaCost({ provider: "vertex", model, images: 1 })
    };
  }
}
