import { checkApiBase } from "../apiBase.js";
import { config as globalConfig } from "../../config.js";
import { providerRegistry } from "../registry.js";
import { ElevenLabsProvider } from "./ElevenLabsProvider.js";

export * from "./ElevenLabsProvider.js";
export { DEFAULT_ELEVENLABS_SPEECH_MODEL, DEFAULT_ELEVENLABS_VOICE } from "./Speech.js";

let registered = false;

/**
 * Register the ElevenLabs provider.
 */
export function registerElevenLabsProvider() {
  if (registered) return;

  providerRegistry.register("elevenlabs", (config) => {
    const cfg = config || globalConfig;
    const apiKey = cfg.elevenlabsApiKey;

    if (!apiKey) {
      throw new Error(
        "ElevenLabs API key not found. Please provide 'elevenlabsApiKey' in config or set ELEVENLABS_API_KEY environment variable."
      );
    }

    return new ElevenLabsProvider({
      apiKey,
      baseUrl: checkApiBase("elevenlabsApiBase", cfg.elevenlabsApiBase, {
        security: cfg.apiBaseSecurity,
        example: "https://api.elevenlabs.io",
        endpoints: /\/v1$/
      })
    });
  });

  registered = true;
}
