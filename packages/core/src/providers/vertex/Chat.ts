import { ChatChunk, ChatRequest, ChatResponse } from "../Provider.js";
import { AuthenticationError, UnsupportedFeatureError } from "../../errors/index.js";
import { AnthropicApi } from "../anthropic/Api.js";
import { AnthropicChat } from "../anthropic/Chat.js";
import { handleAnthropicError } from "../anthropic/Errors.js";
import { AnthropicStreaming } from "../anthropic/Streaming.js";
import { GeminiApi } from "../gemini/Api.js";
import { GeminiChat } from "../gemini/Chat.js";
import { GeminiStreaming } from "../gemini/Streaming.js";
import { MistralChat } from "../mistral/Chat.js";
import { MistralStreaming } from "../mistral/Streaming.js";
import { OpenAIProvider } from "../openai/OpenAIProvider.js";
import { publisherOf, registryModel } from "./Capabilities.js";
import { VertexClient } from "./VertexClient.js";

/** The body field that names the API's version, which Anthropic's own API takes as a header */
const ANTHROPIC_VERSION = "vertex-2023-10-16";

interface Handler {
  execute(request: ChatRequest): Promise<ChatResponse>;
  stream(request: ChatRequest): AsyncGenerator<ChatChunk>;
  countTokens?(request: ChatRequest): Promise<{ input_tokens: number }>;
}

/**
 * Chat on Vertex AI, which serves each publisher's models in the publisher's own format: Gemini,
 * Claude and Mistral as their own APIs do, and the others (Llama, DeepSeek, Qwen and more, with
 * ids such as `meta/llama-4-maverick-17b-128e-instruct-maas`) through Chat Completions.
 */
export class VertexChat {
  constructor(
    private readonly client: VertexClient,
    private readonly location: string,
    /** For Mistral's models, which the global location doesn't serve */
    private readonly region: string
  ) {}

  async execute(request: ChatRequest): Promise<ChatResponse> {
    const { handler, forwarded } = this.route(request);
    return handler.execute(forwarded);
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    const { handler, forwarded } = this.route(request);
    yield* handler.stream(forwarded);
  }

  async countTokens(request: ChatRequest): Promise<{ input_tokens: number }> {
    const { handler, forwarded } = this.route(request);
    if (!handler.countTokens) {
      throw new UnsupportedFeatureError("vertex", `countTokens with ${request.model}`);
    }
    return handler.countTokens(forwarded);
  }

  /** The publisher's handler, and the request as it takes it. */
  private route(request: ChatRequest): { handler: Handler; forwarded: ChatRequest } {
    // `location` names where this request runs, as it does for pictures; it isn't sent.
    const { location: asked, ...forwarded } = request as ChatRequest & { location?: string };
    const location = asked ?? this.location;
    switch (publisherOf(request.model)) {
      case "google":
        return { handler: this.gemini(location), forwarded };
      case "anthropic":
        return {
          handler: this.claude(location, request.model),
          forwarded: { ...forwarded, model: registryModel(request.model) }
        };
      case "mistralai":
        return { handler: this.mistral(asked ?? this.region, request.model), forwarded };
      default:
        return { handler: this.partner(location), forwarded };
    }
  }

  private gemini(location: string): Handler {
    const api: GeminiApi = {
      provider: "vertex",
      searchExcludesDomains: true,
      countBody: (_model, payload) => payload,
      send: (method, payload, { model, headers, signal, requestTimeout }) => {
        const stream = method === "streamGenerateContent";
        const url = this.client.modelUrl(location, model, method, "v1beta1");
        return this.client.open(stream ? `${url}?alt=sse` : url, payload, {
          model,
          headers,
          signal,
          timeoutMs: requestTimeout,
          stream
        });
      }
    };
    const chat = new GeminiChat("", "", api);
    const streaming = new GeminiStreaming("", "", api);
    return {
      execute: (request) => chat.execute(request),
      stream: (request) => streaming.execute(request),
      countTokens: (request) => chat.countTokens(request)
    };
  }

  private claude(location: string, model: string): Handler {
    // Vertex AI writes a dated id with "@", where Anthropic's own API has "-".
    const vertexModel = model.replace(/-(\d{8})$/, "@$1");
    const open = (path: string, body: object, request: ChatRequest, stream = false) =>
      this.client.open(
        this.client.modelUrl(location, path, stream ? "streamRawPredict" : "rawPredict", {
          publisher: "anthropic"
        }),
        { ...body, anthropic_version: ANTHROPIC_VERSION },
        {
          model: vertexModel,
          headers: request.headers,
          signal: request.signal,
          timeoutMs: request.requestTimeout,
          stream,
          onError: (response) => handleAnthropicError(response, vertexModel, "vertex")
        }
      );
    const api: AnthropicApi = {
      provider: "vertex",
      send: ({ model: _model, ...body }, request) =>
        open(vertexModel, body, request, !!body.stream),
      countTokens: (body, request) => open("count-tokens", { ...body, model: vertexModel }, request)
    };
    const chat = new AnthropicChat("", "", api);
    const streaming = new AnthropicStreaming("", "", api);
    return {
      execute: (request) => chat.execute(request),
      stream: (request) => streaming.execute(request),
      countTokens: (request) => chat.countTokens(request)
    };
  }

  /**
   * A handler made for one token, which it signs its own requests with. When Vertex AI refuses the
   * token (401), it signs in again once, as `VertexClient.open` does for the other handlers.
   */
  private signed(handlerFor: (token: string) => Handler): Handler {
    const { client } = this;
    const handler = async () => handlerFor(await client.accessToken());
    const refused = (error: unknown) => {
      if (!(error instanceof AuthenticationError) || error.status !== 401) return false;
      client.forgetToken();
      return true;
    };
    return {
      async execute(request) {
        const first = await handler();
        try {
          return await first.execute(request);
        } catch (error) {
          if (!refused(error)) throw error;
        }
        return (await handler()).execute(request);
      },
      async *stream(request) {
        const first = await handler();
        let started = false;
        try {
          for await (const chunk of first.stream(request)) {
            started = true;
            yield chunk;
          }
          return;
        } catch (error) {
          if (started || !refused(error)) throw error;
        }
        yield* (await handler()).stream(request);
      }
    };
  }

  private mistral(location: string, model: string): Handler {
    const url = (method: string) =>
      this.client.modelUrl(location, model, method, { publisher: "mistralai" });
    return this.signed((token) => {
      const chat = new MistralChat("", token, url("rawPredict"));
      const streaming = new MistralStreaming("", token, url("streamRawPredict"));
      return {
        execute: (request) => chat.execute(request),
        stream: (request) => streaming.execute(request)
      };
    });
  }

  private partner(location: string): Handler {
    const baseUrl = this.client.projectUrl(location, "endpoints/openapi", "v1beta1");
    return this.signed((apiKey) => {
      const provider = new VertexPartnerProvider({ apiKey, baseUrl });
      return {
        execute: (request) => provider.chat(request),
        stream: (request) => provider.stream(request)
      };
    });
  }
}

/** Vertex AI's Chat Completions endpoint, for the models it serves from other publishers */
class VertexPartnerProvider extends OpenAIProvider {
  public override get id(): string {
    return "vertex";
  }

  protected override usesResponsesApi(): boolean {
    return false;
  }

  protected override providerName(): string {
    return "Vertex AI";
  }
}
