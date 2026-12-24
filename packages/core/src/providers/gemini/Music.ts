import { MusicRequest, MusicResponse } from "../Provider.js";
import { APIError } from "../../errors/index.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { logger } from "../../utils/logger.js";
import { GeminiMediaClient } from "./MediaClient.js";

interface LyriaResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }>;
    };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

const DEFAULT_MUSIC_TIMEOUT_MS = 5 * 60 * 1000;

/**
 * Lyria on the Gemini API: one generateContent call that returns the track, with its lyrics or
 * song plan as text. The length is asked for in the prompt.
 */
export class GeminiLyria {
  constructor(private readonly client: GeminiMediaClient) {}

  async execute(request: MusicRequest): Promise<MusicResponse> {
    const model = request.model!;
    const ignored = (["negativePrompt", "seed", "n"] as const).filter(
      (option) => request[option] !== undefined
    );
    if (ignored.length) {
      logger.warn(
        `[Gemini] Ignoring ${ignored.join(", ")}: Lyria on the Gemini API has no such option.`
      );
    }

    const json = await this.client.send<LyriaResponse>(
      "POST",
      this.client.modelUrl(model, "generateContent"),
      {
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        ...(request.providerOptions ? { generationConfig: request.providerOptions } : {})
      },
      {
        model,
        timeoutMs: request.requestTimeout ?? DEFAULT_MUSIC_TIMEOUT_MS,
        signal: request.signal,
        headers: request.headers
      }
    );

    const candidate = json.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const audio = parts.find((part) => part.inlineData?.data)?.inlineData;
    if (!audio?.data) {
      // A blocked prompt comes back as 200 with no audio.
      const reason =
        json.promptFeedback?.blockReason ?? candidate?.finishReason ?? "no audio in the reply";
      throw new APIError(`Lyria returned no audio (${reason})`, 200, json, "gemini", model);
    }

    return {
      data: audio.data,
      mime_type: audio.mimeType ?? "audio/mpeg",
      metadata: {
        text: parts.flatMap((part) => (part.text ? [part.text] : [])),
        finishReason: candidate?.finishReason
      },
      usage: withMediaCost({
        provider: "gemini",
        model,
        count: 1,
        input_tokens: json.usageMetadata?.promptTokenCount,
        output_tokens: json.usageMetadata?.candidatesTokenCount
      })
    };
  }
}
