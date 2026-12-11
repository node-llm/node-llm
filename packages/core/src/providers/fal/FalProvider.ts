import {
  Provider,
  ChatRequest,
  ChatResponse,
  ImageRequest,
  ImageResponse,
  TranscriptionRequest,
  TranscriptionResponse
} from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_FAL_BASE_URL } from "../../constants.js";
import { FalCapabilities } from "./Capabilities.js";
import { FalImage, DEFAULT_FAL_IMAGE_MODEL } from "./Image.js";
import { FalTranscription, DEFAULT_FAL_TRANSCRIPTION_MODEL } from "./Transcription.js";
import { FalQueue, FalQueueOptions } from "./Queue.js";

export interface FalProviderOptions extends FalQueueOptions {
  apiKey: string;
  /** fal's queue, https://queue.fal.run by default */
  baseUrl?: string;
}

/**
 * fal.ai: image generation and speech-to-text through fal's queue API.
 * fal hosts no chat models, so chat and streaming throw UnsupportedFeatureError.
 */
export class FalProvider extends BaseProvider implements Provider {
  private readonly baseUrl: string;
  private readonly imageHandler: FalImage;
  private readonly transcriptionHandler: FalTranscription;

  public capabilities = {
    ...this.defaultCapabilities(),
    supportsImageGeneration: (model: string) => FalCapabilities.supportsImageGeneration(model),
    supportsTranscription: (model: string) => FalCapabilities.supportsTranscription(model)
  };

  constructor(private readonly options: FalProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_FAL_BASE_URL;
    const queue = new FalQueue(this.baseUrl, options.apiKey, options);
    this.imageHandler = new FalImage(queue);
    this.transcriptionHandler = new FalTranscription(queue);
  }

  public get id(): string {
    return "fal";
  }

  public apiBase(): string {
    return this.baseUrl;
  }

  public headers(): Record<string, string> {
    return {
      Authorization: `Key ${this.options.apiKey}`,
      "Content-Type": "application/json"
    };
  }

  protected providerName(): string {
    return "fal";
  }

  public override defaultModel(feature?: string): string {
    if (feature === "transcription") return DEFAULT_FAL_TRANSCRIPTION_MODEL;
    return DEFAULT_FAL_IMAGE_MODEL;
  }

  async chat(_request: ChatRequest): Promise<ChatResponse> {
    this.throwUnsupportedError("chat (fal supports paint and transcribe)");
  }

  async paint(request: ImageRequest): Promise<ImageResponse> {
    return this.imageHandler.execute(request);
  }

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    return this.transcriptionHandler.execute(request);
  }
}
