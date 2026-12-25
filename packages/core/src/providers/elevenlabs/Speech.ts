import { APIError, ConfigurationError } from "../../errors/index.js";
import { SpeechRequest, SpeechResponse } from "../Provider.js";
import {
  characterTimes,
  definedOnly,
  postSpeech,
  readAudio,
  speechMimeType,
  speechResponse,
  warnIgnored
} from "../../media/speech.js";
import { handleElevenLabsError } from "./Errors.js";

export const DEFAULT_ELEVENLABS_SPEECH_MODEL = "eleven_v4";
/** "George", the voice in ElevenLabs' own examples */
export const DEFAULT_ELEVENLABS_VOICE = "JBFqnCBsd6RMkjVDRZzb";

/** Formats every plan can use; pass a full name such as "wav_44100" for another one. */
const OUTPUT_FORMATS: Record<string, string> = {
  mp3: "mp3_44100_128",
  opus: "opus_48000_128",
  pcm: "pcm_24000",
  wav: "wav_24000",
  ulaw: "ulaw_8000",
  mulaw: "ulaw_8000",
  alaw: "alaw_8000"
};

export function elevenLabsFormat(format = "mp3"): string {
  return OUTPUT_FORMATS[format] ?? format;
}

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

interface TimedSpeech {
  audio_base64?: string;
  alignment?: Alignment | null;
}

/** POST /v1/text-to-speech/{voice}, or its with-timestamps form when timings are asked for. */
export class ElevenLabsSpeech {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    const voice = request.voice ?? DEFAULT_ELEVENLABS_VOICE;
    if (!/^[A-Za-z0-9_-]+$/.test(voice)) {
      throw new ConfigurationError(
        `ElevenLabs voices are ids such as ${DEFAULT_ELEVENLABS_VOICE}, got ${JSON.stringify(voice)}`
      );
    }
    warnIgnored("ElevenLabs", request, ["instructions"]);

    const { voice_settings: extraSettings, ...extra } = request.providerOptions ?? {};
    const settings = definedOnly({ speed: request.speed, ...(extraSettings as object) });
    const format = elevenLabsFormat(request.format);
    const container = format.split("_")[0]!;
    const path = `/v1/text-to-speech/${voice}${request.timestamps ? "/with-timestamps" : ""}`;

    const response = await postSpeech({
      label: "ElevenLabs",
      url: `${this.baseUrl.replace(/\/+$/, "")}${path}?output_format=${encodeURIComponent(format)}`,
      headers: { "xi-api-key": this.apiKey },
      body: {
        text: request.input,
        model_id: request.model,
        language_code: request.language,
        voice_settings: Object.keys(settings).length ? settings : undefined,
        ...extra
      },
      request,
      onError: handleElevenLabsError
    });

    const credits = Number(response.headers.get("character-cost") ?? NaN);
    const metadata = definedOnly({
      requestId: response.headers.get("request-id") ?? undefined,
      // Credits taken from the plan, which can differ from the characters sent
      characterCost: Number.isFinite(credits) ? credits : undefined
    });

    if (!request.timestamps) {
      const audio = await readAudio(response, container);
      return speechResponse("elevenlabs", request, { ...audio, voice, metadata });
    }

    const json = (await response.json()) as TimedSpeech;
    if (!json.audio_base64) {
      throw new APIError("ElevenLabs returned no audio", 200, json, "elevenlabs", request.model);
    }
    const times = json.alignment;
    return speechResponse(
      "elevenlabs",
      request,
      {
        data: json.audio_base64,
        mime_type: speechMimeType(container),
        voice,
        timestamps:
          times &&
          characterTimes(
            times.characters,
            times.character_start_times_seconds,
            times.character_end_times_seconds,
            request.timestamps
          ),
        metadata
      } as SpeechResponse,
      { seconds: times?.character_end_times_seconds.at(-1) }
    );
  }
}
