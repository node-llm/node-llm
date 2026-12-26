import { readJsonEvents } from "../../utils/sse.js";
import { StreamedToolCalls, streamErrorResponse } from "../streaming.js";
import { ChatRequest, ChatChunk } from "../Provider.js";
import { logger } from "../../utils/logger.js";
import { handleXAIError } from "./Errors.js";
import { mapSystemMessages } from "../utils.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { streamSignal } from "../../utils/abort.js";

export class XAIStreaming {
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
    if (response_format) body.response_format = response_format;

    // xAI supports include_usage
    body.stream_options = { include_usage: true };

    let done = false;
    const toolCalls = new StreamedToolCalls();

    try {
      const url = `${this.baseUrl}/chat/completions`;
      logger.logRequest("xAI", "POST", url, body);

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
        await handleXAIError(response, model);
      }

      logger.debug("xAI streaming started", {
        status: response.status,
        statusText: response.statusText
      });

      if (!response.body) {
        throw new Error("No response body for streaming");
      }

      for await (const json of readJsonEvents(response.body)) {
        if (json.error) {
          await handleXAIError(streamErrorResponse(json.error, response.status), model);
        }

        const choice = json.choices?.[0];
        const delta = choice?.delta;
        if (choice?.finish_reason) yield { content: "", finish_reason: choice.finish_reason };
        if (delta?.content) yield { content: delta.content };
        if (delta?.reasoning_content) {
          yield { content: "", thinking: { text: delta.reasoning_content } };
        }
        if (delta?.tool_calls) toolCalls.add(delta.tool_calls);

        // Usually in a last chunk of its own, because of stream_options.include_usage.
        if (json.usage) {
          const usage = {
            input_tokens: json.usage.prompt_tokens,
            output_tokens: json.usage.completion_tokens,
            total_tokens: json.usage.total_tokens,
            cached_tokens: json.usage.prompt_tokens_details?.cached_tokens
          };
          yield { content: "", usage };
        }
      }
      // The stream is over here whether or not it ended with [DONE], which some servers leave out.
      done = true;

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
