import { APIError } from "../../errors/index.js";
import { ImageRequest, ImageResponse } from "../Provider.js";
import { readMediaInput } from "../../media/MediaInput.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { GoogleMediaClient } from "./MediaClient.js";

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
}

interface GenerateContentResponse {
  candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
}

/**
 * Draws with a Gemini image model (Nano Banana) through generateContent, with reference pictures
 * sent inline. The Gemini API and Vertex AI take and return the same bodies.
 */
export async function drawWithGemini(
  client: GoogleMediaClient,
  url: string,
  model: string,
  request: ImageRequest
): Promise<ImageResponse> {
  const parts: GeminiPart[] = [{ text: request.prompt }];
  for (const image of request.images ?? []) {
    const { data, mimeType } = await readMediaInput(image, "reference image");
    parts.push({ inlineData: { mimeType, data } });
  }

  const imageConfig: Record<string, unknown> = {};
  if (typeof request.aspectRatio === "string") imageConfig.aspectRatio = request.aspectRatio;
  if (typeof request.imageSize === "string") imageConfig.imageSize = request.imageSize;

  const json = await client.send<GenerateContentResponse>(
    "POST",
    url,
    {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(Object.keys(imageConfig).length ? { imageConfig } : {}),
        ...(request.providerOptions as Record<string, unknown> | undefined)
      }
    },
    {
      model,
      timeoutMs: request.requestTimeout,
      signal: request.signal as AbortSignal | undefined,
      headers: request.headers
    }
  );

  const candidate = json.candidates?.[0];
  const reply = candidate?.content?.parts ?? [];
  const picture = reply.find((part) => !part.thought && part.inlineData?.data);
  if (!picture?.inlineData?.data) {
    const reason =
      json.promptFeedback?.blockReason ?? candidate?.finishReason ?? "no picture in the reply";
    const label = client.provider === "vertex" ? "Vertex AI" : "Gemini";
    throw new APIError(
      `${label} returned no picture (${reason})`,
      200,
      json,
      client.provider,
      model
    );
  }

  const text = reply
    .filter((part) => !part.thought && part.text)
    .map((part) => part.text)
    .join("");
  const { promptTokenCount, candidatesTokenCount, thoughtsTokenCount } = json.usageMetadata ?? {};

  return {
    data: picture.inlineData.data,
    mime_type: picture.inlineData.mimeType ?? "image/png",
    revised_prompt: text || undefined,
    metadata: { modelVersion: json.modelVersion, finishReason: candidate?.finishReason },
    usage: withMediaCost({
      provider: client.provider,
      model,
      images: 1,
      input_tokens: promptTokenCount,
      // Thinking is billed as output.
      output_tokens:
        candidatesTokenCount === undefined
          ? undefined
          : candidatesTokenCount + (thoughtsTokenCount ?? 0)
    })
  };
}
