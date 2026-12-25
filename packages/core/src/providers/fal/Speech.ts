import { APIError } from "../../errors/index.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { SpeechRequest, SpeechResponse } from "../Provider.js";
import {
  DEFAULT_SPEECH_TIMEOUT_MS,
  definedOnly,
  speechMimeType,
  speechResponse,
  warnIgnored
} from "../../media/speech.js";
import { timeLeft } from "../../media/MediaJob.js";
import { elevenLabsFormat } from "../elevenlabs/Speech.js";
import { FalQueue } from "./Queue.js";

export const DEFAULT_FAL_SPEECH_MODEL = "fal-ai/elevenlabs/tts/eleven-v3";

interface FalSpeechOutput {
  audio?: { url?: string; content_type?: string };
  timestamps?: unknown;
}

/** Text to speech on fal. The options follow ElevenLabs' models; others mostly share them. */
export class FalSpeech {
  constructor(private readonly queue: FalQueue) {}

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model!;
    const { signal } = request;
    signal?.throwIfAborted();
    const isElevenLabs = model.includes("elevenlabs");
    warnIgnored(
      "fal",
      request,
      isElevenLabs ? ["instructions"] : ["instructions", "format", "timestamps"]
    );
    const timeoutMs = request.requestTimeout ?? DEFAULT_SPEECH_TIMEOUT_MS;
    const deadline = Date.now() + timeoutMs;
    const format =
      isElevenLabs && request.format !== undefined ? elevenLabsFormat(request.format) : undefined;

    const { requestId, data } = await this.queue.run<FalSpeechOutput>(
      model,
      definedOnly({
        text: request.input,
        voice: request.voice,
        speed: request.speed,
        [isElevenLabs ? "language_code" : "language"]: request.language,
        output_format: format,
        timestamps: isElevenLabs && request.timestamps ? true : undefined,
        ...request.providerOptions
      }),
      { timeoutMs, headers: request.headers }
    );

    const url = data.audio?.url;
    if (!url) throw new APIError("fal returned no audio", 200, data, "fal", model);
    return speechResponse("fal", request, {
      data: await this.download(url, timeLeft(deadline), signal),
      url,
      mime_type: data.audio?.content_type ?? speechMimeType(format?.split("_")[0] ?? "mp3"),
      voice: request.voice,
      metadata: definedOnly({ request_id: requestId, timestamps: data.timestamps ?? undefined })
    });
  }

  /**
   * The audio's bytes, fetched without the API key: the link is not on the API's host. The audio is
   * already made and charged, so a failed download leaves the caller the link instead of an error.
   */
  private async download(
    url: string,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<string | undefined> {
    try {
      const response = await fetchWithTimeout(url, { signal }, timeoutMs);
      if (!response.ok) throw new Error(`status ${response.status}`);
      return Buffer.from(await response.arrayBuffer()).toString("base64");
    } catch (error) {
      if (signal?.aborted) throw error;
      logger.warn(`[fal] Could not download the audio, returning its link: ${error}`);
      return undefined;
    }
  }
}
