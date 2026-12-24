import { ImageRequest, ImageResponse } from "../Provider.js";
import { config } from "../../config.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { handleGeminiError } from "./Errors.js";
import { logger } from "../../utils/logger.js";
import { BinaryUtils } from "../../utils/Binary.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { GeminiMediaClient } from "./MediaClient.js";
import { DEFAULT_GEMINI_MEDIA_MODELS, GeminiMediaCapabilities } from "./MediaCapabilities.js";
import { drawWithGemini } from "./NativeImage.js";

/**
 * Pictures on the Gemini API. Gemini image models (Nano Banana) use generateContent; Imagen
 * models use predict.
 */
export class GeminiImage {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async execute(request: ImageRequest): Promise<ImageResponse> {
    const modelId = request.model || DEFAULT_GEMINI_MEDIA_MODELS.image;

    if (request.size) {
      logger.warn(
        `[Gemini] Ignoring size ${request.size}. Gemini image models take aspectRatio and imageSize instead.`
      );
    }

    const requestTimeout = request.requestTimeout ?? config.requestTimeout;
    if (GeminiMediaCapabilities.isNativeImage(modelId)) {
      // One try here: llm.paint() applies the mediaRetry setting around the whole call.
      const client = new GeminiMediaClient(this.baseUrl, this.apiKey, { attempts: 1 });
      return drawWithGemini(client, client.modelUrl(modelId, "generateContent"), modelId, {
        ...request,
        requestTimeout
      });
    }
    const url = `${this.baseUrl}/models/${modelId}:predict`;

    const instance: Record<string, unknown> = {
      prompt: request.prompt
    };

    if (request.images && request.images.length > 0) {
      // For Imagen, typically the first image is the source image
      const binary = await BinaryUtils.toBase64(request.images[0]!);
      if (binary) {
        instance.image = {
          bytesBase64Encoded: binary.data,
          mimeType: binary.mimeType
        };
      }

      // If more attachments exist, they could be style references
      // Currently, we'll just handle the first one as primary.
    }

    const body: Record<string, unknown> = {
      instances: [instance],
      parameters: {
        sampleCount: 1
      }
    };

    logger.logRequest("Gemini", "POST", url, body);

    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          "x-goog-api-key": this.apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      },
      requestTimeout
    );

    if (!response.ok) {
      await handleGeminiError(response, modelId);
    }

    const json = await response.json();
    logger.logResponse("Gemini", response.status, response.statusText, json);
    const imageData = json.predictions?.[0];

    if (!imageData || !imageData.bytesBase64Encoded) {
      throw new Error("Unexpected response format from Gemini image generation API");
    }

    const mimeType = imageData.mimeType || "image/png";
    const base64Data = imageData.bytesBase64Encoded;

    return {
      data: base64Data,
      mime_type: mimeType,
      usage: withMediaCost({ provider: "gemini", model: modelId, images: 1 })
    };
  }
}
