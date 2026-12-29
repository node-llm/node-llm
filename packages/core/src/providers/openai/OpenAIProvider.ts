import { OpenAIResponses, type ResponsesTarget, needsResponsesApi } from "./Responses.js";
import {
  Provider,
  ChatRequest,
  ChatResponse,
  ModelInfo,
  ChatChunk,
  ImageRequest,
  ImageResponse,
  SpeechRequest,
  SpeechResponse,
  TranscriptionRequest,
  TranscriptionResponse,
  ModerationRequest,
  ModerationResponse,
  EmbeddingRequest,
  EmbeddingResponse
} from "../Provider.js";
import type { WebSearchOptions } from "../../chat/WebSearch.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_MODELS, DEFAULT_OPENAI_BASE_URL } from "../../constants.js";
import { ConfigurationError } from "../../errors/index.js";
import { Capabilities } from "./Capabilities.js";
import { OpenAIChat } from "./Chat.js";
import { OpenAIStreaming } from "./Streaming.js";
import { OpenAIModels } from "./Models.js";
import { OpenAIImage } from "./Image.js";
import { OpenAISpeech, OpenAISpeechDialect } from "./Speech.js";
import { OpenAIChatSpeech, speaksOverChat } from "./ChatSpeech.js";
import { OpenAITranscription } from "./Transcription.js";
import { OpenAIModeration } from "./Moderation.js";
import { OpenAIEmbedding } from "./Embedding.js";
import { buildUrl } from "./utils.js";

export interface OpenAIProviderOptions {
  apiKey: string;
  baseUrl?: string;
}

export class OpenAIProvider extends BaseProvider implements Provider, ResponsesTarget {
  protected baseUrl: string;
  protected chatHandler: OpenAIChat;
  protected streamingHandler: OpenAIStreaming;
  protected responsesHandler: OpenAIResponses;
  protected modelsHandler: OpenAIModels;
  protected imageHandler: OpenAIImage;
  protected transcriptionHandler: OpenAITranscription;
  protected speechHandler: OpenAISpeech;
  private readonly chatSpeechHandler: OpenAIChatSpeech;
  protected moderationHandler: OpenAIModeration;
  protected embeddingHandler: OpenAIEmbedding;

  public readonly singleCallImages = true;
  public readonly singleCallSpeech = true;

  public capabilities = {
    supportsVision: (model: string) => Capabilities.supportsVision(model),
    supportsTools: (model: string) => Capabilities.supportsTools(model),
    supportsStructuredOutput: (model: string) => Capabilities.supportsStructuredOutput(model),
    supportsEmbeddings: (model: string) => Capabilities.supportsEmbeddings(model),
    supportsImageGeneration: (model: string) => Capabilities.supportsImageGeneration(model),
    supportsSpeech: (model: string) => Capabilities.supportsSpeech(model),
    supportsTranscription: (model: string) => Capabilities.supportsTranscription(model),
    supportsModeration: (model: string) => Capabilities.supportsModeration(model),
    supportsReasoning: (model: string) => Capabilities.supportsReasoning(model),
    supportsDeveloperRole: (model: string) => Capabilities.supportsDeveloperRole(model),
    supportsPrediction: (model: string) => Capabilities.supportsPrediction(model),
    supportsTemperature: (model: string) => Capabilities.supportsTemperature(model),
    supportsWebSearch: (model: string) => Capabilities.supportsWebSearch(model),
    getContextWindow: (model: string) => Capabilities.getContextWindow(model) || null
  };

  constructor(protected readonly options: OpenAIProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_OPENAI_BASE_URL;
    this.chatHandler = new OpenAIChat(this, options.apiKey);
    this.streamingHandler = new OpenAIStreaming(this, options.apiKey);
    this.responsesHandler = new OpenAIResponses(this);
    this.modelsHandler = new OpenAIModels(this.baseUrl, options.apiKey);
    this.imageHandler = new OpenAIImage(this.baseUrl, options.apiKey, () => this.id);
    this.transcriptionHandler = new OpenAITranscription(this.baseUrl, options.apiKey);
    this.speechHandler = new OpenAISpeech(this.baseUrl, options.apiKey, this.speechDialect());
    this.chatSpeechHandler = new OpenAIChatSpeech(this.baseUrl, options.apiKey);
    this.moderationHandler = new OpenAIModeration(this.baseUrl, options.apiKey);
    this.embeddingHandler = new OpenAIEmbedding(this.baseUrl, options.apiKey);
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

  /** Where an endpoint such as /chat/completions is served */
  public url(path: string): string {
    return buildUrl(this.apiBase(), path);
  }

  public registryModel(model: string): string {
    return model;
  }

  public responsesBase(): string {
    return this.apiBase();
  }

  public responsesModel(model: string): string {
    return model;
  }

  /** Whether a request goes to the Responses API rather than Chat Completions. */
  protected usesResponsesApi(request: ChatRequest): boolean {
    return !!request.webSearch || needsResponsesApi(request, this.apiBase());
  }

  /** How this server's /audio/speech differs from OpenAI's */
  protected speechDialect(): OpenAISpeechDialect {
    return {
      provider: "openai",
      defaultVoice: "alloy",
      defaultFormat: "mp3",
      ignores: ["language", "timestamps"]
    };
  }

  /** The tool that searches the web over Chat Completions, for providers that have one there */
  public webSearchTool(_options: WebSearchOptions): Record<string, unknown> | undefined {
    return undefined;
  }

  protected providerName(): string {
    return "OpenAI";
  }

  public override defaultModel(feature?: string): string {
    switch (feature) {
      case "embedding":
        return "text-embedding-3-small";
      case "transcription":
        return "whisper-1";
      case "moderation":
        return "omni-moderation-latest";
      case "speech":
        // OpenAI shuts /audio/speech down on 2027-01-06. Servers that copy its API still have it.
        return this.baseUrl.includes("api.openai.com") ? "gpt-audio-1.5" : "gpt-4o-mini-tts";
      case "image":
        return DEFAULT_MODELS.IMAGE;
      default:
        return "gpt-6-luna";
    }
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (this.usesResponsesApi(request)) return this.responsesHandler.execute(request);
    return this.chatHandler.execute(request);
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    if (this.usesResponsesApi(request)) {
      yield* this.responsesHandler.stream(request);
      return;
    }
    yield* this.streamingHandler.execute(request);
  }

  async listModels(): Promise<ModelInfo[]> {
    return this.modelsHandler.execute();
  }

  async paint(request: ImageRequest): Promise<ImageResponse> {
    return this.imageHandler.execute(request);
  }

  async speak(request: SpeechRequest): Promise<SpeechResponse> {
    const model = request.model || this.defaultModel("speech");
    if (!model) {
      throw new ConfigurationError(
        `${this.providerName()} speech has no default model: pass one in { model }.`
      );
    }
    if (this.speechDialect().provider === "openai" && speaksOverChat(model)) {
      return this.chatSpeechHandler.execute({ ...request, model });
    }
    return this.speechHandler.execute({ ...request, model });
  }

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    return this.transcriptionHandler.execute(request);
  }

  async moderate(request: ModerationRequest): Promise<ModerationResponse> {
    return this.moderationHandler.execute(request);
  }

  async embed(request: EmbeddingRequest): Promise<EmbeddingResponse> {
    return this.embeddingHandler.execute(request);
  }
}
