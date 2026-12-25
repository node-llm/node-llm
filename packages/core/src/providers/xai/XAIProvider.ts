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
  SpeechRequest,
  SpeechResponse
} from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_XAI_BASE_URL } from "../../constants.js";
import { XAIChat } from "./Chat.js";
import { XAIModels } from "./Models.js";
import { XAIStreaming } from "./Streaming.js";
import { Capabilities } from "./Capabilities.js";
import { XAIImage } from "./Image.js";
import { DEFAULT_XAI_VIDEO_MODEL, XAIVideo } from "./Video.js";
import { DEFAULT_XAI_SPEECH_MODEL, XAISpeech } from "./Speech.js";
import { ConcurrencyLimit } from "../../media/ConcurrencyLimit.js";
import { MediaRetryOptions } from "../../media/MediaRetry.js";
import { mediaAccount, sharedLimit } from "../../media/sharedLimit.js";

export interface XAIProviderOptions {
  apiKey: string;
  baseUrl?: string;
  /** Videos that may run at once; no limit by default */
  maxConcurrency?: number;
  /** Retries of rate limits and server errors in video requests */
  retry?: MediaRetryOptions;
}

export class XAIProvider extends BaseProvider implements Provider {
  private readonly baseUrl: string;
  private readonly chatHandler: XAIChat;
  private readonly streamingHandler: XAIStreaming;
  private readonly modelsHandler: XAIModels;
  private readonly imageHandler: XAIImage;
  private readonly videoHandler: XAIVideo;
  private readonly speechHandler: XAISpeech;
  private readonly limit?: ConcurrencyLimit;

  public readonly singleCallImages = true;
  public readonly singleCallSpeech = true;

  public capabilities = {
    supportsVision: (model: string) => Capabilities.supportsVision(model),
    supportsTools: (model: string) => Capabilities.supportsTools(model),
    supportsStructuredOutput: (model: string) => Capabilities.supportsStructuredOutput(model),
    supportsEmbeddings: (model: string) => Capabilities.supportsEmbeddings(model),
    supportsImageGeneration: (model: string) => Capabilities.supportsImageGeneration(model),
    supportsVideoGeneration: (model: string) => Capabilities.supportsVideoGeneration(model),
    supportsSpeech: (model: string) => /tts/.test(model),
    supportsTranscription: (model: string) => Capabilities.supportsTranscription(model),
    supportsModeration: (model: string) => Capabilities.supportsModeration(model),
    supportsReasoning: (model: string) => Capabilities.supportsReasoning(model),
    supportsDeveloperRole: (_model: string) => false,
    supportsTemperature: (model: string) => Capabilities.supportsTemperature(model),
    getContextWindow: (model: string) => Capabilities.getContextWindow(model)
  };

  constructor(private readonly options: XAIProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_XAI_BASE_URL;
    this.chatHandler = new XAIChat(this.baseUrl, options.apiKey);
    this.streamingHandler = new XAIStreaming(this.baseUrl, options.apiKey);
    this.modelsHandler = new XAIModels(this.baseUrl, options.apiKey);
    this.imageHandler = new XAIImage(this.baseUrl, options.apiKey);
    this.videoHandler = new XAIVideo(this.baseUrl, options.apiKey, options.retry);
    this.speechHandler = new XAISpeech(this.baseUrl, options.apiKey);
    this.limit = sharedLimit(mediaAccount("xai"), options.maxConcurrency);
  }

  public get id(): string {
    return "xai";
  }

  public apiBase(): string {
    return this.baseUrl;
  }

  public headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.options.apiKey}`,
      "Content-Type": "application/json"
    };
  }

  protected providerName(): string {
    return "xAI";
  }

  public override defaultModel(feature?: string): string {
    if (feature === "image") return "grok-imagine-image";
    if (feature === "video") return DEFAULT_XAI_VIDEO_MODEL;
    if (feature === "speech") return DEFAULT_XAI_SPEECH_MODEL;
    return "grok-2";
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    return this.chatHandler.execute(request);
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
    const model = request.model ?? DEFAULT_XAI_SPEECH_MODEL;
    return this.speechHandler.execute({ ...request, model });
  }

  async generateVideo(request: VideoRequest): Promise<VideoResponse> {
    const job = () => this.videoHandler.execute(request);
    return this.limit ? this.limit.run(job, request.signal) : job();
  }
}
