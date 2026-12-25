import { ChatChunk, ChatRequest, ChatResponse, ThinkingResult } from "../Provider.js";
import { Message } from "../../chat/Message.js";
import { ToolCall } from "../../chat/Tool.js";
import {
  checkSearchOptions,
  Citation,
  searchUsage,
  sourcesFromCitations,
  uniqueSources,
  WebSource
} from "../../chat/WebSearch.js";
import { APIError } from "../../errors/index.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { streamSignal } from "../../utils/abort.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { readSse } from "../../utils/sse.js";
import { handleMistralError } from "./Errors.js";

interface ContentChunk {
  type: string;
  text?: string;
  title?: string;
  url?: string;
  thinking?: { type?: string; text?: string }[];
}

interface Entry {
  type: string;
  content?: string | ContentChunk[];
  tool_call_id?: string;
  name?: string;
  arguments?: string | Record<string, unknown>;
  /** What a search found: pages by id, as JSON text */
  info?: { result?: unknown };
}

interface ConversationUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  /** Tokens of search results the model read, billed as input and not in prompt_tokens */
  connector_tokens?: number | null;
  connectors?: Record<string, number> | null;
}

interface ConversationResponse {
  outputs?: Entry[];
  usage?: ConversationUsage;
}

/**
 * Chat through Mistral's Conversations API, the one its web search runs on. Nothing is stored
 * there: like every other NodeLLM chat, each request carries the conversation.
 */
export class MistralConversations {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async execute(request: ChatRequest): Promise<ChatResponse> {
    const response = await this.send(request, false);
    const json = (await response.json()) as ConversationResponse;
    logger.logResponse("Mistral", response.status, response.statusText, json);

    const answer = new Answer();
    const toolCalls: ToolCall[] = [];
    for (const entry of json.outputs ?? []) {
      if (entry.type === "message.output") answer.add(entry.content);
      else if (entry.type === "function.call") toolCalls.push(toolCall(entry));
      else if (entry.type === "tool.execution") answer.addFound(entry);
    }
    if (!answer.text && toolCalls.length === 0) {
      throw new Error("Mistral returned empty response");
    }

    const { citations, webSources } = answer;
    return {
      content: answer.text || null,
      tool_calls: toolCalls.length ? toolCalls : undefined,
      usage: usageOf(json.usage, request.model),
      finish_reason: toolCalls.length ? "tool_calls" : "stop",
      thinking: answer.thinking ? { text: answer.thinking } : undefined,
      reasoning: answer.thinking || null,
      ...(citations.length && { citations }),
      ...(webSources && { webSources })
    };
  }

  async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
    const abortController = new AbortController();
    const signal = streamSignal(request.signal, abortController.signal);
    const answer = new Answer();
    const calls = new Map<string, Entry & { arguments: string }>();
    let done = false;

    try {
      const response = await this.send({ ...request, signal }, true);
      if (!response.body) throw new Error("No response body for streaming");

      for await (const { event: name, data: text } of readSse(response.body)) {
        let data: Record<string, any>;
        try {
          data = JSON.parse(text);
        } catch {
          continue;
        }
        const type = data.type ?? name;

        if (type === "message.output.delta") {
          const { text: content, thinking } = answer.add(data.content);
          if (content || thinking) {
            yield { content, ...(thinking && { thinking: { text: thinking } as ThinkingResult }) };
          }
        } else if (type === "function.call.delta") {
          const known = calls.get(data.tool_call_id);
          if (known) known.arguments += data.arguments ?? "";
          else {
            calls.set(data.tool_call_id, {
              type: "function.call",
              tool_call_id: data.tool_call_id,
              name: data.name,
              arguments: data.arguments ?? ""
            });
          }
        } else if (type === "tool.execution.done") {
          answer.addFound(data as Entry);
        } else if (type === "conversation.response.error") {
          throw new APIError(
            data.message ?? "Stream error",
            typeof data.code === "number" ? data.code : response.status,
            data,
            "mistral",
            request.model
          );
        } else if (type === "conversation.response.done") {
          done = true;
          const { citations, webSources } = answer;
          if (webSources) {
            yield { content: "", ...(citations.length && { citations }), webSources };
          }
          const toolCalls = [...calls.values()].map(toolCall);
          yield {
            content: "",
            usage: usageOf(data.usage, request.model),
            finish_reason: toolCalls.length ? "tool_calls" : "stop",
            ...(toolCalls.length && { tool_calls: toolCalls }),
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

  private async send(request: ChatRequest, stream: boolean): Promise<Response> {
    const {
      model,
      messages,
      tools,
      temperature,
      max_tokens,
      response_format,
      tool_choice,
      webSearch = {},
      requestTimeout,
      signal,
      headers,
      thinking: _thinking,
      parallel_tool_calls: _parallel,
      prediction: _prediction,
      promptCache: _promptCache,
      ...rest
    } = request;
    checkSearchOptions("Mistral", webSearch, []);

    const instructions = messages
      .filter((message) => message.role === "system" || message.role === "developer")
      .map((message) => String(message.content ?? ""));
    if (response_format?.type === "json_schema") {
      instructions.push(
        `IMPORTANT: You must output strictly valid JSON conforming to the following schema:\n${JSON.stringify(response_format.json_schema?.schema, null, 2)}\n\nOutput only the JSON object.`
      );
    }

    const body = {
      model,
      inputs: messages.flatMap(entries),
      instructions: instructions.join("\n\n") || undefined,
      completion_args: {
        temperature,
        max_tokens,
        response_format: response_format
          ? { type: response_format.type === "text" ? "text" : "json_object" }
          : undefined,
        tool_choice: toolChoice(tool_choice)
      },
      tools: [...(tools ?? []), { type: "web_search", ...webSearch.providerOptions }],
      store: false,
      stream,
      ...rest
    };

    const url = `${this.baseUrl}/conversations`;
    logger.logRequest("Mistral", "POST", url, body);
    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          Accept: stream ? "text/event-stream" : "application/json",
          ...headers
        },
        body: JSON.stringify(body),
        signal
      },
      requestTimeout,
      { coverBody: !stream }
    );
    if (!response.ok) await handleMistralError(response, model);
    return response;
  }
}

/** The answer's text as it is put together, with each source placed after the text it backs. */
class Answer {
  text = "";
  thinking = "";
  readonly citations: Citation[] = [];
  private readonly found: WebSource[] = [];
  /** Where the text since the last run of sources starts */
  private start = 0;
  private end = 0;

