import {
  citationsFromAnnotations,
  sourcesFromCitations,
  UrlCitation
} from "../../chat/WebSearch.js";
import { appendSseChunk } from "../../utils/sse.js";
import { ChatRequest, ChatChunk } from "../Provider.js";
import { APIError } from "../../errors/index.js";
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
    // Track tool calls being built across chunks
    const toolCallsMap = new Map<
      number,
      { id: string; type: string; function: { name: string; arguments: string } }
    >();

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

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done: readerDone } = await reader.read();
        if (readerDone) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer = appendSseChunk(buffer, chunk);

        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          let trimmed = line.trim();

          // Handle carriage returns
          if (trimmed.endsWith("\r")) {
            trimmed = trimmed.substring(0, trimmed.length - 1);
          }

          if (!trimmed.startsWith("data: ")) continue;

          const data = trimmed.replace("data: ", "").trim();
          if (data === "[DONE]") {
            done = true;

            // Their positions are in the whole answer, so they wait for its end.
            const citations = citationsFromAnnotations(annotations, answer);
            if (citations.length) {
              yield { content: "", citations, webSources: sourcesFromCitations(citations) };
            }

            // Yield final tool calls if any were accumulated
            if (toolCallsMap.size > 0) {
              const toolCalls = Array.from(toolCallsMap.values()).map((tc) => ({
                id: tc.id,
                type: "function" as const,
                function: {
                  name: tc.function.name,
                  arguments: tc.function.arguments
                }
              }));
              yield { content: "", tool_calls: toolCalls, done: true };
            }

            return;
          }

          try {
            const json = JSON.parse(data);

            // Check for errors in the data
            if (json.error) {
              throw new APIError("DeepSeek", response.status, json.error.message || "Stream error");
            }

            const delta = json.choices?.[0]?.delta;

            if (json.choices?.[0]?.finish_reason) {
              yield { content: "", finish_reason: json.choices[0].finish_reason };
            }
            const deltaContent = delta?.content;
            const deltaReasoning = delta?.reasoning_content;

            if (deltaContent || deltaReasoning) {
              yield {
                content: deltaContent || "",
                reasoning: deltaReasoning || "",
                thinking: deltaReasoning ? { text: deltaReasoning } : undefined
              };
            }

            if (delta?.content) answer += delta.content;
            if (delta?.annotations) annotations.push(...delta.annotations);

            // Handle tool calls delta
            if (delta?.tool_calls) {
              for (const toolCallDelta of delta.tool_calls) {
                const index = toolCallDelta.index;

                if (!toolCallsMap.has(index)) {
                  toolCallsMap.set(index, {
                    id: toolCallDelta.id || "",
                    type: "function",
                    function: {
                      name: toolCallDelta.function?.name || "",
                      arguments: toolCallDelta.function?.arguments || ""
                    }
                  });
                } else {
                  const existing = toolCallsMap.get(index)!;
                  if (toolCallDelta.id) existing.id = toolCallDelta.id;
                  if (toolCallDelta.function?.name) {
                    existing.function.name += toolCallDelta.function.name;
                  }
                  if (toolCallDelta.function?.arguments) {
                    existing.function.arguments += toolCallDelta.function.arguments;
                  }
                }
              }
            }

            // Handle usage
            if (json.usage) {
              const usage = {
                input_tokens: json.usage.prompt_tokens,
                output_tokens: json.usage.completion_tokens,
                total_tokens: json.usage.total_tokens,
                cached_tokens: json.usage.prompt_cache_hit_tokens
              };
              yield { content: "", usage };
            }
          } catch (e) {
            // Re-throw APIError
            if (e instanceof APIError) throw e;
            // Ignore other parse errors
          }
        }
      }
      done = true;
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
