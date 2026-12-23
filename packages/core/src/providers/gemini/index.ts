import { checkApiBase } from "../apiBase.js";
import { config as globalConfig } from "../../config.js";
import { providerRegistry } from "../registry.js";
import { GeminiProvider } from "./GeminiProvider.js";

let registered = false;

/**
 * Idempotent registration of the Gemini provider.
 * Automatically called when using createLLM({ provider: 'gemini' })
 */
export function registerGeminiProvider() {
  if (registered) return;

  providerRegistry.register("gemini", (config) => {
    const cfg = config || globalConfig;
    const apiKey = cfg.geminiApiKey;

    if (!apiKey) {
      throw new Error("geminiApiKey is not set in config or GEMINI_API_KEY environment variable");
    }

    return new GeminiProvider({
      apiKey,
      maxConcurrency: cfg.mediaConcurrency,
      retry: cfg.mediaRetry,
      baseUrl: checkApiBase("geminiApiBase", cfg.geminiApiBase, {
        security: cfg?.apiBaseSecurity,
        example: "https://generativelanguage.googleapis.com/v1beta",
        endpoints: /\/models(?:\/.*)?$/
      })
    });
  });

  registered = true;
}

/**
 * Alias for registerGeminiProvider for internal use.
 */
export const ensureGeminiRegistered = registerGeminiProvider;

export * from "./GeminiProvider.js";
