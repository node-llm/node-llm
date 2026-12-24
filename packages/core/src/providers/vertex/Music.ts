import { APIError } from "../../errors/index.js";
import { MusicRequest, MusicResponse } from "../Provider.js";
import { withMediaCost } from "../../media/MediaCost.js";
import { MediaJobError } from "../../media/MediaJob.js";
import { VertexClient } from "./VertexClient.js";
import { GoogleInteractions } from "../gemini/Interactions.js";

interface LyriaPredictResponse {
  predictions?: Array<{ audioContent?: string; bytesBase64Encoded?: string; mimeType?: string }>;
}

const DEFAULT_MUSIC_TIMEOUT_MS = 5 * 60 * 1000;
/** Lyria 2 returns about 30 seconds of audio per track */
const LYRIA_2_SECONDS = 30;

/**
 * Lyria on Vertex AI. Lyria 2 (lyria-002) is a regional predict call that returns instrumental
 * WAV tracks; Lyria 3 models (lyria-3-*) use the global interactions API and return MP3.
 */
export class VertexLyria {
  private readonly interactions: GoogleInteractions;

  constructor(
    private readonly client: VertexClient,
    private readonly region: () => string,
    private readonly location: () => string = () => "global"
  ) {
    this.interactions = new GoogleInteractions(client);
  }

  async execute(request: MusicRequest & { location?: string }): Promise<MusicResponse> {
    const model = request.model!;
    return model.startsWith("lyria-3")
      ? this.interaction(model, request)
      : this.predict(model, request);
  }

  private async predict(
    model: string,
    request: MusicRequest & { location?: string }
  ): Promise<MusicResponse> {
    const instance: Record<string, unknown> = { prompt: request.prompt };
    if (request.negativePrompt) instance.negative_prompt = request.negativePrompt;
    if (request.seed !== undefined) instance.seed = request.seed;
    // Lyria 2 refuses seed and sample_count together.
    const parameters: Record<string, unknown> = {
      ...(request.seed === undefined && request.n ? { sample_count: request.n } : {}),
      ...request.providerOptions
    };

    const json = await this.client.send<LyriaPredictResponse>(
      "POST",
      this.client.modelUrl(request.location ?? this.region(), model, "predict"),
      { instances: [instance], parameters },
      {
        model,
        timeoutMs: request.requestTimeout ?? DEFAULT_MUSIC_TIMEOUT_MS,
        signal: request.signal,
        headers: request.headers
      }
    );

    const tracks = json.predictions ?? [];
    const first = tracks[0];
    const data = first?.audioContent ?? first?.bytesBase64Encoded;
    if (!data) throw new APIError("Lyria returned no audio", 200, json, "vertex", model);

    return {
      data,
      mime_type: first?.mimeType ?? "audio/wav",
      metadata: {
        tracks: tracks.map((track) => ({
          data: track.audioContent ?? track.bytesBase64Encoded,
          mimeType: track.mimeType
        }))
      },
      usage: withMediaCost({
        provider: "vertex",
        model,
        count: tracks.length,
        seconds: LYRIA_2_SECONDS * tracks.length
      })
    };
  }

  private async interaction(
    model: string,
    request: MusicRequest & { location?: string }
  ): Promise<MusicResponse> {
    const timeoutMs = request.requestTimeout ?? DEFAULT_MUSIC_TIMEOUT_MS;
    const body = {
      model,
      input: [{ type: "user_input", content: [{ type: "text", text: request.prompt }] }],
      ...request.providerOptions
    };
    const url = this.client.projectUrl(request.location ?? this.location(), "interactions", "v1");
    const done = await this.interactions.run(url, body, {
      model,
      label: "Lyria",
      deadline: Date.now() + timeoutMs,
      timeoutMs,
      pollIntervalMs: 5000,
      signal: request.signal,
      headers: request.headers
    });

    const outputs = GoogleInteractions.outputs(done);
    const audio = outputs.find((part) => part.type === "audio" && (part.data || part.uri));
    if (!audio) {
      throw new MediaJobError(
        `Lyria returned no audio for ${model}`,
        "vertex",
        model,
        done.id,
        "no_output",
        done
      );
    }
    const text = outputs
      .filter((part) => part.type === "text" && part.text)
      .map((part) => part.text);

    return {
      data: audio.data,
      url: audio.uri,
      mime_type: audio.mime_type ?? "audio/mpeg",
      metadata: { interactionId: done.id, text },
      usage: withMediaCost({ provider: "vertex", model, count: 1 })
    };
  }
}
