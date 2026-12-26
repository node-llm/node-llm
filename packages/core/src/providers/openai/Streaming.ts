import {
  citationsFromAnnotations,
  searchUsage,
  sourcesFromCitations,
  UrlCitation
} from "../../chat/WebSearch.js";
import { readJsonEvents } from "../../utils/sse.js";
import { StreamedToolCalls, streamErrorResponse } from "../streaming.js";
import { ChatRequest, ChatChunk } from "../Provider.js";
import { Capabilities } from "./Capabilities.js";
import { handleOpenAIError } from "./Errors.js";
import { buildUrl } from "./utils.js";
import { logger } from "../../utils/logger.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { streamSignal } from "../../utils/abort.js";

import { OpenAIProvider } from "./OpenAIProvider.js";
import { mapSystemMessages, normalizeOpenAIToolChoice } from "../utils.js";
import { enforceStrictSchema } from "../../schema/strict.js";

export class OpenAIStreaming {
  private readonly baseUrl: string;

  constructor(
    private readonly providerOrUrl: OpenAIProvider | string,
    private readonly apiKey: string
  ) {
    this.baseUrl = typeof providerOrUrl === "string" ? providerOrUrl : providerOrUrl.apiBase();
  }

  // A provider decides where its requests go and signs them; Azure, for one, routes by deployment
  // and wants an api-key header, not a bearer token.
  private url(): string {
    if (typeof this.providerOrUrl === "string") return buildUrl(this.baseUrl, "/chat/completions");
    return this.providerOrUrl.url("/chat/completions");
  }

  private authHeaders(): Record<string, string> {
    if (typeof this.providerOrUrl !== "string") return this.providerOrUrl.headers();
    return { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" };
  }

  async *execute(request: ChatRequest, controller?: AbortController): AsyncGenerator<ChatChunk> {
    const internalController = new AbortController();
    const abortController = controller || internalController;

    const signal = streamSignal(request.signal, abortController.signal);
    const knownModel =
      typeof this.providerOrUrl === "string"
        ? request.model
        : this.providerOrUrl.registryModel(request.model);
    const temperature = Capabilities.normalizeTemperature(request.temperature, knownModel);

    const isMainOpenAI = this.baseUrl.includes("api.openai.com");
    const supportsDeveloperRole =
      isMainOpenAI &&
      (typeof this.providerOrUrl === "string"
        ? Capabilities.supportsDeveloperRole(request.model)
        : this.providerOrUrl.capabilities?.supportsDeveloperRole(request.model));

    const mappedMessages = mapSystemMessages(request.messages, !!supportsDeveloperRole);

    const body: Record<string, unknown> = {
      model: request.model,
      messages: mappedMessages,
      stream: true
    };

    if (temperature !== undefined && temperature !== null) {
      body.temperature = temperature;
    }

    if (request.max_tokens) {
      if (Capabilities.needsMaxCompletionTokens(knownModel)) {
        body.max_completion_tokens = request.max_tokens;
      } else {
        body.max_tokens = request.max_tokens;
      }
    }

    if (request.response_format) {
      if (
        request.response_format.type === "json_schema" &&
        request.response_format.json_schema?.schema &&
        request.response_format.json_schema.strict === true
      ) {
        body.response_format = {
          type: "json_schema",
          json_schema: {
            ...request.response_format.json_schema,
            schema: enforceStrictSchema(
              request.response_format.json_schema.schema as Record<string, unknown>
            )
          }
        };
      } else {
        body.response_format = request.response_format;
      }
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((tool) => {
        if (tool.function.strict === true) {
          return {
            ...tool,
            function: {
              ...tool.function,
              parameters: enforceStrictSchema(tool.function.parameters as Record<string, unknown>)
            }
          };
        }
        return tool;
      });
    }
    const searchTool =
      request.webSearch && typeof this.providerOrUrl !== "string"
        ? this.providerOrUrl.webSearchTool(request.webSearch)
        : undefined;
    if (searchTool) body.tools = [...((body.tools as unknown[]) ?? []), searchTool];

    if (request.tool_choice) {
      body.tool_choice = normalizeOpenAIToolChoice(request.tool_choice);
    }

    if (request.parallel_tool_calls !== undefined) {
      body.parallel_tool_calls = request.parallel_tool_calls;
    }

    if (request.prediction) {
      body.prediction = {
        type: "content",
        content: request.prediction
      };
    }

    if (request.thinking?.effort && request.thinking.effort !== "none") {
      body.reasoning_effort = request.thinking.effort;
    }

    // Only reaches providers that declare supportsPromptCaching, such as OpenRouter for Claude.
    if (request.promptCache) {
      body.cache_control = { type: "ephemeral" };
    }

    body.stream_options = { include_usage: true };

    let done = false;
    let answer = "";
    const annotations: UrlCitation[] = [];
    const toolCalls = new StreamedToolCalls();

    try {
      const url = this.url();
      logger.logRequest("OpenAI", "POST", url, body);

      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: {
            ...this.authHeaders(),
            ...request.headers
          },
          body: JSON.stringify(body),
          signal
        },
        request.requestTimeout,
        { coverBody: false }
      );

      if (!response.ok) {
        await handleOpenAIError(response, request.model);
      }

      logger.debug("OpenAI streaming started", {
        status: response.status,
        statusText: response.statusText
      });

      if (!response.body) {
        throw new Error("No response body for streaming");
      }

      for await (const json of readJsonEvents(response.body)) {
        if (json.error) {
          await handleOpenAIError(streamErrorResponse(json.error, response.status), request.model);
        }

        const choice = json.choices?.[0];
        const delta = choice?.delta;
        if (choice?.finish_reason) yield { content: "", finish_reason: choice.finish_reason };
        if (delta?.content) {
          answer += delta.content;
          yield { content: delta.content };
        }

        // OpenRouter, Ollama and newer vLLM call it `reasoning`.
        const reasoning = delta?.reasoning_content ?? delta?.reasoning;
        if (reasoning && typeof reasoning === "string") {
          yield { content: "", thinking: { text: reasoning } };
        }
        if (delta?.annotations) annotations.push(...delta.annotations);
        if (delta?.tool_calls) toolCalls.add(delta.tool_calls);

        // Usually in a last chunk of its own, because of stream_options.include_usage.
        if (json.usage) {
          const usage = {
            input_tokens: json.usage.prompt_tokens,
            output_tokens: json.usage.completion_tokens,
            total_tokens: json.usage.total_tokens,
            cached_tokens: json.usage.prompt_tokens_details?.cached_tokens,
            reasoning_tokens: json.usage.completion_tokens_details?.reasoning_tokens,
            ...searchUsage(json.usage.server_tool_use_details?.web_search_requests)
          };
          yield { content: "", usage };
        }
      }
      // The stream is over here whether or not it ended with [DONE], which some servers leave out.
      done = true;

      // Their positions are in the whole answer, so they wait for its end.
      const citations = citationsFromAnnotations(annotations, answer);
      if (citations.length) {
        yield { content: "", citations, webSources: sourcesFromCitations(citations) };
      }

      const calls = toolCalls.result;
      if (calls.length) yield { content: "", tool_calls: calls, done: true };
    } catch (e) {
      // Graceful exit on abort
      if (e instanceof Error && e.name === "AbortError") {
        return;
      }
      throw e;
    } finally {
      // Cleanup: abort if user breaks early
      if (!done) {
        abortController.abort();
      }
    }
  }
}
