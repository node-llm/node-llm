import { OpenAIProvider } from "../openai/OpenAIProvider.js";
import type { OpenAISpeechDialect } from "../openai/Speech.js";
import { config } from "../../config.js";
import { DEFAULT_OLLAMA_BASE_URL } from "../../constants.js";
import { OllamaModels } from "./Models.js";
import { OllamaEmbedding } from "./Embedding.js";
import { OllamaCapabilities } from "./Capabilities.js";

export interface OllamaProviderOptions {
  baseUrl?: string;
}

export class OllamaProvider extends OpenAIProvider {
  constructor(options: OllamaProviderOptions = {}) {
    super({
      apiKey: "ollama",
      baseUrl: options.baseUrl || DEFAULT_OLLAMA_BASE_URL
    });

    // Override handlers with Ollama-specific ones
    this.modelsHandler = new OllamaModels(this.baseUrl, this.options.apiKey);
    this.embeddingHandler = new OllamaEmbedding(this.baseUrl, this.options.apiKey);

    // Override capabilities to use OllamaCapabilities
    this.capabilities = {
      supportsVision: (modelId: string) => OllamaCapabilities.supportsVision(modelId),
      supportsTools: (modelId: string) => OllamaCapabilities.supportsTools(modelId),
      supportsStructuredOutput: (modelId: string) =>
        OllamaCapabilities.supportsStructuredOutput(modelId),
      supportsEmbeddings: (modelId: string) => OllamaCapabilities.supportsEmbeddings(modelId),
      supportsImageGeneration: (modelId: string) =>
        OllamaCapabilities.supportsImageGeneration(modelId),
      supportsTranscription: (modelId: string) => OllamaCapabilities.supportsTranscription(modelId),
      // The voices and speech support come with each model; Ollama says when a model has none.
      supportsSpeech: (_modelId: string) => true,
      supportsModeration: (modelId: string) => OllamaCapabilities.supportsModeration(modelId),
      supportsReasoning: (modelId: string) => OllamaCapabilities.supportsReasoning(modelId),
      supportsDeveloperRole: (_modelId: string) => false,
      supportsPrediction: (_modelId: string) => false,
      supportsTemperature: (_modelId: string) => true,
      supportsWebSearch: (_modelId: string) => false,
      getContextWindow: (modelId: string) => OllamaCapabilities.getContextWindow(modelId)
    };
  }

  protected providerName(): string {
    return "Ollama";
  }

  protected override speechDialect(): OpenAISpeechDialect {
    return {
      provider: "ollama",
      defaultFormat: "wav",
      ignores: ["language", "timestamps", "instructions", "speed"]
    };
  }

  public override defaultModel(feature?: string): string {
    // Chat models can't speak, so there is no speech model to fall back on.
    if (feature === "speech") return "";
    return "llama3";
  }
}
