import { OpenAIProvider } from "../openai/OpenAIProvider.js";
import { DEFAULT_OPENROUTER_BASE_URL } from "../../constants.js";
import { approximateLocation, WebSearchOptions } from "../../chat/WebSearch.js";
import { ConfigurationError } from "../../errors/index.js";
import { OpenRouterCapabilities } from "./Capabilities.js";
import { OpenRouterVideo, OpenRouterVideoModel } from "./Video.js";
import type { OpenAISpeechDialect } from "../openai/Speech.js";
import { ChatRequest, VideoRequest, VideoResponse } from "../Provider.js";
import { MediaRetryOptions } from "../../media/MediaRetry.js";
import { ConcurrencyLimit } from "../../media/ConcurrencyLimit.js";
import { mediaAccount, sharedLimit } from "../../media/sharedLimit.js";

export interface OpenRouterProviderOptions {
  apiKey: string;
  baseUrl?: string;
  /** How many video jobs may run at once; 1 runs them one at a time */
  maxConcurrency?: number;
  /** Retries of rate limits (429) and server errors (5xx) in video requests */
  retry?: MediaRetryOptions;
}

export class OpenRouterProvider extends OpenAIProvider {
  public capabilities = {
    supportsVision: (model: string) => OpenRouterCapabilities.supportsVision(model),
    supportsTools: (model: string) => OpenRouterCapabilities.supportsTools(model),
    supportsStructuredOutput: (model: string) =>
      OpenRouterCapabilities.supportsStructuredOutput(model),
    supportsEmbeddings: (model: string) => OpenRouterCapabilities.supportsEmbeddings(model),
    supportsImageGeneration: (model: string) =>
      OpenRouterCapabilities.supportsImageGeneration(model),
    supportsTranscription: (model: string) => OpenRouterCapabilities.supportsTranscription(model),
    supportsModeration: (model: string) => OpenRouterCapabilities.supportsModeration(model),
    supportsReasoning: (model: string) => OpenRouterCapabilities.supportsReasoning(model),
    supportsDeveloperRole: (_model: string) => true,
    supportsPrediction: (_model: string) => false,
    supportsPromptCaching: (model: string) => OpenRouterCapabilities.supportsPromptCaching(model),
    supportsTemperature: (model: string) => OpenRouterCapabilities.supportsTemperature(model),
    // OpenRouter's video models change often; GET /videos/models lists them.
    supportsVideoGeneration: (_model: string) => true,
    // Its speech models change too; GET /audio/speech/models lists them.
    supportsSpeech: (_model: string) => true,
    // OpenRouter runs the search itself, for any model.
    supportsWebSearch: (_model: string) => true,
    getContextWindow: (model: string) => OpenRouterCapabilities.getContextWindow(model) || null
  };

  private readonly videoHandler: OpenRouterVideo;
  private readonly videoLimit?: ConcurrencyLimit;

  constructor(options: OpenRouterProviderOptions) {
    super({
      apiKey: options.apiKey,
      baseUrl: options.baseUrl || DEFAULT_OPENROUTER_BASE_URL
    });
    this.videoHandler = new OpenRouterVideo(this.baseUrl, options.apiKey, options.retry);
    this.videoLimit = sharedLimit(mediaAccount("openrouter"), options.maxConcurrency);
  }

  public override defaultModel(feature?: string): string {
    // No default video or speech model: OpenRouter's lists change, and prices vary a lot.
    if (feature === "video" || feature === "speech") return "";
    if (feature === undefined || feature === "chat") return "openai/gpt-6-luna";
    return super.defaultModel(feature);
  }

  protected override usesResponsesApi(_request: ChatRequest): boolean {
    return false;
  }

  public override webSearchTool(options: WebSearchOptions): Record<string, unknown> {
    return {
      type: "openrouter:web_search",
      parameters: {
        allowed_domains: options.allowedDomains,
        excluded_domains: options.blockedDomains,
        max_uses: options.maxUses,
        user_location: approximateLocation(options),
        ...options.providerOptions
      }
    };
  }

  protected override speechDialect(): OpenAISpeechDialect {
    // OpenRouter's own default is headerless pcm, which players can't open.
    return { provider: "openrouter", defaultFormat: "mp3", ignores: ["language"] };
  }

  async generateVideo(request: VideoRequest): Promise<VideoResponse> {
    if (!request.model) {
      throw new ConfigurationError(
        "OpenRouter video needs a model, such as google/veo-3.1-fast. listVideoModels() lists them."
      );
    }
    const job = () => this.videoHandler.execute(request);
    return this.videoLimit ? this.videoLimit.run(job, request.signal) : job();
  }

  /** Video models with their durations, aspect ratios, frame images and prices */
  async listVideoModels(): Promise<OpenRouterVideoModel[]> {
    return this.videoHandler.listModels();
  }

  protected providerName(): string {
    return "OpenRouter";
  }
}
