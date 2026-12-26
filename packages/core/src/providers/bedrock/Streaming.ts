/**
 * Bedrock Streaming Handler
 *
 * Handles streaming responses from Bedrock ConverseStream API.
 * Parses the AWS EventStream binary format to extract JSON chunks.
 */

import { ChatRequest, ChatChunk, Usage } from "../Provider.js";
import { BedrockConfig, validateBedrockConfig, getBedrockEndpoint } from "./config.js";
import { signRequest } from "../../utils/AwsSigV4.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { searchUsage, sourcesFromCitations } from "../../chat/WebSearch.js";
import { blockCitations, isGroundingCall } from "./WebSearch.js";
import type { BedrockCitation } from "./types.js";
import type { ToolCall } from "../../chat/Tool.js";
import { EventStreamMessage, readEventStream } from "./eventStream.js";
import { streamSignal } from "../../utils/abort.js";
import { handleBedrockError } from "./Errors.js";
import { logger } from "../../utils/logger.js";
import { buildConverseRequest } from "./mapper.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";

/** What the stream has sent so far */
interface StreamState {
  /** Tool calls whose arguments are still coming, by content block */
  openCalls: Map<number, { id: string; name: string; input: string }>;
  /** Tool calls that are whole and not sent yet */
  calls: ToolCall[];
  /** The searches Bedrock ran */
  searches: number;
  /** How long the answer is so far */
  length: number;
  /** The text each block has so far, for citing it */
  blocks: Map<number, { start: number; text: string; citations: BedrockCitation[] }>;
}

export class BedrockStreaming {
  private readonly config: BedrockConfig;
  private readonly authMode: "apiKey" | "sigv4";
  private readonly baseUrl: string;

  constructor(config: BedrockConfig) {
    this.config = config;
    this.authMode = validateBedrockConfig(config);
    this.baseUrl = getBedrockEndpoint(config.region, config.apiBase);
  }

  async *execute(request: ChatRequest, controller?: AbortController): AsyncGenerator<ChatChunk> {
    const internalController = new AbortController();
    const abortController = controller || internalController;
    const signal = streamSignal(request.signal, abortController.signal);
    const state: StreamState = {
      openCalls: new Map(),
      calls: [],
      searches: 0,
      length: 0,
      blocks: new Map()
    };
    let done = false;

    const modelId = request.model;

    const url = `${this.baseUrl}/model/${modelId}/converse-stream`;

    const guardrail =
      this.config.guardrailIdentifier && this.config.guardrailVersion
        ? {
            guardrailIdentifier: this.config.guardrailIdentifier,
            guardrailVersion: this.config.guardrailVersion
          }
        : undefined;

    const body = buildConverseRequest(request.messages, request.tools, {
      maxTokens: request.max_tokens,
      temperature: request.temperature,
      thinking: request.thinking,
      guardrail,
      toolChoice: request.tool_choice,
      additionalModelRequestFields: request.additionalModelRequestFields as Record<string, any>,
      promptCache: request.promptCache,
      webSearch: request.webSearch
    });

    const bodyJson = JSON.stringify(body);
    const headers = this.buildHeaders(url, bodyJson, request.headers);

    logger.logRequest("Bedrock", "POST", url, body);

    try {
      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers,
          body: bodyJson,
          signal
        },
        request.requestTimeout ?? this.config.requestTimeout,
        { coverBody: false }
      );

      if (!response.ok) {
        await handleBedrockError(response, modelId);
      }

      if (!response.body) {
        throw new Error("No response body from Bedrock streaming");
      }

      for await (const message of readEventStream(response.body)) {
        await throwStreamError(message, modelId);
        const chunk = this.parseEvent(namedEvent(message), state, modelId);
        if (chunk) yield chunk;
      }
      done = true;

