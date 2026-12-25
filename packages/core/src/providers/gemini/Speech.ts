import { APIError, UnsupportedFeatureError } from "../../errors/index.js";
import { SpeechRequest, SpeechResponse } from "../Provider.js";
import { MediaJobError } from "../../media/MediaJob.js";
import { DEFAULT_SPEECH_TIMEOUT_MS, speechResponse, warnIgnored } from "../../media/speech.js";
import { GeminiMediaClient } from "./MediaClient.js";
import { GoogleInteractions } from "./Interactions.js";

export const DEFAULT_GEMINI_VOICE = "Kore";

const FORMATS: Record<string, string> = {
  wav: "wav",
  pcm: "l16",
  ulaw: "mulaw",
  mulaw: "mulaw",
  alaw: "alaw"
};

/** Google's name for a format, such as l16 for pcm. It makes no compressed audio. */
export function googleSpeechFormat(format: string, provider: string): string {
  const name = FORMATS[format];
  if (!name) {
    throw new UnsupportedFeatureError(provider, `${format} speech; use wav, pcm, mulaw or alaw`);
  }
  return name;
}

/** Gemini TTS on the Gemini API, through the interactions API. */
export class GeminiSpeech {
  private readonly interactions: GoogleInteractions;

  constructor(private readonly client: GeminiMediaClient) {
    this.interactions = new GoogleInteractions(client);
  }

  async execute(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model!;
    const voice = request.voice ?? DEFAULT_GEMINI_VOICE;
    const format = googleSpeechFormat(request.format ?? "wav", "Gemini");
    // The language is recognised from the text.
    warnIgnored("Gemini", request, ["speed", "language", "timestamps"]);
    const timeoutMs = request.requestTimeout ?? DEFAULT_SPEECH_TIMEOUT_MS;

    const done = await this.interactions.run(
      this.client.url("interactions"),
      {
        model: model.replace(/^models\//, ""),
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: request.input,
                ...(request.instructions
                  ? { annotations: [{ type: "speech_metadata", style: request.instructions }] }
                  : {})
              }
            ]
          }
        ],
        response_format: { type: "audio", mime_type: `audio/${format}` },
        generation_config: { speech_config: [{ voice }] },
        ...request.providerOptions
      },
      {
        model,
        label: "Gemini speech",
        deadline: Date.now() + timeoutMs,
        timeoutMs,
        pollIntervalMs: 1000,
        signal: request.signal,
        headers: request.headers
      }
    );

    const audio = GoogleInteractions.outputs(done).find(
      (part) => part.type === "audio" && part.data
    );
    if (!audio?.data) {
      throw new MediaJobError(
        `Gemini returned no speech for ${model}`,
        "gemini",
        model,
        done.id,
        "no_output",
        done
      );
    }
    const usage = done.usage ?? {};
    return speechResponse(
      "gemini",
      request,
      {
        data: audio.data,
        mime_type: audio.mime_type ?? `audio/${format}`,
        voice,
        metadata: { interactionId: done.id }
      },
      {
        input_tokens: count(usage.total_input_tokens ?? usage.input_tokens),
        output_tokens: count(usage.total_output_tokens ?? usage.output_tokens)
      }
    );
  }
}

interface GenerateSpeechResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/** Gemini TTS on Vertex AI, through generateContent. */
export async function speakWithVertex(
  send: (body: Record<string, unknown>, timeoutMs: number) => Promise<GenerateSpeechResponse>,
  request: SpeechRequest
): Promise<SpeechResponse> {
  const voice = request.voice ?? DEFAULT_GEMINI_VOICE;
  const format = request.format && googleSpeechFormat(request.format, "Vertex AI");
  warnIgnored("Vertex AI", request, ["speed", "language", "timestamps"]);

  const json = await send(
    {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: request.input,
              ...(request.instructions ? { speechMetadata: { style: request.instructions } } : {})
            }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { voice } },
        ...(format
          ? { responseFormat: [{ audio: { mimeType: `AUDIO_${format.toUpperCase()}` } }] }
          : {}),
        ...request.providerOptions
      }
    },
    request.requestTimeout ?? DEFAULT_SPEECH_TIMEOUT_MS
  );

  const candidate = json.candidates?.[0];
  const audio = candidate?.content?.parts?.find((part) => part.inlineData?.data)?.inlineData;
  if (!audio?.data) {
    // A blocked text comes back as 200 with no audio.
    const reason =
      json.promptFeedback?.blockReason ?? candidate?.finishReason ?? "no audio in the reply";
    throw new APIError(`Gemini returned no speech (${reason})`, 200, json, "vertex", request.model);
  }
  return speechResponse(
    "vertex",
    request,
    { data: audio.data, mime_type: audio.mimeType ?? "audio/wav", voice },
    {
      input_tokens: json.usageMetadata?.promptTokenCount,
      output_tokens: json.usageMetadata?.candidatesTokenCount
    }
  );
}

function count(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}
