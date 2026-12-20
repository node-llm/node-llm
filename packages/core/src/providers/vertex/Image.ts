import { APIError } from "../../errors/index.js";
import { ImageRequest, ImageResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { VertexClient } from "./VertexClient.js";

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
}

interface GenerateContentResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
  modelVersion?: string;
}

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
      : this.generateContent(model, request);
  }

  private async generateContent(
    model: string,
    request: ImageRequest & { location?: string }
  ): Promise<ImageResponse> {
    const parts: GeminiPart[] = [{ text: request.prompt }];
    for (const image of request.images ?? []) {
      const { data, mimeType } = await readMediaInput(image, "reference image");
      parts.push({ inlineData: { mimeType, data } });
    }

    const imageConfig: Record<string, unknown> = {};
    if (typeof request.aspectRatio === "string") imageConfig.aspectRatio = request.aspectRatio;
    if (typeof request.imageSize === "string") imageConfig.imageSize = request.imageSize;

    const body = {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(Object.keys(imageConfig).length ? { imageConfig } : {}),
        ...(request.providerOptions as Record<string, unknown> | undefined)
      }
    };

    const location = request.location ?? this.location();
    const json = await this.client.send<GenerateContentResponse>(
      "POST",
      this.client.modelUrl(location, model, "generateContent"),
      body,
      {
        model,
        timeoutMs: request.requestTimeout,
        signal: request.signal as AbortSignal | undefined,
        headers: request.headers
      }
    );

    const candidate = json.candidates?.[0];
    const responseParts = candidate?.content?.parts ?? [];
    const picture = responseParts.find((part) => !part.thought && part.inlineData?.data);
    if (!picture?.inlineData?.data) {
      const reason =
        json.promptFeedback?.blockReason ?? candidate?.finishReason ?? "no picture in the reply";
      throw new APIError(`Vertex AI returned no picture (${reason})`, 200, json, "vertex", model);
    }

    const text = responseParts
      .filter((part) => !part.thought && part.text)
      .map((part) => part.text)
      .join("");

    return {
      data: picture.inlineData.data,
      mime_type: picture.inlineData.mimeType ?? "image/png",
      revised_prompt: text || undefined,
      metadata: { modelVersion: json.modelVersion, finishReason: candidate?.finishReason },
      usage: withMediaCost({
        provider: "vertex",
        model,
        images: 1,
        input_tokens: json.usageMetadata?.promptTokenCount,
        output_tokens: json.usageMetadata?.candidatesTokenCount
      })
    };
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
