import { ChatRequest, ChatChunk } from "../Provider.js";
import { ToolCall } from "../../chat/Tool.js";
import { searchUsage } from "../../chat/WebSearch.js";
import { DirectGeminiApi, GeminiApi } from "./Api.js";
import { readGrounding, rememberSearch } from "./Grounding.js";
import { buildGenerateRequest } from "./Request.js";
import { handleGeminiError } from "./Errors.js";
import { toUsage } from "./usage.js";
import { GeminiGenerateContentResponse, GeminiGroundingMetadata, GeminiPart } from "./types.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { logger } from "../../utils/logger.js";
import { streamSignal } from "../../utils/abort.js";
import { readJsonEvents } from "../../utils/sse.js";
import { streamErrorResponse } from "../streaming.js";

type GeminiStreamEvent = GeminiGenerateContentResponse & { error?: unknown };

export class GeminiStreaming {
  constructor(
    baseUrl: string,
    apiKey: string,
    private readonly api: GeminiApi = new DirectGeminiApi(baseUrl, apiKey)
  ) {}

  async *execute(request: ChatRequest, controller?: AbortController): AsyncGenerator<ChatChunk> {
    const abortController = controller || new AbortController();
    const signal = streamSignal(request.signal, abortController.signal);
    const payload = await buildGenerateRequest(request, {
      stream: true,
      searchExcludesDomains: this.api.searchExcludesDomains
    });

    let done = false;
    const toolCalls: ToolCall[] = [];
    const allParts: GeminiPart[] = [];
    let grounding: GeminiGroundingMetadata | undefined;
    let answer = "";
    let usageMetadata: GeminiGenerateContentResponse["usageMetadata"];

    try {
      const response = await this.api.send("streamGenerateContent", payload, {
        ...request,
        signal
      });

      logger.debug("Gemini streaming started", {
        status: response.status,
        statusText: response.statusText
      });

      if (!response.body) {
        throw new Error("No response body for streaming");
      }

      for await (const json of readJsonEvents<GeminiStreamEvent>(response.body)) {
        if (json.error) {
          const failed = streamErrorResponse(json.error, response.status);
          await handleGeminiError(failed, request.model, this.api.provider);
        }

        const candidate = json.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        allParts.push(...parts);
        // The last chunk that has it has all of it.
        if (candidate?.groundingMetadata) {
          grounding = { ...grounding, ...candidate.groundingMetadata };
        }
        for (const part of parts) {
          if (part.text) {
            if (part.thought) {
              yield { content: "", thinking: { text: part.text } };
            } else {
              answer += part.text;
              yield { content: part.text };
            }
          }
          if (part.functionCall) {
            toolCalls.push({
              id: part.functionCall.name, // Gemini uses name as ID
              type: "function" as const,
              function: {
                name: part.functionCall.name,
                arguments: JSON.stringify(part.functionCall.args || {})
              },
              ...(part.thoughtSignature && { thought_signature: part.thoughtSignature })
            });
          }
        }

        if (candidate?.finishReason) yield { content: "", finish_reason: candidate.finishReason };
        // Every chunk has the count so far, so only the last one is the request's usage.
        if (json.usageMetadata) usageMetadata = json.usageMetadata;
      }
      done = true;

      const { citations, webSources, metadata, searches } = readGrounding(grounding, answer);
      if (usageMetadata) {
        const usage = { ...toUsage(usageMetadata), ...searchUsage(searches) };
        yield {
          content: "",
          usage: ModelRegistry.calculateCost(usage, request.model, "gemini"),
          done: true
        };
      }
      if (citations || webSources || metadata) {
        yield { content: "", citations, webSources: webSources ?? [], metadata };
      }
      if (toolCalls.length > 0) {
        rememberSearch(allParts, toolCalls);
        yield { content: "", tool_calls: toolCalls, done: true };
      }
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
