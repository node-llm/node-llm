import {
  Provider,
  ChatRequest,
  ChatResponse,
  ModelInfo,
  ChatChunk,
  ImageRequest,
  ImageResponse,
  VideoRequest,
  VideoResponse,
  MusicRequest,
  MusicResponse,
  SpeechRequest,
  SpeechResponse,
  TranscriptionRequest,
  TranscriptionResponse,
  EmbeddingRequest,
  EmbeddingResponse
} from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_GEMINI_BASE_URL } from "../../constants.js";
import { Capabilities } from "./Capabilities.js";
import { GeminiChat } from "./Chat.js";
import { GeminiStreaming } from "./Streaming.js";
import { GeminiModels } from "./Models.js";
import { GeminiImage } from "./Image.js";
import { DEFAULT_GEMINI_EMBEDDING_MODEL, GeminiEmbeddings } from "./Embeddings.js";
import { DEFAULT_GEMINI_TRANSCRIPTION_MODEL, GeminiTranscription } from "./Transcription.js";
import { GeminiMediaClient } from "./MediaClient.js";
import { DEFAULT_GEMINI_MEDIA_MODELS, GeminiMediaCapabilities } from "./MediaCapabilities.js";
import { GeminiOmni } from "./Omni.js";
import { GeminiLyria } from "./Music.js";
import { GeminiSpeech } from "./Speech.js";
import { ConcurrencyLimit } from "../../media/ConcurrencyLimit.js";
import { MediaRetryOptions } from "../../media/MediaRetry.js";
import { mediaAccount, sharedLimit } from "../../media/sharedLimit.js";

export interface GeminiProviderOptions {
  apiKey: string;
  baseUrl?: string;
  /** Videos and tracks that may run at once; no limit by default */
  maxConcurrency?: number;
  /** Retries of rate limits and server errors in video and music requests */
  retry?: MediaRetryOptions;
}

export class GeminiProvider extends BaseProvider implements Provider {
  private readonly baseUrl: string;
  private readonly chatHandler: GeminiChat;
  private readonly streamingHandler: GeminiStreaming;
  private readonly modelsHandler: GeminiModels;
  private readonly imageHandler: GeminiImage;
  private readonly embeddingHandler: GeminiEmbeddings;
  private readonly transcriptionHandler: GeminiTranscription;
  private readonly videoHandler: GeminiOmni;
  private readonly musicHandler: GeminiLyria;
  private readonly speechHandler: GeminiSpeech;
  private readonly limit?: ConcurrencyLimit;

  public readonly singleCallImages = true;

  public capabilities = {
    supportsVision: (model: string) => Capabilities.supportsVision(model),
    supportsTools: (model: string) => Capabilities.supportsTools(model),
    supportsStructuredOutput: (model: string) => Capabilities.supportsStructuredOutput(model),
    supportsEmbeddings: (model: string) => Capabilities.supportsEmbeddings(model),
    supportsImageGeneration: (model: string) => Capabilities.supportsImageGeneration(model),
    supportsVideoGeneration: (model: string) =>
      GeminiMediaCapabilities.supportsVideoGeneration(model),
    supportsMusicGeneration: (model: string) =>
      GeminiMediaCapabilities.supportsMusicGeneration(model),
    supportsSpeech: (model: string) => GeminiMediaCapabilities.supportsSpeech(model),
    supportsTranscription: (model: string) => Capabilities.supportsTranscription(model),
    supportsModeration: (model: string) => Capabilities.supportsModeration(model),
    supportsReasoning: (_model: string) => false,
    supportsDeveloperRole: (_model: string) => true,
    supportsTemperature: (model: string) => Capabilities.supportsTemperature(model),
    supportsWebSearch: (model: string) => Capabilities.supportsWebSearch(model),
    getContextWindow: (model: string) => Capabilities.getContextWindow(model)
  };

  constructor(private readonly options: GeminiProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_GEMINI_BASE_URL;
    this.chatHandler = new GeminiChat(this.baseUrl, options.apiKey);
    this.streamingHandler = new GeminiStreaming(this.baseUrl, options.apiKey);
    this.modelsHandler = new GeminiModels(this.baseUrl, options.apiKey);
    this.imageHandler = new GeminiImage(this.baseUrl, options.apiKey);
    this.embeddingHandler = new GeminiEmbeddings(this.baseUrl, options.apiKey);
    this.transcriptionHandler = new GeminiTranscription(this.baseUrl, options.apiKey);
    const media = new GeminiMediaClient(this.baseUrl, options.apiKey, options.retry);
    this.videoHandler = new GeminiOmni(media, () => media.url("interactions"));
    this.musicHandler = new GeminiLyria(media);
    this.speechHandler = new GeminiSpeech(media);
    this.limit = sharedLimit(mediaAccount("gemini"), options.maxConcurrency);
  }

  public apiBase(): string {
    return this.baseUrl;
  }

  public headers(): Record<string, string> {
    return {
      "Content-Type": "application/json"
    };
  }

  protected providerName(): string {
    return "Gemini";
  }

  public override defaultModel(feature?: string): string {
    if (feature === "image" || feature === "video" || feature === "music" || feature === "speech") {
      return DEFAULT_GEMINI_MEDIA_MODELS[feature];
    }
    if (feature === "embedding") return DEFAULT_GEMINI_EMBEDDING_MODEL;
    if (feature === "transcription") return DEFAULT_GEMINI_TRANSCRIPTION_MODEL;
    return "gemini-3.8-flash";
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    return this.chatHandler.execute(request);
  }

  async countTokens(request: ChatRequest): Promise<{ input_tokens: number }> {
    return this.chatHandler.countTokens(request);
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    yield* this.streamingHandler.execute(request);
  }

  async listModels(): Promise<ModelInfo[]> {
    return this.modelsHandler.execute();
  }

  async paint(request: ImageRequest): Promise<ImageResponse> {
    return this.imageHandler.execute(request);
  }

  async speak(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model ?? DEFAULT_GEMINI_MEDIA_MODELS.speech;
    const job = () => this.speechHandler.execute({ ...request, model });
    return this.limit ? this.limit.run(job, request.signal) : job();
  }

  async generateVideo(request: VideoRequest): Promise<VideoResponse> {
    const model = request.model ?? DEFAULT_GEMINI_MEDIA_MODELS.video;
    const job = () => this.videoHandler.execute({ ...request, model });
    return this.limit ? this.limit.run(job, request.signal) : job();
  }

  async generateMusic(request: MusicRequest): Promise<MusicResponse> {
    const model = request.model ?? DEFAULT_GEMINI_MEDIA_MODELS.music;
    const job = () => this.musicHandler.execute({ ...request, model });
    return this.limit ? this.limit.run(job, request.signal) : job();
  }

  async embed(request: EmbeddingRequest): Promise<EmbeddingResponse> {
    return this.embeddingHandler.execute(request);
  }

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    return this.transcriptionHandler.execute(request);
  }

  // Moderation is not supported - will use BaseProvider's default implementation
}
