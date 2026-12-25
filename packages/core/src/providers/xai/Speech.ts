import { APIError } from "../../errors/index.js";
import { SpeechRequest, SpeechResponse } from "../Provider.js";
import {
  characterTimes,
  postSpeech,
  readAudio,
  speechMimeType,
  speechResponse,
  warnIgnored
} from "../../media/speech.js";
import { handleXAIError } from "./Errors.js";

/** The endpoint takes no model: this names it in usage and prices, as OpenRouter does. */
export const DEFAULT_XAI_SPEECH_MODEL = "grok-voice-tts-1.0";
const DEFAULT_VOICE = "eve";

interface TimedSpeech {
  audio?: string;
  content_type?: string;
  duration?: number;
  audio_timestamps?: { graph_chars?: string[]; graph_times?: Array<[number, number]> };
}

/** xAI's POST /tts. */
export class XAISpeech {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    warnIgnored("xAI", request, ["instructions"]);
    const voice = request.voice ?? DEFAULT_VOICE;
    const codec = request.format === "ulaw" ? "mulaw" : request.format;

    const response = await postSpeech({
      label: "xAI",
      url: `${this.baseUrl.replace(/\/+$/, "")}/tts`,
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: {
        text: request.input,
        voice_id: voice,
        language: request.language ?? "auto",
        output_format: codec && { codec },
        speed: request.speed,
        with_timestamps: request.timestamps ? true : undefined,
        ...request.providerOptions
      },
      request,
      onError: handleXAIError
    });

    const format = codec ?? "mp3";
    if (!response.headers.get("content-type")?.includes("application/json")) {
      return speechResponse("xai", request, { ...(await readAudio(response, format)), voice });
    }

    const json = (await response.json()) as TimedSpeech;
    if (!json.audio) {
      throw new APIError("xAI returned no audio", 200, json, "xai", request.model);
    }
    const { graph_chars: characters, graph_times: times } = json.audio_timestamps ?? {};
    return speechResponse(
      "xai",
      request,
      {
        data: json.audio,
        mime_type: json.content_type ?? speechMimeType(format),
        voice,
        timestamps:
          characters && times
            ? characterTimes(
                characters,
                times.map(([start]) => start),
                times.map(([, end]) => end),
                request.timestamps ?? "character"
              )
            : undefined
      },
      { seconds: json.duration }
    );
  }
}
