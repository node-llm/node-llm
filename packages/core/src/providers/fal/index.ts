import { checkApiBase } from "../apiBase.js";
import { config as globalConfig } from "../../config.js";
import { providerRegistry } from "../registry.js";
import { FalProvider } from "./FalProvider.js";

export * from "./FalProvider.js";
export * from "./Capabilities.js";
export * from "./Image.js";
export * from "./Transcription.js";
export * from "./Speech.js";
export { FalQueue, FalTimeoutError } from "./Queue.js";
export type { FalQueueOptions, FalQueueResult, FalRunOptions } from "./Queue.js";

let registered = false;

/**
 * Register the fal.ai provider.
 */
export function registerFalProvider() {
  if (registered) return;

  providerRegistry.register("fal", (config) => {
    const cfg = config || globalConfig;
    const apiKey = cfg.falApiKey;

    if (!apiKey) {
      throw new Error(
        "fal API key not found. Please provide 'falApiKey' in config or set FAL_KEY environment variable."
      );
    }

    return new FalProvider({
      apiKey,
      baseUrl: checkApiBase("falApiBase", cfg.falApiBase, {
        security: cfg.apiBaseSecurity,
        example: "https://queue.fal.run"
      })
    });
  });

  registered = true;
}
