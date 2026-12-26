import { mergeFileSecurity } from "./utils/FileSecurity.js";
import { Chat } from "./chat/Chat.js";
import { ChatOptions } from "./chat/ChatOptions.js";
import { Provider, ModelInfo } from "./providers/Provider.js";
import {
  providerRegistry,
  ensureOpenAIRegistered,
  registerAnthropicProvider,
  registerGeminiProvider,
  registerDeepSeekProvider,
  registerOllamaProvider,
  registerOpenRouterProvider,
  registerBedrockProvider,
  registerXAIProvider,
  registerMistralProvider,
  registerTypeSafeProvider,
  registerAzureProvider,
  registerFalProvider,
  registerElevenLabsProvider,
  registerVertexProvider
} from "./providers/registry.js";
import { GeneratedImage } from "./image/GeneratedImage.js";
import { GeneratedVideo, GeneratedMusic, GeneratedSpeech } from "./media/GeneratedMedia.js";
import { withMediaRetry } from "./media/MediaRetry.js";
import { mediaAccount, sharedLimit } from "./media/sharedLimit.js";
import { ModelRegistry } from "./models/ModelRegistry.js";
import { PricingRegistry } from "./models/PricingRegistry.js";
import { Model } from "./models/types.js";
import { Transcription } from "./transcription/Transcription.js";
import { Moderation } from "./moderation/Moderation.js";
import { Embedding } from "./embedding/Embedding.js";
import {
  EmbeddingRequest,
  VideoRequest,
  MusicRequest,
  SpeechRequest
} from "./providers/Provider.js";
import {
  ProviderNotConfiguredError,
  UnsupportedFeatureError,
  ModelCapabilityError,
  ConfigurationError
} from "./errors/index.js";
import { resolveModelAlias } from "./model_aliases.js";
import { logger } from "./utils/logger.js";

import { config, NodeLLMConfig, Configuration } from "./config.js";
import { Middleware, MiddlewareContext } from "./types/Middleware.js";
import { runMiddleware } from "./utils/middleware-runner.js";
import { JudgmentInput } from "./providers/Provider.js";
import { QuestionMap, normalizeQuestions, isJudgmentInput } from "./judge/Question.js";
import { JudgmentResult, buildJudgment } from "./judge/Judgment.js";
import { DEFAULT_MODELS } from "./constants.js";
import { randomUUID } from "node:crypto";

export interface RetryOptions {
  attempts?: number;
  delayMs?: number;
}

/** Options for createLLM(): the provider to use and its keys, as well as any NodeLLMConfig setting. */
export type LLMConfig = {
  provider?: Provider | string;
  retry?: RetryOptions;
  middlewares?: Middleware[];
  defaultChatModel?: string;
  defaultTranscriptionModel?: string;
  defaultModerationModel?: string;
  defaultEmbeddingModel?: string;
  defaultJudgmentModel?: string;
} & Omit<Partial<NodeLLMConfig>, "provider">;

const TOOL_SETTINGS = ["toolExecution", "toolConcurrency", "contextBudget"] as const;

/** The tool settings an instance was given itself, rather than their defaults. */
type ToolSettings = Pick<Partial<NodeLLMConfig>, (typeof TOOL_SETTINGS)[number]>;

/**
 * Picks out the tool settings someone chose. The others stay unset, so chats read them from the
 * global config when they start, and a later change such as `config.toolExecution = "confirm"`
 * still reaches them.
 */
function chosenToolSettings(options: ToolSettings = {}): ToolSettings {
  if (options === config) return {};

  const defaults = options instanceof Configuration ? new Configuration() : undefined;
  const chosen = TOOL_SETTINGS.filter(
    (key) => options[key] !== undefined && options[key] !== defaults?.[key]
  );
  return Object.fromEntries(chosen.map((key) => [key, options[key]]));
}

// Provider registration map
const PROVIDER_REGISTRARS: Record<string, () => void> = {
  openai: ensureOpenAIRegistered,
  gemini: registerGeminiProvider,
  anthropic: registerAnthropicProvider,
  deepseek: registerDeepSeekProvider,
  ollama: registerOllamaProvider,
  openrouter: registerOpenRouterProvider,
  bedrock: registerBedrockProvider,
  xai: registerXAIProvider,
  mistral: registerMistralProvider,
  typesafe: registerTypeSafeProvider,
  azure: registerAzureProvider,
  fal: registerFalProvider,
  elevenlabs: registerElevenLabsProvider,
  vertex: registerVertexProvider
};

