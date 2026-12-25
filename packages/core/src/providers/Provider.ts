import { Message } from "../chat/Message.js";
import { ToolDefinition, ToolCall } from "../chat/Tool.js";
import type { NamedQuestion, JsonValue } from "../judge/Question.js";

export interface ResponseFormat {
  type: "text" | "json_object" | "json_schema";
  json_schema?: {
    name: string;
    description?: string;
    strict?: boolean;
    schema?: Record<string, unknown>;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

import { ContentPart } from "../chat/Content.js";
import type { Citation, WebSearchOptions, WebSource } from "../chat/WebSearch.js";

export interface ThinkingConfig {
  /**
   * Effort level for thinking-capable models.
   * 'low', 'medium', 'high' map to provider-specific qualitative settings.
   * 'xhigh' and 'max' are accepted by newer models (e.g. Claude Opus 4.7+, Sonnet 5).
   * 'none' disables thinking if the model allows it.
   */
  effort?: ThinkingEffort;

  /**
   * Maximum budget (in tokens) dedicated to thinking.
   * Not accepted by models that only think adaptively (e.g. Claude Opus 4.7+, Sonnet 5).
   */
  budget?: number;

  /**
   * How much thinking text the provider returns (Anthropic).
   * Newer Claude models omit it by default; pass 'summarized' to read it.
   */
  display?: "summarized" | "omitted";
}

export type ThinkingEffort = "low" | "medium" | "high" | "xhigh" | "max" | "none";

export interface ThinkingResult {
  /**
   * The thinking text (chain of thought).
   */
  text?: string;

  /**
   * Cryptographic signature or provider-specific trace ID.
   */
  signature?: string;

  /**
   * Tokens consumed during thinking.
   */
  tokens?: number;
}

export type ToolChoice =
  | "auto"
  | "none"
  | "required"
  | { type: "function"; function: { name: string } }
  | string;

export interface ChatRequest {
  model: string;
  messages: Message[];
  tools?: ToolDefinition[];
  tool_choice?: ToolChoice;
  parallel_tool_calls?: boolean;
  thinking?: ThinkingConfig;
  temperature?: number;
  max_tokens?: number;
  response_format?: ResponseFormat;
  prediction?: string | ContentPart[];
  headers?: Record<string, string>;
  requestTimeout?: number;
  /** Cancels the request */
  signal?: AbortSignal;
  /** Set only for providers that support prompt caching */
  promptCache?: boolean;
  /** Set only for providers that support web search; `{}` turns it on with defaults */
  webSearch?: WebSearchOptions;
  [key: string]: unknown;
}

export interface ChatChunk {
  content: string;
  thinking?: ThinkingResult;
  /** @deprecated use thinking.text */
  reasoning?: string;
  tool_calls?: ToolCall[];
  done?: boolean;
  usage?: Usage;
  finish_reason?: string | null;
  metadata?: Record<string, unknown>;
  /** What supports the answer, once its text has been sent */
  citations?: Citation[];
  /** The pages web searches returned */
  webSources?: WebSource[];
}

export interface Usage {
  /** Every input token, including those read from or written to a prompt cache */
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  reasoning_tokens?: number;
  image_tokens?: number;
  /** Input tokens read from a prompt cache */
  cached_tokens?: number;
  /** Input tokens written to a prompt cache */
  cache_creation_tokens?: number;
  /** Web searches the provider ran. Their fee is not in `cost` unless the provider reports it. */
  web_search_requests?: number;
  cost?: number;
  input_cost?: number;
  output_cost?: number;
}

export interface Attachment {
  mimeType: string;
  data: string; // base64
  name?: string;
  [key: string]: unknown;
}

export interface ChatResponse {
  content: string | null;
  thinking?: ThinkingResult;
  /** @deprecated use thinking.text */
  reasoning?: string | null;
  tool_calls?: ToolCall[];
  usage?: Usage;
  finish_reason?: string | null;
  metadata?: Record<string, unknown>;
  attachments?: Attachment[];
  citations?: Citation[];
  webSources?: WebSource[];
}

export interface ProviderCapabilities {
  supportsVision(modelId: string): boolean;
  supportsTools(modelId: string): boolean;
  supportsStructuredOutput(modelId: string): boolean;
  supportsEmbeddings(modelId: string): boolean;
  supportsImageGeneration(modelId: string): boolean;
  supportsTranscription(modelId: string): boolean;
  supportsModeration(modelId: string): boolean;
  supportsReasoning(modelId: string): boolean;
  supportsDeveloperRole(modelId: string): boolean;
  supportsPrediction?(modelId: string): boolean;
  supportsTemperature?(modelId: string): boolean;
  supportsPromptCaching?(modelId: string): boolean;
  supportsToolChoice?(modelId: string): boolean;
  supportsWebSearch?(modelId: string): boolean;
  supportsVideoGeneration?(modelId: string): boolean;
  supportsMusicGeneration?(modelId: string): boolean;
  supportsSpeech?(modelId: string): boolean;
  getContextWindow(modelId: string): number | null;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  family: string;
  context_window: number | null;
  max_output_tokens: number | null;
  modalities: { input: string[]; output: string[] };
  capabilities: string[];
  pricing: unknown;
  metadata?: Record<string, unknown>;
}

export interface ImageRequest {
  model?: string;
  prompt: string;
  images?: string[]; // Source images (for edits or variations)
  mask?: string; // Mask image (for in-painting)
  size?: string;
  quality?: string;
  n?: number;
  headers?: Record<string, string>;
  requestTimeout?: number;
  [key: string]: unknown;
}

export interface ImageResponse {
  url?: string;
  data?: string; // base64
  mime_type?: string;
  revised_prompt?: string;
  /** Provider details, such as fal's request_id and seed */
  metadata?: Record<string, unknown>;
  /** What the request used, for recording spend. Set by providers that report it. */
  usage?: MediaUsage;
}

/**
 * What a media request (image, video, music or speech) used, so an app can record its spend.
 * `cost` is set when the provider reports it or when the model has a price in the PricingRegistry.
 */
export interface MediaUsage {
  provider: string;
  model: string;
  /** Pictures returned */
  images?: number;
  /** Seconds of video or audio returned, all items together */
  seconds?: number;
  /** Videos, tracks or recordings returned */
  count?: number;
  /** Characters of text read out */
  characters?: number;
  input_tokens?: number;
  output_tokens?: number;
  /** Cost in US dollars */
  cost?: number;
}

/**
 * A picture, as a local path, an http(s) URL, a data URL, or base64 bytes with their media type.
 */
export type MediaInput = string | { data: string; mimeType: string };

export interface VideoRequest {
  model?: string;
  prompt: string;
  /** The first frame */
  image?: MediaInput;
  /** The last frame, for models that support it */
  lastFrame?: MediaInput;
  /** Length in seconds, such as 4, 6 or 8 */
  durationSeconds?: number;
  /** Such as "9:16" or "16:9" */
  aspectRatio?: string;
  /** Such as "720p" or "1080p" */
  resolution?: string;
  /** Whether to generate sound. Off unless set. */
  generateAudio?: boolean;
  negativePrompt?: string;
  seed?: number;
  /** Time for the whole job: submit, wait and download, in ms. */
  requestTimeout?: number;
  /** First wait between status checks, in ms. */
  pollIntervalMs?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Provider-specific fields merged into the request body's parameters. */
  providerOptions?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface VideoResponse {
  /** base64 bytes */
  data?: string;
  /** Where to download the video, when the provider returns a link instead of bytes */
  url?: string;
  mime_type?: string;
  /** The provider's job or operation id */
  id?: string;
  usage?: MediaUsage;
  metadata?: Record<string, unknown>;
}

export interface MusicRequest {
  model?: string;
  prompt: string;
  negativePrompt?: string;
  seed?: number;
  /** Tracks to generate, where the model supports more than one */
  n?: number;
  requestTimeout?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Provider-specific fields merged into the request body's parameters. */
  providerOptions?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MusicResponse {
  /** base64 bytes */
  data?: string;
  url?: string;
  mime_type?: string;
  usage?: MediaUsage;
  metadata?: Record<string, unknown>;
}

export interface SpeechRequest {
  model?: string;
  /** The text to read out */
  input: string;
  /** The provider's name or id for a voice */
  voice?: string;
  /** Such as "mp3", "wav" or "pcm"; what is available depends on the provider */
  format?: string;
  /** The text's language, such as "ml" or "en", where the provider takes one */
  language?: string;
  /** 1 is the voice's normal pace */
  speed?: number;
  /** How to say it, such as "cheerful and friendly", where the model takes directions */
  instructions?: string;
  /** Also return when each word or character is spoken, where the provider can */
  timestamps?: "word" | "character";
  requestTimeout?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Provider-specific fields merged into the request body. */
  providerOptions?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SpeechTimestamp {
  text: string;
  /** In seconds from the start */
  start: number;
  end: number;
}

export interface SpeechResponse {
  /** base64 bytes */
  data?: string;
  url?: string;
  mime_type?: string;
  /** The voice that was used, when known */
  voice?: string;
  timestamps?: SpeechTimestamp[];
  usage?: MediaUsage;
  metadata?: Record<string, unknown>;
}

export interface TranscriptionRequest {
  model?: string;
  file: string;
  prompt?: string;
  language?: string;
  speakerNames?: string[];
  speakerReferences?: string[];
  requestTimeout?: number;
  /**
   * Granularity of timestamps in the response.
   * 'word' returns word-level timestamps (useful for subtitle generation).
   * Defaults to 'segment' if not specified.
   */
  timestamp_granularities?: ("word" | "segment")[];
}

export interface TranscriptionWord {
  word: string;
  start: number;
  end: number;
}

export interface TranscriptionSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
  words?: TranscriptionWord[];
  [key: string]: unknown;
}

export interface TranscriptionResponse {
  text: string;
  model: string;
  duration?: number;
  segments?: TranscriptionSegment[];
  words?: TranscriptionWord[];
  /** Provider details, such as fal's request_id */
  metadata?: Record<string, unknown>;
}

export interface ModerationRequest {
  input: string | string[];
  model?: string;
  requestTimeout?: number;
}

export interface ModerationResult {
  flagged: boolean;
  categories: Record<string, boolean>;
  category_scores: Record<string, number>;
}

export interface ModerationResponse {
  id: string;
  model: string;
  results: ModerationResult[];
}

export interface EmbeddingRequest {
  input: string | string[];
  model?: string;
  dimensions?: number;
  user?: string;
  requestTimeout?: number;
}

export interface EmbeddingVector {
  embedding: number[];
  index: number;
}

export interface EmbeddingResponse {
  vectors: number[][];
  model: string;
  input_tokens: number;
  dimensions: number;
}

export interface Provider {
  id: string; // "openai", "anthropic", "gemini", etc.
  chat(request: ChatRequest): Promise<ChatResponse>;
  stream?(request: ChatRequest): AsyncIterable<ChatChunk>;
  listModels?(): Promise<ModelInfo[]>;
  paint?(request: ImageRequest): Promise<ImageResponse>;
  /**
   * True when paint() is one HTTP request, so NodeLLM can apply the `mediaRetry` and
   * `mediaConcurrency` settings around it. Leave it out when paint() handles them itself or
   * starts a job that a retry would start, and charge, again.
   */
  singleCallImages?: boolean;
  /** Generates a video, waiting for the provider's job to finish. */
  generateVideo?(request: VideoRequest): Promise<VideoResponse>;
  /** Generates a music track. */
  generateMusic?(request: MusicRequest): Promise<MusicResponse>;
  /**
   * Whether speak() is one HTTP call, so `llm.speak` can apply `mediaRetry` and
   * `mediaConcurrency` around it. Leave it unset when speak() applies them itself.
   */
  singleCallSpeech?: boolean;
  /** Reads a text out. */
  speak?(request: SpeechRequest): Promise<SpeechResponse>;
  transcribe?(request: TranscriptionRequest): Promise<TranscriptionResponse>;
  moderate?(request: ModerationRequest): Promise<ModerationResponse>;
  embed?(request: EmbeddingRequest): Promise<EmbeddingResponse>;
  judge?(request: JudgmentRequest): Promise<JudgmentResponse>;
  /** Counts the input tokens a chat request would use, without generating a reply. */
  countTokens?(request: ChatRequest): Promise<{ input_tokens: number }>;
  defaultModel(feature?: string): string;
  /**
   * The model the registry knows a request's model as, for pricing: an Azure deployment's name
   * maps to the model it runs. Without it, a model is priced by its own name.
   */
  registryModel?(model: string): string;
  capabilities?: ProviderCapabilities;
  formatToolResultMessage(
    toolCallId: string,
    content: string,
    options?: { isError?: boolean }
  ): Message;
}

/** Input a judgment is asked about: text, or JSON-compatible structured data. */
export type JudgmentInput = string | JsonValue[] | { [key: string]: JsonValue };

export interface JudgmentRequest {
  model: string;
  input: JudgmentInput;
  /** Validated questions, in declaration order. */
  questions: NamedQuestion[];
  /** Provider-specific fields merged into the request body. */
  providerOptions?: Record<string, unknown>;
  requestTimeout?: number;
}

/** One answer as returned by a provider, before it is wrapped for the caller. */
export type JudgmentAnswerData =
  | { type: "probability"; probability: number }
  | {
      type: "choice";
      choice: string;
      probabilities: Record<string, number>;
      confidence: number;
    }
  | {
      type: "score";
      score: number;
      probabilities: Record<number, number>;
      confidence: number;
    };

export interface JudgmentResponse {
  /** The model that answered, which can be more specific than the one requested. */
  model: string;
  answers: Record<string, JudgmentAnswerData>;
  usage: Usage;
  raw?: unknown;
}
