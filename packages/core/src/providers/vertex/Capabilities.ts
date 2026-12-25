import { ModelRegistry } from "../../models/ModelRegistry.js";
import { ProviderCapabilities } from "../Provider.js";
import { Capabilities as Claude } from "../anthropic/Capabilities.js";
import { Capabilities as Gemini } from "../gemini/Capabilities.js";
import { MistralCapabilities as Mistral } from "../mistral/Capabilities.js";

export const DEFAULT_VERTEX_MODELS = {
  chat: "gemini-3.8-flash",
  image: "gemini-nano-banana-3",
  video: "veo-3.1-lite-generate-001",
  music: "lyria-002",
  speech: "gemini-3.8-flash-tts"
} as const;

export const VertexCapabilities = {
  supportsImageGeneration(model: string): boolean {
    return /nano-banana|-image|^imagen/.test(model);
  },
  supportsVideoGeneration(model: string): boolean {
    return /^veo-|^gemini-omni/.test(model);
  },
  supportsMusicGeneration(model: string): boolean {
    return /^lyria-/.test(model);
  },
  supportsSpeech(model: string): boolean {
    return /^gemini-.*-tts/.test(model);
  },
  isOmni(model: string): boolean {
    return /^gemini-omni/.test(model);
  }
};

type Publisher = "google" | "anthropic" | "mistralai" | "partner";

/** Who makes a model, which decides the format Vertex AI serves it in */
export function publisherOf(model: string): Publisher {
  if (model.includes("/")) return "partner";
  if (model.startsWith("claude-")) return "anthropic";
  if (/^(mistral|ministral|codestral|magistral|mathstral|pixtral|devstral|voxtral)/.test(model)) {
    return "mistralai";
  }
  return "google";
}

/** The id the model registry has: it writes Claude's dated ids with "-", Vertex AI with "@". */
export function registryModel(model: string): string {
  return model.replace("@", "-");
}

/** Whether a Google model answers in text, rather than making pictures, video or sound */
function isGeminiChat(model: string): boolean {
  return (
    publisherOf(model) === "google" &&
    !VertexCapabilities.supportsImageGeneration(model) &&
    !VertexCapabilities.supportsVideoGeneration(model) &&
    !VertexCapabilities.supportsMusicGeneration(model) &&
    !VertexCapabilities.supportsSpeech(model)
  );
}

type Check<T> = (model: string) => T;

/** Asks the capabilities of the model's publisher; `partner` answers for all the others. */
function byPublisher<T>(
  google: Check<T>,
  anthropic: Check<T>,
  mistral: Check<T>,
  partner: Check<T>
): Check<T> {
  return (model) => {
    const checks = { google, anthropic, mistralai: mistral, partner };
    return checks[publisherOf(model)](registryModel(model));
  };
}

/** What chat models can do on Vertex AI */
export const vertexChatCapabilities = {
  supportsVision: byPublisher(
    (m) => isGeminiChat(m) && Gemini.supportsVision(m),
    (m) => Claude.supportsVision(m),
    (m) => Mistral.supportsVision(m),
    (m) => /llama-(4|3\.2-90b)|-vl|kimi-k2\.5|gemma-[34]/.test(m)
  ),
  supportsTools: byPublisher(
    (m) => isGeminiChat(m) && Gemini.supportsTools(m),
    (m) => Claude.supportsTools(m),
    (m) => Mistral.supportsTools(m),
    () => true
  ),
  supportsStructuredOutput: byPublisher(
    (m) => isGeminiChat(m) && Gemini.supportsStructuredOutput(m),
    (m) => Claude.supportsJsonMode(m),
    (m) => Mistral.supportsStructuredOutput(m),
    () => true
  ),
  supportsReasoning: byPublisher(
    (m) => ModelRegistry.supports(m, "reasoning", "gemini"),
    (m) => ModelRegistry.supports(m, "reasoning", "anthropic"),
    (m) => Mistral.supportsReasoning(m),
    (m) => /gpt-oss|deepseek|thinking|glm-[5-9]/.test(m)
  ),
  supportsTemperature: byPublisher(
    (m) => Gemini.supportsTemperature(m),
    (m) => Claude.supportsTemperature(m),
    (m) => Mistral.supportsTemperature(m),
    () => true
  ),
  supportsToolChoice: byPublisher(
    isGeminiChat,
    () => true,
    () => true,
    () => true
  ),
  supportsPromptCaching: (model) => publisherOf(model) === "anthropic",
  // Mistral searches through its Conversations API, which Vertex AI doesn't serve.
  supportsWebSearch: byPublisher(
    (m) => Gemini.supportsWebSearch(m),
    (m) => Claude.supportsWebSearch(m),
    () => false,
    () => false
  ),
  getContextWindow: byPublisher<number | null>(
    (m) => (isGeminiChat(m) ? Gemini.getContextWindow(m) : null),
    (m) => Claude.getContextWindow(m),
    (m) => Mistral.getContextWindow(m),
    () => null
  )
} satisfies Partial<ProviderCapabilities>;