export class NodeLLMCore {
  public readonly models = ModelRegistry;
  public readonly pricing = PricingRegistry;

  constructor(
    public readonly config: NodeLLMConfig,
    public readonly provider?: Provider,
    public readonly retry: Required<RetryOptions> = { attempts: 4, delayMs: 1500 },
    public readonly middlewares: Middleware[] = [],
    private readonly defaults: {
      chat?: string;
      transcription?: string;
      moderation?: string;
      embedding?: string;
      judgment?: string;
    } = {},
    private readonly toolSettings: ToolSettings = {}
  ) {
    Object.freeze(this.config);
    Object.freeze(this.retry);
    Object.freeze(this.defaults);
    Object.freeze(this.toolSettings);
  }

  get defaultChatModel(): string | undefined {
    return this.defaults.chat;
  }
  get defaultTranscriptionModel(): string | undefined {
    return this.defaults.transcription;
  }
  get defaultModerationModel(): string | undefined {
    return this.defaults.moderation;
  }
  get defaultEmbeddingModel(): string | undefined {
    return this.defaults.embedding;
  }
  get defaultJudgmentModel(): string | undefined {
    return this.defaults.judgment;
  }

  /**
   * Returns a scoped LLM instance configured for a specific provider.
   * This returns a NEW immutable instance.
   */
  withProvider(providerName: string, scopedConfig?: Partial<NodeLLMConfig>): NodeLLMCore {
    const baseConfig =
      this.config instanceof Configuration ? this.config.toPlainObject() : this.config;
    // We leverage buildLLM to handle the resolution of the new provider string
    return buildLLM(
      {
        ...baseConfig,
        ...scopedConfig,
        provider: providerName,
        // Preserve middlewares and defaults unless overridden
        middlewares: this.middlewares,
        defaultChatModel: this.defaults.chat,
        defaultTranscriptionModel: this.defaults.transcription,
        defaultModerationModel: this.defaults.moderation,
        defaultEmbeddingModel: this.defaults.embedding,
        defaultJudgmentModel: this.defaults.judgment
      },
      { ...this.toolSettings, ...chosenToolSettings(scopedConfig) }
    );
  }

  /**
   * Register a custom LLM provider.
   * Note: This modifies the global provider registry.
   */
  registerProvider(name: string, factory: (config?: NodeLLMConfig) => Provider): void {
    providerRegistry.register(name, factory);
  }

  getRetryConfig() {
    return this.retry;
  }

  private ensureProviderSupport<K extends keyof Provider>(
    method: K
  ): Provider & Record<K, NonNullable<Provider[K]>> {
    if (!this.provider) {
      throw new ProviderNotConfiguredError();
    }
    if (!this.provider[method]) {
      throw new UnsupportedFeatureError("Provider", String(method));
    }
    return this.provider as Provider & Record<K, NonNullable<Provider[K]>>;
  }

  chat(model?: string, options: ChatOptions = {}): Chat {
    const { provider: providerName, ...chatOptions } = options;
    // Provider ids are display names ("Anthropic") while registry names are lowercase.
    if (providerName && providerName.toLowerCase() !== this.provider?.id.toLowerCase()) {
      return this.withProvider(providerName).chat(model, chatOptions);
    }

    if (!this.provider) {
      throw new ProviderNotConfiguredError();
    }

    const rawModel = model || this.defaults.chat || this.provider.defaultModel("chat");
    const resolvedModel = resolveModelAlias(rawModel, this.provider.id);

    // Merge global middlewares with local ones, and pass instance config values
    const combinedOptions = {
      ...options,
      toolExecution: options.toolExecution ?? this.toolSettings.toolExecution,
      toolConcurrency: options.toolConcurrency ?? this.toolSettings.toolConcurrency,
      // null turns the budget off for one chat, so only undefined falls back
      contextBudget:
        options.contextBudget !== undefined
          ? options.contextBudget
          : this.toolSettings.contextBudget,
      middlewares: [...this.middlewares, ...(options.middlewares || [])],
      requestTimeout: options.requestTimeout ?? this.config.requestTimeout,
      maxTokens: options.maxTokens ?? this.config.maxTokens,
      maxToolCalls: options.maxToolCalls ?? this.config.maxToolCalls,
      fileSecurity: mergeFileSecurity(this.config.fileSecurity, options.fileSecurity),
      resolveProvider:
        options.resolveProvider ??
        ((name: string) => {
          const key = name.toLowerCase();
          PROVIDER_REGISTRARS[key]?.();
          return providerRegistry.resolve(key, this.config);
        })
    };

    return new Chat(this.provider, resolvedModel, combinedOptions, this.retry);
  }

