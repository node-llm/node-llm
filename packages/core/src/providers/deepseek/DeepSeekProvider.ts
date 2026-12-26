import { Provider, ChatRequest, ChatResponse, ModelInfo, ChatChunk } from "../Provider.js";
import { BaseProvider } from "../BaseProvider.js";
import { DEFAULT_DEEPSEEK_BASE_URL } from "../../constants.js";
import { OpenAIResponses, ResponsesTarget, searchDialect } from "../openai/Responses.js";
import { handleDeepSeekError } from "./Errors.js";
import { DeepSeekChat } from "./Chat.js";
import { DeepSeekModels } from "./Models.js";
import { DeepSeekStreaming } from "./Streaming.js";
import { Capabilities } from "./Capabilities.js";

export interface DeepSeekProviderOptions {
  apiKey: string;
  baseUrl?: string;
}

/** DeepSeek chats leave the thinking settings out, with or without a search. */
const withoutThinking = (request: ChatRequest) => ({ ...request, thinking: undefined });

export class DeepSeekProvider extends BaseProvider implements Provider, ResponsesTarget {
  private readonly baseUrl: string;
  private readonly chatHandler: DeepSeekChat;
  private readonly streamingHandler: DeepSeekStreaming;
  private readonly modelsHandler: DeepSeekModels;
  private readonly responsesHandler: OpenAIResponses;

  public readonly responsesDialect = searchDialect(
    "DeepSeek",
    handleDeepSeekError,
    "blocked_domains"
  );

  public capabilities = {
    supportsVision: (model: string) => Capabilities.supportsVision(model),
    supportsTools: (model: string) => Capabilities.supportsTools(model),
    supportsStructuredOutput: (model: string) => Capabilities.supportsStructuredOutput(model),
    supportsEmbeddings: (model: string) => Capabilities.supportsEmbeddings(model),
    supportsImageGeneration: (model: string) => Capabilities.supportsImageGeneration(model),
    supportsTranscription: (model: string) => Capabilities.supportsTranscription(model),
    supportsModeration: (model: string) => Capabilities.supportsModeration(model),
    supportsReasoning: (model: string) => Capabilities.supportsReasoning(model),
    supportsDeveloperRole: (_model: string) => false,
    supportsTemperature: (model: string) => Capabilities.supportsTemperature(model),
    supportsWebSearch: (model: string) => /^deepseek-(flash|v4-pro)/.test(model),
    getContextWindow: (model: string) => Capabilities.getContextWindow(model)
  };

  constructor(private readonly options: DeepSeekProviderOptions) {
    super();
    this.baseUrl = options.baseUrl ?? DEFAULT_DEEPSEEK_BASE_URL;
    this.chatHandler = new DeepSeekChat(this.baseUrl, options.apiKey);
    this.streamingHandler = new DeepSeekStreaming(this.baseUrl, options.apiKey);
    this.responsesHandler = new OpenAIResponses(this);
    this.modelsHandler = new DeepSeekModels(this.baseUrl, options.apiKey);
  }

  public apiBase(): string {
    return this.baseUrl;
  }

  public responsesBase(): string {
    return this.baseUrl;
  }

  public responsesModel(model: string): string {
    return model;
  }

  public registryModel(model: string): string {
    return model;
  }

  // V4 Pro searches through the Responses API; Flash through Chat Completions.
  private usesResponsesApi(request: ChatRequest): boolean {
    return !!request.webSearch && request.model.startsWith("deepseek-v4-pro");
  }

  public headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.options.apiKey}`,
      "Content-Type": "application/json"
    };
  }

  protected providerName(): string {
    return "DeepSeek";
  }

  public override defaultModel(_feature?: string): string {
    return "deepseek-flash";
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    if (this.usesResponsesApi(request)) {
      return this.responsesHandler.execute(withoutThinking(request));
    }
    return this.chatHandler.execute(request);
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    yield* this.usesResponsesApi(request)
      ? this.responsesHandler.stream(withoutThinking(request))
      : this.streamingHandler.execute(request);
  }

  async listModels(): Promise<ModelInfo[]> {
    return this.modelsHandler.execute();
  }

  // Other features (paint, transcribe, moderate, embed) will use BaseProvider's default implementations
}
