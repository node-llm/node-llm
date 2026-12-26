import {
  citationsFromAnnotations,
  sourcesFromCitations,
  UrlCitation
} from "../../chat/WebSearch.js";
import { readJsonEvents } from "../../utils/sse.js";
import { StreamedToolCalls, streamErrorResponse } from "../streaming.js";
import { ChatRequest, ChatChunk } from "../Provider.js";
import { logger } from "../../utils/logger.js";
import { handleDeepSeekError } from "./Errors.js";
import { deepSeekSearchTool } from "./Chat.js";
import { mapSystemMessages } from "../utils.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { streamSignal } from "../../utils/abort.js";

export class DeepSeekStreaming {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string
  ) {}

  async *execute(request: ChatRequest, controller?: AbortController): AsyncGenerator<ChatChunk> {
    const abortController = controller || new AbortController();
    const signal = streamSignal(request.signal, abortController.signal);
    const {
      model,
      messages,
      tools,
      max_tokens,
      response_format,
      thinking: _thinking,
      headers: _headers,
      requestTimeout,
      signal: _signal,
      webSearch,
      ...rest
    } = request;

    const mappedMessages = mapSystemMessages(messages, false);

    const body: Record<string, unknown> = {
      model,
      messages: mappedMessages,
      stream: true,
      ...rest
    };

    if (max_tokens) body.max_tokens = max_tokens;
    if (tools && tools.length > 0) body.tools = tools;
    if (webSearch) body.tools = [...(tools ?? []), deepSeekSearchTool(webSearch)];
    if (response_format) body.response_format = response_format;

    // DeepSeek (and most OpenAI compatible) supports include_usage
    body.stream_options = { include_usage: true };

    let done = false;
    let answer = "";
    const annotations: UrlCitation[] = [];
    const toolCalls = new StreamedToolCalls();

    try {
      const url = `${this.baseUrl}/chat/completions`;
      logger.logRequest("DeepSeek", "POST", url, body);

      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            ...request.headers
          },
          body: JSON.stringify(body),
          signal
        },
        requestTimeout,
        { coverBody: false }
      );

      if (!response.ok) {
        await handleDeepSeekError(response, model);
      }

      logger.debug("DeepSeek streaming started", {
        status: response.status,
        statusText: response.statusText
      });

      if (!response.body) {
        throw new Error("No response body for streaming");
      }

      for await (const json of readJsonEvents(response.body)) {
        if (json.error) {
          await handleDeepSeekError(streamErrorResponse(json.error, response.status), model);
        }

        const choice = json.choices?.[0];
        const delta = choice?.delta;
        if (choice?.finish_reason) yield { content: "", finish_reason: choice.finish_reason };
        const deltaReasoning = delta?.reasoning_content;
        if (delta?.content || deltaReasoning) {
          answer += delta.content ?? "";
          yield {
            content: delta.content || "",
            reasoning: deltaReasoning || "",
            thinking: deltaReasoning ? { text: deltaReasoning } : undefined
          };
        }
        if (delta?.annotations) annotations.push(...delta.annotations);
        if (delta?.tool_calls) toolCalls.add(delta.tool_calls);

        // Usually in a last chunk of its own, because of stream_options.include_usage.
        if (json.usage) {
          const usage = {
            input_tokens: json.usage.prompt_tokens,
            output_tokens: json.usage.completion_tokens,
            total_tokens: json.usage.total_tokens,
            cached_tokens: json.usage.prompt_cache_hit_tokens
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
