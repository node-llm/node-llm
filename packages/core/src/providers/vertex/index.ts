import { config as globalConfig } from "../../config.js";
import { ConfigurationError } from "../../errors/index.js";
import { providerRegistry } from "../registry.js";
import { VertexProvider } from "./VertexProvider.js";

export * from "./VertexProvider.js";
export { VertexAuth, GOOGLE_TOKEN_URL, CLOUD_PLATFORM_SCOPE } from "./Auth.js";
export type { ServiceAccountKey, VertexCredentials } from "./Auth.js";
export { vertexBaseUrl } from "./VertexClient.js";
export { VertexCapabilities, DEFAULT_VERTEX_MODELS } from "./Capabilities.js";

let registered = false;

/**
 * Register the Google Vertex AI provider.
 */
export function registerVertexProvider() {
  if (registered) return;

  providerRegistry.register("vertex", (config) => {
    const cfg = config || globalConfig;
    const credentials = cfg.vertexAccessToken
      ? { accessToken: cfg.vertexAccessToken }
      : cfg.vertexApiKey
        ? { apiKey: cfg.vertexApiKey }
        : cfg.vertexCredentials;

    if (!credentials) {
      throw new ConfigurationError(
        "Vertex AI credentials not found. Set 'vertexCredentials' to a service-account JSON key (or its file path), set GOOGLE_APPLICATION_CREDENTIALS, or set 'vertexAccessToken' or 'vertexApiKey'."
      );
    }

    return new VertexProvider({
      credentials,
      project: cfg.vertexProject,
      location: cfg.vertexLocation,
      region: cfg.vertexRegion,
      maxConcurrency: cfg.mediaConcurrency,
      retry: cfg.mediaRetry
    });
  });

  registered = true;
}
