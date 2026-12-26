import { describe, expect, it } from "vitest";
import { ModelRegistry } from "../../../src/models/ModelRegistry.js";
import { AnthropicProvider } from "../../../src/providers/anthropic/AnthropicProvider.js";
import { AzureProvider } from "../../../src/providers/azure/AzureProvider.js";
import { DeepSeekProvider } from "../../../src/providers/deepseek/DeepSeekProvider.js";
import { GeminiProvider } from "../../../src/providers/gemini/GeminiProvider.js";
import { MistralProvider } from "../../../src/providers/mistral/MistralProvider.js";
import { OpenAIProvider } from "../../../src/providers/openai/OpenAIProvider.js";
import { OpenRouterProvider } from "../../../src/providers/openrouter/OpenRouterProvider.js";
import { Provider } from "../../../src/providers/Provider.js";
import { DEFAULT_VERTEX_MODELS } from "../../../src/providers/vertex/Capabilities.js";
import { XAIProvider } from "../../../src/providers/xai/XAIProvider.js";

const apiKey = "k";
const providers: Provider[] = [
  new OpenAIProvider({ apiKey }),
  new AnthropicProvider({ apiKey }),
  new GeminiProvider({ apiKey }),
  new XAIProvider({ apiKey }),
  new DeepSeekProvider({ apiKey }),
  new MistralProvider({ apiKey }),
  new OpenRouterProvider({ apiKey })
];

/** The registry's own entry: `find` also takes a model whose id only starts the same. */
const listed = (provider: string, id: string) =>
  ModelRegistry.all().find((model) => model.provider === provider && model.id === id);

// A provider retires its models, and a chat made without one then fails. This fails first, when
// a registry sync marks a default as delisted.
describe("default models", () => {
  it.each(providers.map((provider) => [provider.id.toLowerCase(), provider] as const))(
    "%s still serves its chat default, which takes tools",
    (id, provider) => {
      const model = listed(id, provider.defaultModel("chat"));
      expect(model).toBeDefined();
      expect(model?.metadata?.delisted).toBeUndefined();
      expect(model?.capabilities).toContain("tools");
    }
  );

  it("Gemini has defaults that embed and transcribe", () => {
    const gemini = new GeminiProvider({ apiKey });
    const embedding = gemini.defaultModel("embedding");
    const transcription = gemini.defaultModel("transcription");
    expect(gemini.capabilities.supportsEmbeddings(embedding)).toBe(true);
    expect(gemini.capabilities.supportsTranscription(transcription)).toBe(true);
    for (const id of [embedding, transcription]) {
      expect(listed("gemini", id)?.metadata?.delisted).toBeUndefined();
    }
  });

  it("Vertex AI still serves its chat default", () => {
    expect(listed("gemini", DEFAULT_VERTEX_MODELS.chat)?.metadata?.delisted).toBeUndefined();
  });

  it("Azure's stays a deployment name", () => {
    const azure = new AzureProvider({ apiKey, baseUrl: "https://r.openai.azure.com" });
    expect(azure.defaultModel("chat")).toBe("gpt-4o");
  });

  it("keeps the data of models a provider has retired, which others may still serve", () => {
    const retired = listed("openai", "gpt-5");
    expect(retired?.metadata?.delisted).toBeDefined();
    expect(retired?.pricing?.text_tokens?.standard?.input_per_million).toBeGreaterThan(0);
  });
});
