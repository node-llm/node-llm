import { ChatChunk, ChatRequest, ChatResponse } from "../Provider.js";
import { Message } from "../../chat/Message.js";
import { ContentPart } from "../../chat/Content.js";
import { ToolCall } from "../../chat/Tool.js";
import { Capabilities } from "./Capabilities.js";
import { handleOpenAIError } from "./Errors.js";
import {
  approximateLocation,
  checkSearchOptions,
  Citation,
  citationsFromAnnotations,
  searchUsage,
  sourcesFromCitations,
  uniqueSources,
  UrlCitation,
  WebSearchOptions,
  WebSource
} from "../../chat/WebSearch.js";
import { streamSignal } from "../../utils/abort.js";
import { readSse } from "../../utils/sse.js";
import { streamErrorResponse } from "../streaming.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { buildUrl } from "./utils.js";
import { logger } from "../../utils/logger.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { enforceStrictSchema } from "../../schema/strict.js";

type ResponsesInputItem = Record<string, unknown>;

interface ResponsesOutputItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: { type: string; text?: string; annotations?: UrlCitation[] }[];
  /** What a web_search_call did: searched, or opened a page it found */
  action?: { type?: string; sources?: { url?: string; title?: string }[] };
}

export interface ResponsesResult {
  status?: string;
  error?: { message?: string } | null;
  incomplete_details?: { reason?: string } | null;
  /** How many searches OpenAI billed */
  tool_usage?: { web_search?: { num_requests?: number } };
  output?: ResponsesOutputItem[];
  usage?: {
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    input_tokens_details?: { cached_tokens?: number };
    output_tokens_details?: { reasoning_tokens?: number };
    /** How many searches ran, as xAI and DeepSeek report it */
    server_side_tool_usage_details?: { web_search_calls?: number };
    server_tool_use?: { tool_search?: number };
  };
}

/**
 * Some OpenAI models only accept function tools through the Responses API: Chat Completions
 * rejects them ("use /v1/responses"). Requests that would fail that way go here; everything else
 * keeps using Chat Completions.
 */
export function needsResponsesApi(request: ChatRequest, baseUrl: string): boolean {
  return (
    baseUrl.includes("api.openai.com") &&
    !!request.tools?.length &&
    Capabilities.needsResponsesForTools(request.model)
  );
}

function contentParts(content: string | ContentPart[] | null | undefined, role: string) {
  if (content === null || content === undefined) return "";
  if (typeof content === "string") return content;

  const textType = role === "assistant" ? "output_text" : "input_text";
  return content.flatMap((part): Record<string, string>[] => {
    if (part.type === "text") return [{ type: textType, text: part.text }];
    if (part.type === "image_url") return [{ type: "input_image", image_url: part.image_url.url }];
    return [];
  });
}

/** Chat Completions messages as Responses input items: tool calls and results become items. */
function inputItems(messages: Message[]): ResponsesInputItem[] {
  return messages.flatMap((message): ResponsesInputItem[] => {
    if (message.role === "tool") {
      return [
        {
          type: "function_call_output",
          call_id: message.tool_call_id,
          output:
            typeof message.content === "string" ? message.content : JSON.stringify(message.content)
        }
      ];
    }

    const items: ResponsesInputItem[] = [];
    const content = contentParts(message.content as string | ContentPart[] | null, message.role);
    if (content !== "" && !(Array.isArray(content) && content.length === 0)) {
      items.push({ role: message.role, content });
    }
    for (const call of message.tool_calls ?? []) {
      items.push({
        type: "function_call",
        call_id: call.id,
        name: call.function.name,
        arguments: call.function.arguments
      });
    }
    return items;
  });
}

function toolChoice(choice: ChatRequest["tool_choice"]) {
  if (choice === undefined) return undefined;
  if (typeof choice === "string") return choice;
  const name = (choice as { function?: { name?: string } }).function?.name;
  return name ? { type: "function", name } : choice;
}

function textFormat(format: ChatRequest["response_format"]) {
  if (!format) return undefined;
  if (format.type === "json_schema" && format.json_schema) {
    const { name, schema, strict } = format.json_schema;
    return {
      type: "json_schema",
      name: name ?? "response",
      schema: strict === true ? enforceStrictSchema(schema as Record<string, unknown>) : schema,
      strict
    };
  }
  return { type: format.type };
}

/**
 * Where Responses requests go and how they are signed: OpenAI's own API, or a provider serving
 * the same API under another address, such as an Azure resource.
 */
