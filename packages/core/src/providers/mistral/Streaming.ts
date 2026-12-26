import { ChatRequest, ChatChunk } from "../Provider.js";
import { logger } from "../../utils/logger.js";
import { handleMistralError } from "./Errors.js";
import { answerToolResults } from "./utils.js";
import { mapSystemMessages } from "../utils.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { streamSignal } from "../../utils/abort.js";
import { readJsonEvents } from "../../utils/sse.js";
import { StreamedToolCalls, streamErrorResponse } from "../streaming.js";

export class MistralStreaming {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    /** The whole address, where a service hosting Mistral's models has another one */
    private readonly url: string = `${baseUrl}/chat/completions`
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

    const mappedMessages = answerToolResults(mapSystemMessages(messages, false));

    // Sanitize messages - remove internal properties that Mistral API doesn't accept
    const sanitizedMessages = mappedMessages.map((msg) => {
      const m = msg as unknown as Record<string, unknown>;
      const { role, content, tool_calls, tool_call_id, name } = m;
      const clean: Record<string, unknown> = { role, content };
      if (tool_calls) clean.tool_calls = tool_calls;
      if (tool_call_id) clean.tool_call_id = tool_call_id;
      if (name) clean.name = name;
      return clean;
    });

    const body: Record<string, unknown> = {
      model,
      messages: sanitizedMessages,
      stream: true,
      ...rest
    };

    if (max_tokens) body.max_tokens = max_tokens;
    if (tools && tools.length > 0 && request.tool_choice !== "none") body.tools = tools;
    if (response_format) body.response_format = response_format;

    if (request.tool_choice && request.tool_choice !== "none") {
      if (request.tool_choice === "required") {
        body.tool_choice = "any";
      } else if (
        typeof request.tool_choice === "string" &&
        !["auto", "none", "any"].includes(request.tool_choice)
      ) {
        body.tool_choice = { type: "function", function: { name: request.tool_choice } };
      } else {
        body.tool_choice = request.tool_choice;
      }
    }

    let done = false;
    const toolCalls = new StreamedToolCalls();

    try {
      const url = this.url;
      logger.logRequest("Mistral", "POST", url, body);

      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            ...request.headers
          },
          body: JSON.stringify(body),
          signal
        },
        requestTimeout,
        { coverBody: false }
      );

      if (!response.ok) {
        await handleMistralError(response, model);
      }

      logger.debug("Mistral streaming started", {
        status: response.status,
        statusText: response.statusText
      });

      if (!response.body) {
        throw new Error("No response body for streaming");
      }

      for await (const json of readJsonEvents(response.body)) {
        // Its stream errors come as an `error`, or as the error itself.
        const error = json.error ?? (json.object === "error" ? json : undefined);
        if (error) await handleMistralError(streamErrorResponse(error, response.status), model);

        // The last chunk may have the tool calls, the finish reason and the usage together.
        const choice = json.choices?.[0];
        const { text, thinking } = readContent(choice?.delta?.content);
        if (text) yield { content: text, done: false };
        if (thinking) yield { content: "", thinking: { text: thinking } };
        if (choice?.delta?.tool_calls) toolCalls.add(choice.delta.tool_calls);
        if (choice?.finish_reason) yield { content: "", finish_reason: choice.finish_reason };

        if (json.usage) {
          yield {
            content: "",
            usage: {
              input_tokens: json.usage.prompt_tokens ?? 0,
              output_tokens: json.usage.completion_tokens ?? 0,
              total_tokens: json.usage.total_tokens ?? 0,
              cached_tokens: json.usage.prompt_tokens_details?.cached_tokens
            },
            done: false
          };
        }
      }
      done = true;

      const calls = toolCalls.result;
      yield { content: "", ...(calls.length && { tool_calls: calls }), done: true };
    } catch (error) {
      const isAbort =
        error instanceof Error &&
        (error.name === "AbortError" || error.message.includes("aborted"));

      if (isAbort) {
        yield { content: "", done: true };
        return;
      }

      throw error;
    } finally {
      // Cleanup: abort if user breaks early
      if (!done) abortController.abort();
    }
  }
}

/** Reasoning models send parts of thinking and text; the others send the text itself. */
function readContent(content: unknown): { text: string; thinking: string } {
  if (typeof content === "string") return { text: content, thinking: "" };
  let text = "";
  let thinking = "";
  for (const part of Array.isArray(content) ? content : []) {
    if (part?.type === "text") text += part.text ?? "";
    else if (part?.type === "thinking") {
      for (const thought of part.thinking ?? []) thinking += thought.text ?? "";
    }
  }
  return { text, thinking };
}
