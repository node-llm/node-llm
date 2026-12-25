import { ChatRequest, ChatResponse } from "../Provider.js";
import { GeminiGenerateContentResponse } from "./types.js";
import { DirectGeminiApi, GeminiApi } from "./Api.js";
import { GeminiChatUtils } from "./ChatUtils.js";
import { readGrounding, rememberSearch } from "./Grounding.js";
import { buildGenerateRequest } from "./Request.js";
import { searchUsage } from "../../chat/WebSearch.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { logger } from "../../utils/logger.js";

export class GeminiChat {
  constructor(
    baseUrl: string,
    apiKey: string,
    private readonly api: GeminiApi = new DirectGeminiApi(baseUrl, apiKey)
  ) {}

  /**
   * Counts a request's input tokens with `:countTokens`, sending the contents, system
   * instruction and tools a `generateContent` request would carry.
   */
  async countTokens(request: ChatRequest): Promise<{ input_tokens: number }> {
    const { contents, systemInstructionParts } = await GeminiChatUtils.convertMessages(
      request.messages
    );
    const counted: Record<string, unknown> = { contents };
    if (systemInstructionParts.length > 0) {
      counted.systemInstruction = { parts: systemInstructionParts };
    }
    if (request.tools && request.tools.length > 0) {
      counted.tools = [
        {
          functionDeclarations: request.tools.map((t) => ({
            name: t.function.name,
            description: t.function.description,
            parametersJsonSchema: t.function.parameters
          }))
        }
      ];
    }

    const body = this.api.countBody(request.model, counted);
    const response = await this.api.send("countTokens", body, request);
    const json = (await response.json()) as { totalTokens?: number };
    logger.logResponse("Gemini", response.status, response.statusText, json);
    return { input_tokens: json.totalTokens ?? 0 };
  }

  async execute(request: ChatRequest): Promise<ChatResponse> {
    const payload = await buildGenerateRequest(request, {
      stream: false,
      searchExcludesDomains: this.api.searchExcludesDomains
    });
    const response = await this.api.send("generateContent", payload, request);
    const json = (await response.json()) as GeminiGenerateContentResponse;
    logger.logResponse("Gemini", response.status, response.statusText, json);
    const candidate = json.candidates?.[0];

    const contentParts = candidate?.content?.parts || [];
    const content =
      contentParts
        .filter((p) => p.text && !p.thought)
        .map((p) => p.text)
        .join("\n") || null;
    const thoughts = contentParts
      .filter((p) => p.text && p.thought)
      .map((p) => p.text)
      .join("\n");

    const tool_calls = contentParts
      .filter((p) => p.functionCall)
      .map((p) => ({
        id: p.functionCall!.name,
        type: "function" as const,
        function: {
          name: p.functionCall!.name,
          arguments: JSON.stringify(p.functionCall!.args ?? {})
        },
        ...(p.thoughtSignature && { thought_signature: p.thoughtSignature })
      }));
    rememberSearch(contentParts, tool_calls);

    const attachments = contentParts
      .filter((p) => p.inlineData)
      .map((p) => ({
        mimeType: p.inlineData!.mimeType,
        data: p.inlineData!.data
      }));

    const { searches, citations, webSources, metadata } = readGrounding(
      candidate?.groundingMetadata,
      content ?? ""
    );

    const usage = json.usageMetadata
      ? {
          input_tokens: json.usageMetadata.promptTokenCount,
          output_tokens: json.usageMetadata.candidatesTokenCount,
          total_tokens: json.usageMetadata.totalTokenCount,
          cached_tokens: json.usageMetadata.cachedContentTokenCount,
          ...searchUsage(searches)
        }
      : undefined;

    const calculatedUsage = usage
      ? ModelRegistry.calculateCost(usage, request.model, "gemini")
      : undefined;

    return {
      content,
      tool_calls,
      usage: calculatedUsage,
      attachments,
      finish_reason: candidate?.finishReason ?? null,
      ...(thoughts && { thinking: { text: thoughts } }),
      ...(citations && { citations }),
      ...(webSources && { webSources }),
      ...(metadata && { metadata })
    };
  }
}