export interface ResponsesTarget {
  id: string;
  responsesBase(): string;
  /** The model the registry prices the request's model as */
  registryModel(model: string): string;
  headers(): Record<string, string>;
  /** The name the API knows the model by, such as an Azure deployment's name */
  responsesModel(model: string): string;
  /** What differs from OpenAI's own API, for the other providers that serve this one */
  responsesDialect?: ResponsesDialect;
}

export interface ResponsesDialect {
  /** The provider's name in logs and errors */
  name: string;
  handleError(response: Response, model: string): Promise<never>;
  /** Fields to add to a request that searches the web */
  webSearch(options: WebSearchOptions): Record<string, unknown> & { tool: Record<string, unknown> };
}

const openAIDialect: ResponsesDialect = {
  name: "OpenAI",
  handleError: handleOpenAIError,
  webSearch: (options) => ({
    tool: {
      type: "web_search",
      ...((options.allowedDomains || options.blockedDomains) && {
        filters: {
          allowed_domains: options.allowedDomains,
          blocked_domains: options.blockedDomains
        }
      }),
      user_location: approximateLocation(options)
    },
    include: ["web_search_call.action.sources"],
    ...(options.maxUses !== undefined && { max_tool_calls: options.maxUses })
  })
};

/** xAI's and DeepSeek's search: the filters OpenAI has, without its other request fields. */
export function searchDialect(
  name: string,
  handleError: ResponsesDialect["handleError"],
  blockedField: string
): ResponsesDialect {
  return {
    name,
    handleError,
    webSearch: (options) => {
      checkSearchOptions(name, options, ["allowedDomains", "blockedDomains", "userLocation"]);
      return {
        tool: {
          type: "web_search",
          ...((options.allowedDomains || options.blockedDomains) && {
            filters: {
              allowed_domains: options.allowedDomains,
              [blockedField]: options.blockedDomains
            }
          }),
          user_location: approximateLocation(options)
        }
      };
    }
  };
}

/**
 * Chat through OpenAI's Responses API, for requests Chat Completions can't serve. Nothing is
 * stored on OpenAI's side: like every other NodeLLM chat, each request carries the conversation.
 */
export class OpenAIResponses {
  private readonly dialect: ResponsesDialect;

  constructor(private readonly target: ResponsesTarget) {
    this.dialect = target.responsesDialect ?? openAIDialect;
  }

