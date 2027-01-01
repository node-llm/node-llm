import {
  Provider,
  ChatChunk,
  ChatRequest,
  ChatResponse,
  ImageRequest,
  ImageResponse,
  VideoRequest,
  VideoResponse,
  MusicRequest,
  MusicResponse,
  SpeechRequest,
  SpeechResponse
} from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { ConfigurationError } from "../../errors/index.js";
import { MediaRetryOptions } from "../../media/MediaRetry.js";
import { ConcurrencyLimit } from "../../media/ConcurrencyLimit.js";
import { sharedLimit } from "../../media/sharedLimit.js";
import { VertexAuth, VertexCredentials } from "./Auth.js";
import { VertexClient, vertexBaseUrl } from "./VertexClient.js";
import { VertexChat } from "./Chat.js";
import { VertexImage } from "./Image.js";
import { VertexVeo } from "./Video.js";
import { GeminiOmni } from "../gemini/Omni.js";
import { speakWithVertex } from "../gemini/Speech.js";
import { VertexLyria } from "./Music.js";
import {
  VertexCapabilities,
  DEFAULT_VERTEX_MODELS,
  vertexChatCapabilities
} from "./Capabilities.js";

export interface VertexProviderOptions {
  /** A service-account key (JSON text, object or file path), `{ accessToken }` or `{ apiKey }` */
  credentials: VertexCredentials;
  /** Google Cloud project; the key's project_id by default */
  project?: string;
  /** Location for chat and Gemini models (Nano Banana, Omni), "global" by default */
  location?: string;
  /** Region for models served only in regions (Mistral, Veo, Lyria, Imagen), "us-central1" by default */
  region?: string;
  /** How many media jobs may run at once for this project; 1 runs them one at a time */
  maxConcurrency?: number;
  /** Retries of rate limits (429) and server errors (5xx) on every call */
  retry?: MediaRetryOptions;
  /** Endpoint for a location, for tests or a private endpoint */
  baseUrlFor?: (location: string) => string;
}

/**
 * Google Vertex AI, signed in as a service account: chat with Gemini, Claude, Mistral and partner
 * models, Gemini image models (Nano Banana) and Imagen with paint(), Veo and Gemini Omni with
 * generateVideo(), Lyria with generateMusic(), and Gemini TTS with speak(). Use it to bill Google
 * Cloud rather than an AI Studio key.
 */
export class VertexProvider extends BaseProvider implements Provider {
  private readonly client: VertexClient;
  private readonly limit?: ConcurrencyLimit;
  private readonly chatHandler: VertexChat;
  private readonly imageHandler: VertexImage;
  private readonly veoHandler: VertexVeo;
  private readonly omniHandler: GeminiOmni;
  private readonly musicHandler: VertexLyria;
  private readonly location: string;
  private readonly region: string;

  public capabilities = {
    ...this.defaultCapabilities(),
    ...vertexChatCapabilities,
    supportsImageGeneration: (model: string) => VertexCapabilities.supportsImageGeneration(model),
    supportsVideoGeneration: (model: string) => VertexCapabilities.supportsVideoGeneration(model),
    supportsMusicGeneration: (model: string) => VertexCapabilities.supportsMusicGeneration(model),
    supportsSpeech: (model: string) => VertexCapabilities.supportsSpeech(model)
  };

  constructor(options: VertexProviderOptions) {
    super();
    const auth = new VertexAuth(options.credentials, { retry: options.retry });
    const project = options.project ?? auth.projectId;
    if (!project) {
      throw new ConfigurationError(
        "Vertex AI needs a Google Cloud project: set vertexProject (or GOOGLE_CLOUD_PROJECT), or use a key file that has project_id."
      );
    }
    this.location = options.location ?? "global";
    this.region = options.region ?? "us-central1";
    this.client = new VertexClient(
      auth,
      project,
      options.retry,
      options.baseUrlFor ?? vertexBaseUrl
    );
    this.limit = sharedLimit(`vertex:${project}`, options.maxConcurrency);
    this.chatHandler = new VertexChat(this.client, this.location, this.region);
    this.imageHandler = new VertexImage(
      this.client,
      () => this.location,
      () => this.region
    );
    this.veoHandler = new VertexVeo(this.client, () => this.region);
    this.omniHandler = new GeminiOmni(this.client, (request) =>
      this.client.projectUrl(
        (request.location as string | undefined) ?? this.location,
        "interactions",
        "v1beta1"
      )
    );
    this.musicHandler = new VertexLyria(
      this.client,
      () => this.region,
      () => this.location
    );
  }

  public get id(): string {
    return "vertex";
  }

  public apiBase(): string {
    return vertexBaseUrl(this.location);
  }

  public headers(): Record<string, string> {
    return { "Content-Type": "application/json" };
  }

  protected providerName(): string {
    return "vertex";
  }

  public override defaultModel(feature?: string): string {
    if (feature === "video") return DEFAULT_VERTEX_MODELS.video;
    if (feature === "music") return DEFAULT_VERTEX_MODELS.music;
    if (feature === "speech") return DEFAULT_VERTEX_MODELS.speech;
    if (feature === "chat") return DEFAULT_VERTEX_MODELS.chat;
    return DEFAULT_VERTEX_MODELS.image;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    return this.chatHandler.execute(request);
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    yield* this.chatHandler.stream(request);
  }

  async countTokens(request: ChatRequest): Promise<{ input_tokens: number }> {
    return this.chatHandler.countTokens(request);
  }

  async paint(request: ImageRequest): Promise<ImageResponse> {
    return this.limited(() => this.imageHandler.execute(request), request.signal);
  }

  async generateVideo(request: VideoRequest): Promise<VideoResponse> {
    const model = request.model ?? DEFAULT_VERTEX_MODELS.video;
    const handler = VertexCapabilities.isOmni(model) ? this.omniHandler : this.veoHandler;
    return this.limited(() => handler.execute({ ...request, model }), request.signal);
  }

  async generateMusic(request: MusicRequest): Promise<MusicResponse> {
    const model = request.model ?? DEFAULT_VERTEX_MODELS.music;
    return this.limited(() => this.musicHandler.execute({ ...request, model }), request.signal);
  }

  async speak(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model ?? DEFAULT_VERTEX_MODELS.speech;
    const location = (request.location as string | undefined) ?? this.location;
    const { signal, headers } = request;
    return this.limited(
      () =>
        speakWithVertex(
          (body, timeoutMs) =>
            this.client.send(
              "POST",
              this.client.modelUrl(location, model, "generateContent"),
              body,
              { model, timeoutMs, signal, headers }
            ),
          { ...request, model }
        ),
      signal
    );
  }

  private limited<T>(job: () => Promise<T>, signal: unknown): Promise<T> {
    if (!this.limit) return job();
    return this.limit.run(job, signal instanceof AbortSignal ? signal : undefined);
  }
}
