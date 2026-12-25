export interface ModelPricing {
  text_tokens?: {
    standard?: {
      input_per_million?: number;
      cached_input_per_million?: number;
      cache_write_per_million?: number;
      output_per_million?: number;
      reasoning_output_per_million?: number;
    };
    batch?: {
      input_per_million?: number;
      cached_input_per_million?: number;
      cache_write_per_million?: number;
      output_per_million?: number;
      reasoning_output_per_million?: number;
    };
  };
  images?: {
    standard?: {
      input?: number;
      output?: number;
    };
    batch?: {
      input?: number;
      output?: number;
    };
  };
  audio_tokens?: {
    standard?: {
      input_per_million?: number;
      output_per_million?: number;
    };
  };
  /** Prices for generated media, in US dollars */
  media?: {
    /** Per picture returned */
    per_image?: number;
    /** Per second of video or audio returned */
    per_second?: number;
    /** Per video or track returned */
    per_item?: number;
    /** Per million characters of text read out */
    per_million_characters?: number;
  };
}

/**
 * A thinking control a model accepts, as published by models.dev.
 * e.g. { type: "effort", values: ["low", "high"] } or { type: "budget_tokens", min: 1024 }.
 */
export interface ReasoningOption {
  type: "effort" | "budget_tokens" | "toggle" | (string & {});
  values?: string[];
  min?: number;
  max?: number;
  default?: string | number;
}

export interface Model {
  id: string;
  name: string;
  provider: ProviderName;
  family?: string | null;
  created_at?: string | null;
  context_window?: number | null;
  max_output_tokens?: number | null;
  knowledge_cutoff?: string | null;
  modalities: {
    input: string[];
    output: string[];
  };
  capabilities: string[];
  pricing?: ModelPricing;
  metadata?: Record<string, unknown>;
}

export type ProviderName =
  | "openai"
  | "anthropic"
  | "gemini"
  | "deepseek"
  | "openrouter"
  | "ollama"
  | "mistral"
  | "azure"
  | (string & {});

export type ModelCapability =
  | "streaming"
  | "function_calling"
  | "structured_output"
  | "predicted_outputs"
  | "distillation"
  | "fine_tuning"
  | "batch"
  | "realtime"
  | "image_generation"
  | "speech_generation"
  | "transcription"
  | "translation"
  | "citations"
  | "reasoning"
  | "caching"
  | "moderation"
  | "json_mode"
  | "vision"
  | "chat"
  | "tools";

export type ModelModality =
  | "text"
  | "image"
  | "audio"
  | "pdf"
  | "video"
  | "file"
  | "embeddings"
  | "moderation";
