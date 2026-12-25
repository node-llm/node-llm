import { APIError } from "../../errors/index.js";
import { SpeechRequest, SpeechResponse, SpeechTimestamp } from "../Provider.js";
import {
  definedOnly,
  postSpeech,
  readAudio,
  speechMimeType,
  speechResponse,
  warnIgnored
} from "../../media/speech.js";
import { handleOpenAIError } from "./Errors.js";
import { buildUrl } from "./utils.js";

export interface OpenAISpeechDialect {
  /** The provider named in errors, logs and usage */
  provider: string;
  /** Sent when no voice is given; leave out where the model picks one */
  defaultVoice?: string;
  /** The format of the audio when none is asked for */
  defaultFormat: string;
  /** Options the server has no field for */
  ignores: Array<"instructions" | "language" | "timestamps" | "speed">;
}

interface TimedSpeech {
  audio?: string;
  media_type?: string;
  words?: SpeechTimestamp[];
  characters?: SpeechTimestamp[];
  usage?: { cost?: number | string };
}

/** POST /audio/speech, on OpenAI and on servers that speak its API (OpenRouter, Ollama). */
export class OpenAISpeech {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly dialect: OpenAISpeechDialect
  ) {}

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    const { provider, defaultVoice, defaultFormat, ignores } = this.dialect;
    warnIgnored(provider, request, ignores);
    const send = <T>(name: (typeof ignores)[number], value: T) =>
      ignores.includes(name) ? undefined : value;
    const voice = request.voice ?? defaultVoice;
    const format = request.format ?? defaultFormat;
    const timestamps = send("timestamps", request.timestamps);

    const response = await postSpeech({
      label: provider,
      url: buildUrl(this.baseUrl.replace(/\/+$/, ""), "/audio/speech"),
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: {
        model: request.model,
        input: request.input,
        voice,
        response_format: format,
        speed: send("speed", request.speed),
        instructions: send("instructions", request.instructions),
        timestamp_granularities: timestamps && [timestamps],
        ...request.providerOptions
      },
      request,
      onError: handleOpenAIError
    });

    const metadata = definedOnly({
      generationId: response.headers.get("x-generation-id") ?? undefined
    });
    if (response.headers.get("content-type")?.includes("application/json")) {
      return this.timed(request, voice, format, metadata, (await response.json()) as TimedSpeech);
    }
    return speechResponse(provider, request, {
      ...(await readAudio(response, format)),
      voice,
      metadata
    });
  }

  private timed(
    request: SpeechRequest,
    voice: string | undefined,
    format: string,
    metadata: Record<string, unknown>,
    json: TimedSpeech
  ): SpeechResponse {
    const { provider } = this.dialect;
    if (!json.audio) {
      throw new APIError(`${provider} returned no audio`, 200, json, provider, request.model);
    }
    const timestamps = json.words ?? json.characters;
    const cost = json.usage?.cost === undefined ? undefined : Number(json.usage.cost);
    return speechResponse(
      provider,
      request,
      {
        data: json.audio,
        mime_type: json.media_type ?? speechMimeType(format),
        voice,
        timestamps,
        metadata
      },
      { seconds: timestamps?.at(-1)?.end, cost: Number.isFinite(cost) ? cost : undefined }
    );
  }
}