  async listModels(): Promise<ModelInfo[]> {
    const provider = this.ensureProviderSupport("listModels");
    const models = await provider.listModels();

    // Dynamically update the model registry with the fetched info
    ModelRegistry.save(models as unknown as Model[]);

    return models;
  }

  async paint(
    prompt: string,
    options?: {
      model?: string;
      images?: string[];
      mask?: string;
      size?: string;
      quality?: string;
      n?: number;
      assumeModelExists?: boolean;
      requestTimeout?: number;
      middlewares?: Middleware[];
      [key: string]: unknown;
    }
  ): Promise<GeneratedImage> {
    const provider = this.ensureProviderSupport("paint");

    const rawModel = options?.model || provider.defaultModel("image");
    const model = resolveModelAlias(rawModel, provider.id);

    const requestId = randomUUID();
    const state: Record<string, unknown> = {};

    const context: MiddlewareContext = {
      requestId,
      provider: provider.id,
      model,
      input: prompt,
      imageOptions: options,
      state
    };

    const middlewares = [...this.middlewares, ...(options?.middlewares || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);

      const currentPrompt = (context.input as string) || prompt;

      if (options?.assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (
        model &&
        provider.capabilities &&
        !provider.capabilities.supportsImageGeneration(model)
      ) {
        throw new ModelCapabilityError(model, "image generation");
      }

      const request = {
        prompt: currentPrompt,
        ...options,
        model,
        requestTimeout: options?.requestTimeout ?? this.config.requestTimeout
      };
      const response = await this.runImageJob(
        provider,
        () => provider.paint!(request),
        options?.signal as AbortSignal | undefined
      );

      const imageResult = new GeneratedImage(response);
      await runMiddleware(middlewares, "onResponse", context, imageResult);

      return imageResult;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  /**
   * Runs an image request with the `mediaConcurrency` and `mediaRetry` settings, for providers
   * whose image call is one HTTP request. Without those settings it is a plain call. Providers
   * that queue a job retry inside it instead, so a retry never starts, and charges, a second job.
   */
  private async runImageJob<T>(
    provider: Provider,
    call: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    if (!provider.singleCallImages) return call();
    const { mediaRetry } = this.config;
    const job = mediaRetry ? () => withMediaRetry(call, mediaRetry, signal) : call;
    return this.runLimited(provider, job, signal);
  }

  private runLimited<T>(
    provider: Provider,
    job: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const limit = sharedLimit(mediaAccount(provider.id), this.config.mediaConcurrency);
    return limit ? limit.run(job, signal) : job();
  }

  /**
   * Generates a video and waits for the provider's job to finish. Pass `image` for the first
   * frame. The result has the bytes and `usage` (model, seconds and, when priced, cost).
   */
  async generateVideo(
    prompt: string,
    options?: Partial<VideoRequest> & {
      assumeModelExists?: boolean;
      middlewares?: Middleware[];
    }
  ): Promise<GeneratedVideo> {
    const provider = this.ensureProviderSupport("generateVideo");
    const model = resolveModelAlias(options?.model || provider.defaultModel("video"), provider.id);
    const { assumeModelExists, middlewares: extra, ...request } = options ?? {};

    const context: MiddlewareContext = {
      requestId: randomUUID(),
      provider: provider.id,
      model,
      input: prompt,
      videoOptions: options,
      state: {}
    };
    const middlewares = [...this.middlewares, ...(extra || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);
      if (assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (provider.capabilities?.supportsVideoGeneration?.(model) === false) {
        throw new ModelCapabilityError(model, "video generation");
      }

      const response = await provider.generateVideo({
        ...request,
        prompt: (context.input as string) || prompt,
        model
      });
      const result = new GeneratedVideo(response);
      await runMiddleware(middlewares, "onResponse", context, result);
      return result;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  /**
   * Generates a music track. The result has the audio bytes and `usage`.
   */
  async generateMusic(
    prompt: string,
    options?: Partial<MusicRequest> & {
      assumeModelExists?: boolean;
      middlewares?: Middleware[];
    }
  ): Promise<GeneratedMusic> {
    const provider = this.ensureProviderSupport("generateMusic");
    const model = resolveModelAlias(options?.model || provider.defaultModel("music"), provider.id);
    const { assumeModelExists, middlewares: extra, ...request } = options ?? {};

    const context: MiddlewareContext = {
      requestId: randomUUID(),
      provider: provider.id,
      model,
      input: prompt,
      musicOptions: options,
      state: {}
    };
    const middlewares = [...this.middlewares, ...(extra || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);
      if (assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (provider.capabilities?.supportsMusicGeneration?.(model) === false) {
        throw new ModelCapabilityError(model, "music generation");
      }

      const response = await provider.generateMusic({
        ...request,
        prompt: (context.input as string) || prompt,
        model
      });
      const result = new GeneratedMusic(response);
      await runMiddleware(middlewares, "onResponse", context, result);
      return result;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  /**
   * Reads a text out. The result has the audio bytes, the voice and `usage`.
   */
  async speak(
    input: string,
    options?: Partial<SpeechRequest> & {
      assumeModelExists?: boolean;
      middlewares?: Middleware[];
    }
  ): Promise<GeneratedSpeech> {
    const provider = this.ensureProviderSupport("speak");
    const model = resolveModelAlias(options?.model || provider.defaultModel("speech"), provider.id);
    const { assumeModelExists, middlewares: extra, ...request } = options ?? {};

    const context: MiddlewareContext = {
      requestId: randomUUID(),
      provider: provider.id,
      model,
      input,
      speechOptions: options,
      state: {}
    };
    const middlewares = [...this.middlewares, ...(extra || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);
      if (assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (provider.capabilities?.supportsSpeech?.(model) === false) {
        throw new ModelCapabilityError(model, "text to speech");
      }

      const call = () =>
        provider.speak({
          ...request,
          input: (context.input as string) || input,
          model
        });
      const response = provider.singleCallSpeech
        ? await this.runLimited(
            provider,
            () => withMediaRetry(call, this.config.mediaRetry, request.signal),
            request.signal
          )
        : await call();
      const result = new GeneratedSpeech(response);
      await runMiddleware(middlewares, "onResponse", context, result);
      return result;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  async transcribe(
    file: string,
    options?: {
      model?: string;
      prompt?: string;
      language?: string;
      speakerNames?: string[];
      speakerReferences?: string[];
      /** Word and/or segment timestamps, where the provider supports them. */
      timestamp_granularities?: ("word" | "segment")[];
      assumeModelExists?: boolean;
      requestTimeout?: number;
      middlewares?: Middleware[];
    }
  ): Promise<Transcription> {
    const provider = this.ensureProviderSupport("transcribe");

    const rawModel =
      options?.model || this.defaults.transcription || provider.defaultModel("transcription");
    const model = resolveModelAlias(rawModel, provider.id);

    const requestId = randomUUID();
    const state: Record<string, unknown> = {};

    const context: MiddlewareContext = {
      requestId,
      provider: provider.id,
      model,
      input: file,
      transcriptionOptions: options,
      state
    };

    const middlewares = [...this.middlewares, ...(options?.middlewares || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);

      const currentFile = (context.input as string) || file;

      if (options?.assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (
        model &&
        provider.capabilities &&
        !provider.capabilities.supportsTranscription(model)
      ) {
        throw new ModelCapabilityError(model, "transcription");
      }

      const response = await provider.transcribe({
        file: currentFile,
        ...options,
        model,
        requestTimeout: options?.requestTimeout ?? this.config.requestTimeout
      });

      const transcriptionResult = new Transcription(response);
      await runMiddleware(middlewares, "onResponse", context, transcriptionResult);

      return transcriptionResult;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  async moderate(
    input: string | string[],
    options?: {
      model?: string;
      assumeModelExists?: boolean;
      requestTimeout?: number;
      middlewares?: Middleware[];
    }
  ): Promise<Moderation> {
    const provider = this.ensureProviderSupport("moderate");

    const rawModel =
      options?.model || this.defaults.moderation || provider.defaultModel("moderation");
    const model = resolveModelAlias(rawModel, provider.id);

    const requestId = randomUUID();
    const state: Record<string, unknown> = {};

    const context: MiddlewareContext = {
      requestId,
      provider: provider.id,
      model,
      input,
      moderationOptions: options,
      state
    };

    const middlewares = [...this.middlewares, ...(options?.middlewares || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);

      const currentInput = (context.input as string | string[]) || input;

      if (options?.assumeModelExists) {
        logger.warn(`Skipping validation for model ${model}`);
      } else if (
        model &&
        provider.capabilities &&
        !provider.capabilities.supportsModeration(model)
      ) {
        throw new ModelCapabilityError(model, "moderation");
      }

      const response = await provider.moderate({
        input: currentInput,
        ...options,
        model,
        requestTimeout: options?.requestTimeout ?? this.config.requestTimeout
      });

      const moderationResult = new Moderation(response);
      await runMiddleware(middlewares, "onResponse", context, moderationResult);

      return moderationResult;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  async embed(
    input: string | string[],
    options?: {
      model?: string;
      dimensions?: number;
      assumeModelExists?: boolean;
      requestTimeout?: number;
      middlewares?: Middleware[];
    }
  ): Promise<Embedding> {
    const provider = this.ensureProviderSupport("embed");

    const rawModel =
      options?.model || this.defaults.embedding || provider.defaultModel("embedding");
    const model = resolveModelAlias(rawModel, provider.id);

    const requestId = randomUUID();
    const state: Record<string, unknown> = {};

    const context: MiddlewareContext = {
      requestId,
      provider: provider.id,
      model,
      input,
      embeddingOptions: options,
      state
    };

    const middlewares = [...this.middlewares, ...(options?.middlewares || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);

      // Re-read input from context as it might have been modified
      const currentInput = context.input || input;

      const request: EmbeddingRequest = {
        input: currentInput,
        model,
        dimensions: options?.dimensions,
        requestTimeout: options?.requestTimeout ?? this.config.requestTimeout
      };

      if (options?.assumeModelExists) {
        logger.warn(`Skipping validation for model ${request.model}`);
      } else if (
        request.model &&
        provider.capabilities &&
        !provider.capabilities.supportsEmbeddings(request.model)
      ) {
        throw new ModelCapabilityError(request.model, "embeddings");
      }

      const response = await provider.embed(request);
      const embeddingResult = new Embedding(response);
      await runMiddleware(middlewares, "onResponse", context, embeddingResult);

      return embeddingResult;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  /**
   * Asks typed questions about one input and returns a typed answer for each:
   * a probability, a choice among named options, or a score on a scale.
   *
   * The provider follows the model: `jev-latest` (the default) is answered by
   * TypeSafe whichever provider this instance is scoped to. Pass `provider` to
   * route explicitly, for example to a Jev-compatible local server configured
   * through `typesafeApiBase`.
   *
   * Each call judges only the input given; it keeps no conversation history.
   *
   * @example
   * const judgment = await NodeLLM.judge("Please refund the duplicate charge today.", {
   *   questions: {
   *     urgent: probability("Does this need attention today?"),
   *     team: choice("Which team should handle this?", { billing: "Payments", other: null })
   *   }
   * });
   * judgment.urgent.probability; // 0.91
   * judgment.team.choice;        // "billing"
   */
  async judge<const Q extends QuestionMap>(
    input: JudgmentInput,
    options: {
      questions: Q;
      model?: string;
      provider?: string;
      /** Provider-specific fields merged into the request body. */
      providerOptions?: Record<string, unknown>;
      requestTimeout?: number;
      middlewares?: Middleware[];
    }
  ): Promise<JudgmentResult<Q>> {
    if (!isJudgmentInput(input)) {
      throw new Error(
        "Judgment input must be text, an object, or an array of JSON-compatible values"
      );
    }
    const questions = normalizeQuestions(options.questions);
    const model = options.model || this.defaults.judgment || DEFAULT_MODELS.JUDGMENT;
    const provider = this.judgmentProvider(model, options.provider);

    if (!provider.judge) {
      throw new UnsupportedFeatureError(provider.id, "judge");
    }

    const context: MiddlewareContext = {
      requestId: randomUUID(),
      provider: provider.id,
      model,
      judgmentInput: input,
      judgmentOptions: options as unknown as Record<string, unknown>,
      state: {}
    };
    const middlewares = [...this.middlewares, ...(options.middlewares || [])];

    try {
      await runMiddleware(middlewares, "onRequest", context);

      const response = await provider.judge({
        model,
        input: (context.judgmentInput as JudgmentInput) ?? input,
        questions,
        providerOptions: options.providerOptions,
        requestTimeout: options.requestTimeout ?? this.config.requestTimeout
      });

      // Priced by the requested model, which is what the registry knows; the
      // response names the exact build that answered (jev-latest comes back as
      // e.g. jev-1.13.0). An unpriced model leaves cost undefined rather than a
      // guessed number.
      const usage = ModelRegistry.calculateCost(response.usage, model, provider.id);
      const judgment = buildJudgment<Q>({ ...response, usage }, questions);

      await runMiddleware(middlewares, "onResponse", context, judgment);
      return judgment;
    } catch (error) {
      await runMiddleware(middlewares, "onError", context, error as Error);
      throw error;
    }
  }

  /**
   * Picks the provider that answers judgments for a model: an explicit choice
   * first, then the registry's owner of a known judgment model, then this
   * instance's own provider - which is how a model the registry does not know,
   * such as one on a local Jev-compatible server, reaches the provider it was
   * scoped to.
   */
  private judgmentProvider(model: string, explicit?: string): Provider {
    const known = ModelRegistry.find(model);
    const owner =
      explicit ??
      (known &&
      known.id.toLowerCase() === model.toLowerCase() &&
      known.capabilities?.includes("judgment")
        ? known.provider
        : undefined);

    if (!owner || owner === this.provider?.id) {
      if (!this.provider) {
        // Guessing a provider for an unknown model would send the request (and
        // the credentials) somewhere the caller did not choose.
        throw new ConfigurationError(
          `Unknown judgment model '${model}': no provider is known to serve it. ` +
            `Pass \`provider\` (for example "typesafe"), or call judge on ` +
            `NodeLLM.withProvider("typesafe").`
        );
      }
      return this.provider;
    }

    PROVIDER_REGISTRARS[owner]?.();
    return providerRegistry.resolve(owner, this.config);
  }
}

export { Transcription, Moderation, Embedding, ModelRegistry, PricingRegistry };

/**
 * Creates a new immutable LLM instance.
 */
export function createLLM(options: LLMConfig = {}): NodeLLMCore {
  return buildLLM(options, chosenToolSettings(options));
}

function buildLLM(options: LLMConfig, toolSettings: ToolSettings): NodeLLMCore {
  // 1. Resolve Configuration
  // We must ensure we are working with a SNAPSHOT of the configuration,
  // not a live reference to the global mutable Configuration instance.
  let configSnapshot: NodeLLMConfig;

  if (options instanceof Configuration) {
    configSnapshot = options.toPlainObject();
  } else {
    // If it's a plain object, we merge it into a fresh Configuration to handle
    // defaults and environment variable fallbacks correctly, then snapshot it.
    const tempConfig = new Configuration();
    Object.assign(tempConfig, options);
    configSnapshot = tempConfig.toPlainObject();
  }

  // Use the snapshot for the rest of the logic
  const baseConfig = configSnapshot;

  // 2. Resolve Retry
  let retry: Required<RetryOptions> = { attempts: 4, delayMs: 1500 };
  if (baseConfig.maxRetries !== undefined) {
    retry.attempts = baseConfig.maxRetries + 1;
  }
  if (options.retry) {
    retry = {
      attempts: options.retry.attempts ?? retry.attempts,
      delayMs: options.retry.delayMs ?? retry.delayMs
    };
  }

  // 3. Resolve Provider
  let providerInstance: Provider | undefined;
  if (typeof options.provider === "string") {
    const registrar = PROVIDER_REGISTRARS[options.provider];
    if (registrar) registrar();
    providerInstance = providerRegistry.resolve(options.provider, baseConfig);
  } else if (options.provider) {
    providerInstance = options.provider;
  }

  // 4. Resolve Defaults
  const defaults = {
    chat: options.defaultChatModel,
    transcription: options.defaultTranscriptionModel,
    moderation: options.defaultModerationModel,
    embedding: options.defaultEmbeddingModel,
    judgment: options.defaultJudgmentModel
  };

  return new NodeLLMCore(
    baseConfig,
    providerInstance,
    retry,
    options.middlewares || [],
    defaults,
    toolSettings
  );
}

/**
 * DEFAULT IMMUTABLE INSTANCE
 *
 * NodeLLM is a default immutable instance created at startup.
 *
 * **Architectural Contract**:
 * - Configuration is captured from environment variables at module load time
 * - The instance is frozen and cannot be mutated
 * - Runtime provider switching is achieved via `withProvider()`, not mutation
 * - Model names do NOT imply provider selection (provider must be explicit)
 *
 * **Usage Patterns**:
 *
 * 1. Using the default instance (if env vars are set):
 * ```typescript
 * import { NodeLLM } from '@node-llm/core';
 * const chat = NodeLLM.chat("gpt-4");
 * ```
 *
 * 2. Runtime provider switching (recommended):
 * ```typescript
 * const llm = NodeLLM.withProvider("openai", {
 *   openaiApiKey: process.env.OPENAI_API_KEY
 * });
 * const chat = llm.chat("gpt-4");
 * ```
 *
 * 3. Creating custom instances:
 * ```typescript
 * import { createLLM } from '@node-llm/core';
 * const llm = createLLM({ provider: "anthropic", anthropicApiKey: "..." });
 * ```
 *
 * @see ARCHITECTURE.md for full contract details
 */
let _defaultInstance: NodeLLMCore | undefined;

/**
 * The global, immutable NodeLLM instance.
 *
 * DESIGN: Lazy Initialization
 * To support 'import "dotenv/config"' patterns in ESM, this instance
 * does NOT snapshot the environment until its first property access.
 * Once accessed, it is frozen and becomes a stable, immutable contract.
 *
 * @see ARCHITECTURE.md for full contract details
 */
export const NodeLLM: NodeLLMCore = new Proxy({} as NodeLLMCore, {
  get: (target, prop) => {
    if (!_defaultInstance) {
      _defaultInstance = createLLM(config);
      Object.freeze(_defaultInstance);
    }
    const val = Reflect.get(_defaultInstance, prop);
    // Only bind if it's a function AND it exists on the prototype (is a method)
    // This avoids binding properties like 'models' which is a Class.
    if (typeof val === "function" && prop in NodeLLMCore.prototype) {
      return val.bind(_defaultInstance);
    }
    return val;
  },
  getPrototypeOf: () => NodeLLMCore.prototype,
  getOwnPropertyDescriptor: (target, prop) => {
    if (!_defaultInstance) {
      _defaultInstance = createLLM(config);
      Object.freeze(_defaultInstance);
    }
    return Object.getOwnPropertyDescriptor(_defaultInstance, prop);
  },
  ownKeys: () => {
    if (!_defaultInstance) {
      _defaultInstance = createLLM(config);
      Object.freeze(_defaultInstance);
    }
    return Reflect.ownKeys(_defaultInstance);
  }
});

/**
 * LEGACY BOOTSTRAPPER (DEPRECATED)
 *
 * Provided to ease migration from the mutable singleton pattern.
 * configure() will warn and no-op, as the global instance is now immutable.
 */
export const LegacyNodeLLM = {
  configure(_options: LLMConfig | ((config: NodeLLMConfig) => void)) {
    console.warn(
      "NodeLLM.configure() is deprecated and currently a NO-OP. " +
        "The global NodeLLM instance is now immutable. " +
        "Use createLLM() for instance-based LLMs or NodeLLM.withProvider() for runtime switching."
    );
  }
};
