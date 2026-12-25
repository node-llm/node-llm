import { ChatRequest, ChatResponse, Usage } from "../Provider.js";
import { AnthropicContentBlock, AnthropicMessageResponse } from "./types.js";
import { AnthropicApi, DirectAnthropicApi } from "./Api.js";
import { MAX_CONTINUATIONS, readBlocks, rememberSearch } from "./WebSearch.js";
import { addUsage } from "../../chat/SideUsage.js";
import { handleAnthropicError } from "./Errors.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { logger } from "../../utils/logger.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { buildMessageRequest, hasPdf, toUsage } from "./Utils.js";

export class AnthropicChat {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly api: AnthropicApi = new DirectAnthropicApi(baseUrl, apiKey)
  ) {}

  /**
   * Counts a request's input tokens with `/messages/count_tokens`, which takes only the fields
   * that shape the input: messages, system, tools, tool choice and thinking.
   */
  async countTokens(request: ChatRequest): Promise<{ input_tokens: number }> {
    const built = buildMessageRequest(request, false);
    const body: Record<string, unknown> = { model: built.model, messages: built.messages };
    for (const key of ["system", "tools", "tool_choice", "thinking"] as const) {
      if (built[key] !== undefined) body[key] = built[key];
    }

    const headers: Record<string, string> = {
      "x-api-key": this.apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
      ...request.headers
    };
    if (hasPdf(built)) headers["anthropic-beta"] = "pdfs-2024-09-25";

    const url = `${this.baseUrl}/messages/count_tokens`;
    logger.logRequest("Anthropic", "POST", url, body);
    const response = await fetchWithTimeout(
      url,
      { method: "POST", headers, body: JSON.stringify(body), signal: request.signal },
      request.requestTimeout
    );
    if (!response.ok) await handleAnthropicError(response, request.model);
    const json = (await response.json()) as { input_tokens: number };
    logger.logResponse("Anthropic", response.status, response.statusText, json);
    return { input_tokens: json.input_tokens };
  }

  async execute(request: ChatRequest): Promise<ChatResponse> {
    const body = buildMessageRequest(request, false);
    const blocks: AnthropicContentBlock[] = [];
    let usage: Usage | undefined;
    let json: AnthropicMessageResponse;

    // A long search comes back paused: sending what came so far continues the turn.
    for (let continued = 0; ; continued++) {
      const response = await this.api.send(body, request);
      json = (await response.json()) as AnthropicMessageResponse;
      logger.logResponse("Anthropic", response.status, response.statusText, json);

      blocks.push(...json.content);
      if (json.usage) {
        if (usage) addUsage(usage, toUsage(json.usage));
        else usage = toUsage(json.usage);
      }
      if (json.stop_reason !== "pause_turn" || continued === MAX_CONTINUATIONS) break;
      body.messages.push({ role: "assistant", content: json.content });
      if (json.container?.id) body.container = json.container.id;
    }

    const { content, thinking, toolCalls, citations, webSources } = readBlocks(blocks);
    rememberSearch(blocks, toolCalls);

    return {
      content,
      usage: usage && ModelRegistry.calculateCost(usage, body.model, "anthropic"),
      thinking,
      tool_calls: toolCalls,
      finish_reason: json.stop_reason ?? null,
      ...(citations && { citations }),
      ...(webSources && { webSources })
    };
  }
}
