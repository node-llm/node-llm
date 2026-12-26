import { readSse } from "../../utils/sse.js";
import { ChatRequest, ChatChunk, Usage } from "../Provider.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import { ToolCall } from "../../chat/Tool.js";
import { addUsage } from "../../chat/SideUsage.js";
import { AnthropicApi, DirectAnthropicApi } from "./Api.js";
import { handleAnthropicError } from "./Errors.js";
import { streamErrorResponse } from "../streaming.js";
import { AnthropicContentBlock, AnthropicUsage } from "./types.js";
import { buildMessageRequest, toUsage } from "./Utils.js";
import { MAX_CONTINUATIONS, rememberSearch, sourcesOf, toCitation } from "./WebSearch.js";
import { logger } from "../../utils/logger.js";
import { streamSignal } from "../../utils/abort.js";

export class AnthropicStreaming {
  constructor(
    baseUrl: string,
    apiKey: string,
    private readonly api: AnthropicApi = new DirectAnthropicApi(baseUrl, apiKey)
  ) {}

  async *execute(request: ChatRequest, controller?: AbortController): AsyncGenerator<ChatChunk> {
    const abortController = controller || new AbortController();
    const signal = streamSignal(request.signal, abortController.signal);
    const body = buildMessageRequest(request, true);

    let done = false;
    let total: Usage | undefined;
    // What the response streaming now has used; message_delta's counts replace message_start's.
    let current: AnthropicUsage | undefined;
    const usageSoFar = () => {
      if (current) {
        if (total) addUsage(total, toUsage(current));
        else total = toUsage(current);
        current = undefined;
      }
      return total && ModelRegistry.calculateCost(total, body.model, "anthropic");
    };
    const allBlocks: AnthropicContentBlock[] = [];
    let answerLength = 0;

    try {
      // A long search comes back paused: sending what came so far continues the turn.
      for (let continued = 0; ; continued++) {
        const response = await this.api.send(body, { ...request, signal });
        logger.debug("Anthropic streaming started", {
          status: response.status,
          statusText: response.statusText
        });
        if (!response.body) {
          throw new Error("No response body for streaming");
        }

        const blocks = new Map<number, AnthropicContentBlock>();
        const inputs = new Map<number, string>();
        let blockStart = 0;
        let paused = false;

        for await (const { event: named, data: text } of readSse(response.body)) {
          let data: any;
          try {
            data = JSON.parse(text);
          } catch {
            continue;
          }

          // Every event also names its type in its data, should the event line be missing.
          const event = named ?? data.type;
          if (event === "error") {
            const message = `Stream error: ${data.error?.message}`;
            await handleAnthropicError(
              streamErrorResponse({ ...data.error, message }, response.status),
              request.model,
              this.api.provider
            );
          } else if (event === "message_start") {
            current = data.message?.usage;
            if (data.message?.container?.id) body.container = data.message.container.id;
          } else if (event === "content_block_start" && data.content_block) {
            const block: AnthropicContentBlock = { ...data.content_block };
            blocks.set(data.index, block);
            blockStart = answerLength;
            const webSources = sourcesOf(block);
            if (webSources.length) yield { content: "", webSources };
          } else if (event === "content_block_delta" && data.delta) {
            const { delta } = data;
            const block = blocks.get(data.index);
            if (delta.type === "text_delta") {
              if (block) block.text = (block.text ?? "") + delta.text;
              answerLength += delta.text.length;
              yield { content: delta.text };
            } else if (delta.type === "thinking_delta") {
              if (block) block.thinking = (block.thinking ?? "") + delta.thinking;
              yield { content: "", thinking: { text: delta.thinking } };
            } else if (delta.type === "signature_delta") {
              if (block) block.signature = delta.signature;
              yield { content: "", thinking: { signature: delta.signature } };
            } else if (delta.type === "input_json_delta") {
              inputs.set(data.index, (inputs.get(data.index) ?? "") + delta.partial_json);
            } else if (delta.type === "citations_delta" && block) {
              block.citations = [...(block.citations ?? []), delta.citation];
            }
          } else if (event === "content_block_stop") {
            const block = blocks.get(data.index);
            // Sent once the block's text is complete, so each citation says which text it backs.
            if (block?.type === "text" && block.citations?.length) {
              const { citations, text = "" } = block;
              yield {
                content: "",
                citations: citations.map((citation) => toCitation(citation, text, blockStart))
              };
            }
          } else if (event === "message_delta") {
            if (data.usage) current = mergeUsage(current, data.usage);
            if (data.delta?.container?.id) body.container = data.delta.container.id;

            const stopReason = data.delta?.stop_reason;
            const content = finishedBlocks(blocks, inputs);
            if (stopReason === "pause_turn" && continued < MAX_CONTINUATIONS) {
              paused = true;
              allBlocks.push(...content);
              body.messages.push({ role: "assistant", content });
              continue;
            }

            const usage = usageSoFar();
            if (usage) yield { content: "", usage };
            if (stopReason) yield { content: "", finish_reason: stopReason };

            // A reply cut off at max_tokens may end inside a tool call's arguments, so its calls
            // are left out.
            const toolCalls = toolCallsOf(blocks, inputs);
            if (toolCalls.length && (stopReason === "tool_use" || stopReason === "end_turn")) {
              rememberSearch([...allBlocks, ...content], toolCalls);
              yield { content: "", tool_calls: toolCalls, done: true };
            }
          }
        }
        if (!paused) break;
        usageSoFar();
      }
      if (current) yield { content: "", usage: usageSoFar() };
      done = true;
    } catch (e) {
      // Graceful exit on abort
      if (e instanceof Error && e.name === "AbortError") {
        if (current) yield { content: "", usage: usageSoFar() };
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

function mergeUsage(start: AnthropicUsage | undefined, delta: AnthropicUsage): AnthropicUsage {
  const known = Object.entries(delta).filter(([, value]) => value !== null && value !== undefined);
  return { input_tokens: 0, output_tokens: 0, ...start, ...Object.fromEntries(known) };
}

function toolCallsOf(
  blocks: Map<number, AnthropicContentBlock>,
  inputs: Map<number, string>
): ToolCall[] {
  return [...blocks].flatMap(([index, block]) =>
    block.type === "tool_use"
      ? [
          {
            id: block.id!,
            type: "function" as const,
            function: {
              name: block.name!,
              arguments: inputs.get(index) || JSON.stringify(block.input ?? {})
            }
          }
        ]
      : []
  );
}

/** The blocks as a whole response would have them, with the streamed inputs read. */
function finishedBlocks(
  blocks: Map<number, AnthropicContentBlock>,
  inputs: Map<number, string>
): AnthropicContentBlock[] {
  return [...blocks].map(([index, block]) => {
    const input = inputs.get(index);
    if (!input) return block;
    try {
      return { ...block, input: JSON.parse(input) };
    } catch {
      return block;
    }
  });
}