      // Sent with messageStop, unless the stream ended without one.
      if (state.calls.length) yield { content: "", tool_calls: state.calls, done: true };
    } catch (e) {
      // Graceful exit on abort
      if (e instanceof Error && e.name === "AbortError") return;
      throw e;
    } finally {
      // Cleanup: abort if user breaks early
      if (!done) abortController.abort();
    }
  }

  /**
   * Parse a Bedrock ConverseStream event into a NodeLLM ChatChunk.
   */
  private parseEvent(
    event: Record<string, any>,
    state: StreamState,
    modelId: string
  ): ChatChunk | null {
    if (event.contentBlockStart) {
      const { contentBlockIndex = 0, start } = event.contentBlockStart;
      if (start?.toolUse && isGroundingCall(start.toolUse)) {
        state.searches++;
      } else if (start?.toolUse) {
        const { toolUseId, name } = start.toolUse;
        state.openCalls.set(contentBlockIndex, { id: toolUseId, name, input: "" });
      }
      return null;
    }

    if (event.contentBlockDelta) {
      const { contentBlockIndex = 0, delta = {} } = event.contentBlockDelta;

      if (delta.text || delta.citation) {
        const block = state.blocks.get(contentBlockIndex) ?? {
          start: state.length,
          text: "",
          citations: []
        };
        state.blocks.set(contentBlockIndex, block);
        block.text += delta.text ?? "";
        state.length += delta.text?.length ?? 0;
        if (delta.citation) block.citations.push(delta.citation);
      }
      if (delta.text) return { content: delta.text };

      const { text, signature } = delta.reasoningContent ?? {};
      if (text) return { content: "", thinking: { text }, reasoning: text };
      if (signature) return { content: "", thinking: { signature } };

      const call = delta.toolUse && state.openCalls.get(contentBlockIndex);
      if (call) call.input += delta.toolUse.input ?? "";
      return null;
    }

    if (event.contentBlockStop) {
      const { contentBlockIndex = 0 } = event.contentBlockStop;
      const call = state.openCalls.get(contentBlockIndex);
      if (call) {
        state.openCalls.delete(contentBlockIndex);
        // A call without arguments comes with none at all.
        state.calls.push({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: call.input.trim() ? call.input : "{}" }
        });
      }
      const block = state.blocks.get(contentBlockIndex);
      if (!block?.citations.length) return null;
      const citations = blockCitations(block.citations, block.text, block.start);
      return { content: "", citations, webSources: sourcesFromCitations(citations) };
    }

    if (event.messageStop) {
      // All in one chunk: a chunk's tool calls are the turn's.
      const calls = state.calls.splice(0);
      return {
        content: "",
        done: true,
        finish_reason: event.messageStop.stopReason,
        ...(calls.length && { tool_calls: calls })
      };
    }

    if (event.metadata?.usage) {
      const counted = event.metadata.usage;
      const rawUsage: Usage = {
        // Bedrock's inputTokens leave out cache reads and writes; NodeLLM's count them.
        input_tokens:
          counted.inputTokens +
          (counted.cacheReadInputTokens || 0) +
          (counted.cacheWriteInputTokens || 0),
        output_tokens: counted.outputTokens,
        total_tokens: counted.totalTokens,
        cached_tokens: counted.cacheReadInputTokens,
        cache_creation_tokens: counted.cacheWriteInputTokens,
        ...searchUsage(state.searches)
      };

      const usage = ModelRegistry.calculateCost(rawUsage, modelId, "bedrock");
      const metadata = event.metadata.trace ? { trace: event.metadata.trace } : undefined;

      return { content: "", usage, done: true, metadata };
    }

    return null;
  }

  private buildHeaders(
    url: string,
    body: string,
    additionalHeaders?: Record<string, string>
  ): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...additionalHeaders
    };

    if (this.authMode === "apiKey") {
      headers["Authorization"] = `Bearer ${this.config.apiKey}`;
    } else {
      const signedHeaders = signRequest({
        method: "POST",
        url,
        body,
        credentials: {
          accessKeyId: this.config.accessKeyId!,
          secretAccessKey: this.config.secretAccessKey!,
          sessionToken: this.config.sessionToken
        },
        region: this.config.region,
        service: "bedrock"
      });

      headers["host"] = signedHeaders.host;
      headers["x-amz-date"] = signedHeaders["x-amz-date"];
      headers["x-amz-content-sha256"] = signedHeaders["x-amz-content-sha256"];
      headers["Authorization"] = signedHeaders.authorization;
      if (signedHeaders["x-amz-security-token"]) {
        headers["x-amz-security-token"] = signedHeaders["x-amz-security-token"];
      }
    }

    return headers;
  }
}

/**
 * The event under its name. Bedrock names an event in the message's headers and sends its fields
 * bare; a gateway may send the name in the payload instead, or the bare fields with no name.
 */
function namedEvent({ headers, payload }: EventStreamMessage): Record<string, any> {
  const name = headers[":event-type"] ?? guessName(payload);
  return !name || name in payload ? payload : { [name]: payload };
}

function guessName(payload: Record<string, any>): string | undefined {
  if (payload.start) return "contentBlockStart";
  if (payload.delta) return "contentBlockDelta";
  if (payload.stopReason) return "messageStop";
  if (payload.usage) return "metadata";
  if (payload.contentBlockIndex !== undefined) return "contentBlockStop";
  return undefined;
}

/** The status each error has when it comes instead of a stream */
const EXCEPTION_STATUS: Record<string, number> = {
  validationException: 400,
  modelStreamErrorException: 424,
  throttlingException: 429,
  internalServerException: 500,
  serviceUnavailableException: 503
};

/** Throws the error a message reports, if it reports one. */
async function throwStreamError(message: EventStreamMessage, modelId: string): Promise<void> {
  const { headers, payload } = message;
  const type = headers[":message-type"];
  const name =
    type === "exception"
      ? (headers[":exception-type"] ?? "exception")
      : type === "error"
        ? (headers[":error-code"] ?? "error")
        : Object.keys(EXCEPTION_STATUS).find((exception) => exception in payload);
  if (!name) return;

  const detail = payload[name]?.message ?? payload.message ?? headers[":error-message"];
  const key = name.charAt(0).toLowerCase() + name.slice(1);
  await handleBedrockError(
    new Response(JSON.stringify({ ...payload, message: detail ?? name }), {
      status: EXCEPTION_STATUS[key] ?? 500
    }),
    modelId
  );
}
