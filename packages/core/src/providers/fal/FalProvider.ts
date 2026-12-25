import {
  Provider,
  ChatRequest,
  ChatResponse,
  ImageRequest,
  ImageResponse,
  TranscriptionRequest,
  TranscriptionResponse,
  SpeechRequest,
  SpeechResponse
} from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_FAL_BASE_URL } from "../../constants.js";
import { FalCapabilities } from "./Capabilities.js";
import { FalImage, DEFAULT_FAL_IMAGE_MODEL } from "./Image.js";
import { FalTranscription, DEFAULT_FAL_TRANSCRIPTION_MODEL } from "./Transcription.js";
import { FalSpeech, DEFAULT_FAL_SPEECH_MODEL } from "./Speech.js";
import { FalQueue, FalQueueOptions } from "./Queue.js";

export interface FalProviderOptions extends FalQueueOptions {
  apiKey: string;
  /** fal's queue, https://queue.fal.run by default */
  baseUrl?: string;
}

/**
 * fal.ai: image generation, speech-to-text and text to speech through fal's queue API.
 * fal hosts no chat models, so chat and streaming throw UnsupportedFeatureError.
 */
export class FalProvider extends BaseProvider implements Provider {
  private readonly baseUrl: string;
  private readonly imageHandler: FalImage;
  private readonly transcriptionHandler: FalTranscription;
  private readonly speechHandler: FalSpeech;

  public capabilities = {
    ...this.defaultCapabilities(),
    supportsImageGeneration: (model: string) => FalCapabilities.supportsImageGeneration(model),
    supportsTranscription: (model: string) => FalCapabilities.supportsTranscription(model),
    supportsSpeech: (model: string) => FalCapabilities.supportsSpeech(model)
  };

  constructor(private readonly options: FalProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_FAL_BASE_URL;
    const queue = new FalQueue(this.baseUrl, options.apiKey, options);
    this.imageHandler = new FalImage(queue);
    this.speechHandler = new FalSpeech(queue);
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
    if (feature === "speech") return DEFAULT_FAL_SPEECH_MODEL;
    return DEFAULT_FAL_IMAGE_MODEL;
  }

  async chat(_request: ChatRequest): Promise<ChatResponse> {
    this.throwUnsupportedError("chat (fal supports paint, transcribe and speak)");
  }

  async paint(request: ImageRequest): Promise<ImageResponse> {
    return this.imageHandler.execute(request);
  }

  async speak(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model ?? DEFAULT_FAL_SPEECH_MODEL;
    return this.speechHandler.execute({ ...request, model });
  }

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    return this.transcriptionHandler.execute(request);
  }
}