  /** The pages the searches found, then any others the answer cites */
  get webSources(): WebSource[] | undefined {
    return uniqueSources([...this.found, ...(sourcesFromCitations(this.citations) ?? [])]);
  }

  addFound(search: Entry): void {
    let result = search.info?.result;
    if (typeof result === "string") {
      try {
        result = JSON.parse(result);
      } catch {
        return;
      }
    }
    if (!result || typeof result !== "object") return;
    for (const page of Object.values(result) as ({ url?: unknown; title?: unknown } | null)[]) {
      if (typeof page?.url !== "string" || !page.url) continue;
      this.found.push({
        url: page.url,
        ...(typeof page.title === "string" && page.title && { title: page.title })
      });
    }
  }

  add(content: Entry["content"]): { text: string; thinking: string } {
    const added = { text: "", thinking: "" };
    const chunks = typeof content === "string" ? [{ type: "text", text: content }] : content;
    for (const chunk of Array.isArray(chunks) ? chunks : chunks ? [chunks as ContentChunk] : []) {
      if (chunk.type === "text" && chunk.text) {
        if (this.end === this.text.length) this.start = this.end;
        this.text += chunk.text;
        added.text += chunk.text;
      } else if (chunk.type === "thinking") {
        const thought = (chunk.thinking ?? []).map((part) => part.text ?? "").join("");
        this.thinking += thought;
        added.thinking += thought;
      } else if (chunk.type === "tool_reference" && chunk.url) {
        this.end = this.text.length;
        this.citations.push({
          url: chunk.url,
          ...(chunk.title && { title: chunk.title }),
          ...(this.end > this.start && {
            text: this.text.slice(this.start, this.end),
            startIndex: this.start,
            endIndex: this.end
          })
        });
      }
    }
    return added;
  }
}

/** A message as the entries Conversations takes; the instructions go in a field of their own. */
function entries(message: Message): Record<string, unknown>[] {
  if (message.role === "system" || message.role === "developer") return [];
  if (message.role === "tool") {
    const { content } = message;
    return [
      {
        type: "function.result",
        tool_call_id: message.tool_call_id,
        result: typeof content === "string" ? content : JSON.stringify(content)
      }
    ];
  }
  const content = Array.isArray(message.content) ? message.content : String(message.content ?? "");
  return [
    ...(content.length ? [{ type: "message.input", role: message.role, content }] : []),
    ...(message.tool_calls ?? []).map((call) => ({
      type: "function.call",
      tool_call_id: call.id,
      name: call.function.name,
      arguments: call.function.arguments || "{}"
    }))
  ];
}

function toolCall(entry: Entry): ToolCall {
  const args = entry.arguments;
  return {
    id: entry.tool_call_id ?? "",
    type: "function",
    function: {
      name: entry.name ?? "",
      arguments: typeof args === "string" ? args || "{}" : JSON.stringify(args ?? {})
    }
  };
}

function toolChoice(choice: ChatRequest["tool_choice"]) {
  if (choice === "required") return "any";
  if (typeof choice === "string" && !["auto", "none", "any"].includes(choice)) {
    return { type: "function", function: { name: choice } };
  }
  return choice;
}

function usageOf(usage: ConversationUsage | undefined, model: string) {
  const input = (usage?.prompt_tokens ?? 0) + (usage?.connector_tokens ?? 0);
  const output = usage?.completion_tokens ?? 0;
  const searches =
    (usage?.connectors?.web_search ?? 0) + (usage?.connectors?.web_search_premium ?? 0);
  return ModelRegistry.calculateCost(
    {
      input_tokens: input,
      output_tokens: output,
      total_tokens: input + output,
      ...searchUsage(searches)
    },
    model,
    "mistral"
  );
}
