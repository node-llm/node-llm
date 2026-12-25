import { ChatRequest, ChatChunk } from "../Provider.js";
import { ToolCall } from "../../chat/Tool.js";
import { searchUsage } from "../../chat/WebSearch.js";
import { DirectGeminiApi, GeminiApi } from "./Api.js";
import { readGrounding, rememberSearch } from "./Grounding.js";
import { buildGenerateRequest } from "./Request.js";
import { GeminiGenerateContentResponse, GeminiGroundingMetadata, GeminiPart } from "./types.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { logger } from "../../utils/logger.js";
import { streamSignal } from "../../utils/abort.js";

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

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done: readerDone } = await reader.read();
        if (readerDone) {
          const { citations, webSources, metadata } = readGrounding(grounding, answer);
          if (citations || webSources || metadata) {
            yield { content: "", citations, webSources: webSources ?? [], metadata };
          }
          // Yield tool calls if any were collected
          if (toolCalls.length > 0) {
            rememberSearch(allParts, toolCalls);
            yield { content: "", tool_calls: toolCalls, done: true };
          }
          break;
        }

        buffer += decoder.decode(value, { stream: true });

        let lineEnd;
        while ((lineEnd = buffer.indexOf("\n")) !== -1) {
          let line = buffer.substring(0, lineEnd).trim();
          buffer = buffer.substring(lineEnd + 1);

          // Handle carriage returns
          if (line.endsWith("\r")) {
            line = line.substring(0, line.length - 1);
          }

          if (line.startsWith("data: ")) {
            const data = line.substring(6).trim();
            if (!data) continue;

            try {
              const json = JSON.parse(data) as GeminiGenerateContentResponse;
              const parts = json.candidates?.[0]?.content?.parts || [];
              allParts.push(...parts);
              // The last chunk that has it has all of it.
              const found = json.candidates?.[0]?.groundingMetadata;
              if (found) grounding = { ...grounding, ...found };
              for (const part of parts) {
                if (part.text) {
                  if (part.thought) {
                    yield { content: "", thinking: { text: part.text } };
                  } else {
                    answer += part.text;
                    yield { content: part.text };
                  }
                }
                // Handle function calls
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

              if (json.candidates?.[0]?.finishReason) {
                yield { content: "", finish_reason: json.candidates[0].finishReason };
              }

              // Capture usage metadata (usually in the last chunk)
              if (json.usageMetadata) {
                const usage = {
                  input_tokens: json.usageMetadata.promptTokenCount,
                  output_tokens: json.usageMetadata.candidatesTokenCount,
                  total_tokens: json.usageMetadata.totalTokenCount,
                  cached_tokens: json.usageMetadata.cachedContentTokenCount,
                  ...searchUsage(
                    readGrounding(json.candidates?.[0]?.groundingMetadata, "").searches
                  )
                };

                const calculatedUsage = ModelRegistry.calculateCost(usage, request.model, "gemini");
                yield { content: "", usage: calculatedUsage, done: true };
              }
            } catch {
              // Ignore parse errors
            }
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
