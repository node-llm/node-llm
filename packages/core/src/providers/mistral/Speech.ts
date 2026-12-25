import { APIError, ConfigurationError } from "../../errors/index.js";
import { SpeechRequest, SpeechResponse } from "../Provider.js";
import { postSpeech, speechMimeType, speechResponse, warnIgnored } from "../../media/speech.js";
import { handleMistralError } from "./Errors.js";

export const DEFAULT_MISTRAL_SPEECH_MODEL = "voxtral-mini-tts-3-0";

/** Voxtral's POST /audio/speech, which returns the audio as base64 in JSON. */
export class MistralSpeech {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    // Each voice speaks one language, so none of them suits every text.
    if (!request.voice && !request.providerOptions?.ref_audio) {
      throw new ConfigurationError(
        'Mistral speech needs a voice, such as { voice: "gb_jane_neutral" }, or a recording in providerOptions.ref_audio.'
      );
    }
    warnIgnored("Mistral", request, ["instructions", "speed", "timestamps"]);
    const format = request.format ?? "mp3";

    const response = await postSpeech({
      label: "Mistral",
      url: `${this.baseUrl.replace(/\/+$/, "")}/audio/speech`,
      headers: { Authorization: `Bearer ${this.apiKey}` },
      body: {
        model: request.model,
        input: request.input,
        voice_id: request.voice,
        language: request.language,
        response_format: format,
        ...request.providerOptions
      },
      request,
      onError: handleMistralError
    });

    const json = (await response.json()) as { audio_data?: string };
    if (!json.audio_data) {
      throw new APIError("Mistral returned no audio", 200, json, "mistral", request.model);
    }
    return speechResponse("mistral", request, {
      data: json.audio_data,
      mime_type: speechMimeType(format),
      voice: request.voice
    });
  }
}