  private async send(request: ChatRequest, stream: boolean): Promise<Response> {
    const {
      model,
      messages,
      tools,
      temperature: _temperature,
      max_tokens,
      response_format,
      thinking,
      headers: _headers,
      requestTimeout: _requestTimeout,
      signal,
      prediction: _prediction,
      tool_choice,
      parallel_tool_calls,
      webSearch,
      promptCache: _promptCache,
      ...rest
    } = request;

    const body: Record<string, unknown> = {
      model: this.target.responsesModel(model),
      input: inputItems(messages),
      store: false,
      ...(stream && { stream: true }),
      ...rest
    };

    const knownModel = this.target.registryModel(model);
    const temperature = Capabilities.normalizeTemperature(request.temperature, knownModel);
    if (temperature !== undefined && temperature !== null) body.temperature = temperature;
    if (max_tokens) body.max_output_tokens = max_tokens;
    if (parallel_tool_calls !== undefined) body.parallel_tool_calls = parallel_tool_calls;
    if (thinking?.effort && thinking.effort !== "none")
      body.reasoning = { effort: thinking.effort };

    if (tools?.length) {
      body.tools = tools.map((tool) => ({
        type: "function",
        name: tool.function.name,
        description: tool.function.description,
        parameters:
          tool.function.strict === true
            ? enforceStrictSchema(tool.function.parameters as Record<string, unknown>)
            : tool.function.parameters,
        ...(tool.function.strict !== undefined ? { strict: tool.function.strict } : {})
      }));
    }
    if (webSearch) {
      const { tool, ...fields } = this.dialect.webSearch(webSearch);
      body.tools = [
        ...((body.tools as unknown[]) ?? []),
        { ...tool, ...webSearch.providerOptions }
      ];
      Object.assign(body, fields);
    }
    const choice = toolChoice(tool_choice);
    if (choice !== undefined) body.tool_choice = choice;
    const format = textFormat(response_format);
    if (format) body.text = { format };

    const url = buildUrl(this.target.responsesBase(), "/responses");
    logger.logRequest(this.dialect.name, "POST", url, body);

    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          ...this.target.headers(),
          ...request.headers
        },
        body: JSON.stringify(body),
        signal
      },
      request.requestTimeout,
      { coverBody: !stream }
    );

    if (!response.ok) {
      await this.dialect.handleError(response, model);
    }
    return response;
  }

  async execute(request: ChatRequest): Promise<ChatResponse> {
    const response = await this.send(request, false);
    const json = (await response.json()) as ResponsesResult;
    logger.logResponse(this.dialect.name, response.status, response.statusText, json);
    return this.parse(json, request.model);
  }

  /**
   * Text and reasoning summaries as they come; tool calls, citations and usage from the whole
   * reply, which the last event carries.
   */
  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    const abortController = new AbortController();
    const signal = streamSignal(request.signal, abortController.signal);
    let done = false;
    let sentText = false;

    try {
      const response = await this.send({ ...request, signal }, true);
      if (!response.body) throw new Error("No response body for streaming");

      for await (const { data } of readSse(response.body)) {
        let event: {
          type?: string;
          delta?: string;
          message?: string;
          code?: string;
          error?: { message?: string };
          response?: ResponsesResult;
        };
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }

        if (event.type === "response.output_text.delta" && event.delta) {
          sentText = true;
          yield { content: event.delta };
        } else if (
          (event.type === "response.reasoning_summary_text.delta" ||
            event.type === "response.reasoning_text.delta") &&
          event.delta
        ) {
          yield { content: "", thinking: { text: event.delta } };
        } else if (event.type === "response.failed" || event.type === "error") {
          const error = event.response?.error ?? event.error ?? event;
          // An event of type "error" is the error itself, and its type says nothing more.
          const detail = error === event ? { message: event.message, code: event.code } : error;
          const failed = streamErrorResponse(detail, response.status);
          await this.dialect.handleError(failed, request.model);
        } else if (event.type === "response.completed" || event.type === "response.incomplete") {
          done = true;
          const {
            content,
            thinking,
            reasoning: _reasoning,
            ...reply
          } = this.parse(event.response ?? {}, request.model);
          yield {
            ...reply,
            content: sentText ? "" : (content ?? ""),
            // Its text has been sent; the token count has not.
            thinking: thinking?.tokens ? { tokens: thinking.tokens } : undefined,
            done: true
          };
          return;
        }
      }
      done = true;
    } catch (e) {
      // Graceful exit on abort
      if (e instanceof Error && e.name === "AbortError") return;
      throw e;
    } finally {
      // Cleanup: abort if user breaks early
      if (!done) abortController.abort();
    }
  }

  private parse(json: ResponsesResult, model: string): ChatResponse {
    const knownModel = this.target.registryModel(model);
    const output = json.output ?? [];

    let text = "";
    const citations: Citation[] = [];
    for (const item of output) {
      if (item.type !== "message") continue;
      for (const part of item.content ?? []) {
        if (part.type !== "output_text") continue;
        const partText = part.text ?? "";
        citations.push(...citationsFromAnnotations(part.annotations, partText, text.length));
        text += partText;
      }
    }

    const searches = output.filter((item) => item.type === "web_search_call");
    const sources: WebSource[] = searches.flatMap((item) =>
      (item.action?.sources ?? []).flatMap(({ url, title }) => (url ? [{ url, title }] : []))
    );
    // A search's own list has addresses only; the citations know the titles.
    const webSources = uniqueSources([...sources, ...(sourcesFromCitations(citations) ?? [])]);
    const searchCount =
      json.tool_usage?.web_search?.num_requests ??
      json.usage?.server_side_tool_usage_details?.web_search_calls ??
      json.usage?.server_tool_use?.tool_search ??
      searches.filter((item) => (item.action?.type ?? "search") === "search").length;

    const toolCalls: ToolCall[] = output
      .filter((item) => item.type === "function_call")
      .map((item) => ({
        id: item.call_id ?? "",
        type: "function",
        function: { name: item.name ?? "", arguments: item.arguments ?? "{}" }
      }));

    if (!text && toolCalls.length === 0) {
      throw new Error(`${this.dialect.name} returned empty response`);
    }

    const usage = json.usage
      ? ModelRegistry.calculateCost(
          {
            input_tokens: json.usage.input_tokens,
            output_tokens: json.usage.output_tokens,
            total_tokens: json.usage.total_tokens,
            cached_tokens: json.usage.input_tokens_details?.cached_tokens,
            reasoning_tokens: json.usage.output_tokens_details?.reasoning_tokens,
            ...searchUsage(searchCount)
          },
          knownModel,
          this.target.id
        )
      : undefined;
    const reasoningTokens = json.usage?.output_tokens_details?.reasoning_tokens;

    return {
      content: text || null,
      tool_calls: toolCalls.length ? toolCalls : undefined,
      usage,
      thinking: reasoningTokens ? { tokens: reasoningTokens } : undefined,
      ...(json.incomplete_details?.reason && { finish_reason: json.incomplete_details.reason }),
      ...(citations.length && { citations }),
      ...(webSources && { webSources })
    };
  }
}
