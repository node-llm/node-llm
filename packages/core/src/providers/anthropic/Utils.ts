import { TOOL_SEARCH_NAME, deferredToolsOf, loadedByToolSearch } from "../../chat/ToolSearch.js";
import { Message } from "../../chat/Message.js";
import { ToolDefinition } from "../../chat/Tool.js";
import { ContentPart } from "../../chat/Content.js";
import { ChatRequest, ThinkingConfig, Usage } from "../Provider.js";
import { ModelRegistry } from "../../models/ModelRegistry.js";
import {
  AnthropicMessage,
  AnthropicContentBlock,
  AnthropicMessageRequest,
  AnthropicUsage
} from "./types.js";
import { searchUsage } from "../../chat/WebSearch.js";
import { searchedBlocks, webSearchTool } from "./WebSearch.js";
import { Capabilities } from "./Capabilities.js";
import { DEFAULT_MAX_TOKENS } from "../../constants.js";

export function formatSystemPrompt(messages: Message[]): string | undefined {
  let systemPrompt: string | undefined;
  for (const msg of messages) {
    if (msg.role === "system" || msg.role === "developer") {
      if (typeof msg.content === "string") {
        systemPrompt = msg.content;
      } else if (Array.isArray(msg.content)) {
        systemPrompt = msg.content
          .filter((p): p is ContentPart & { type: "text" } => p.type === "text")
          .map((p) => p.text)
          .join("\n");
      } else if (msg.content) {
        systemPrompt = String(msg.content);
      }
    }
  }
  return systemPrompt;
}

export function formatMessages(
  requestMessages: Message[],
  deferredNames?: Set<string>,
  webSearch = false
): AnthropicMessage[] {
  const messages: AnthropicMessage[] = [];
  const searchCallIds = deferredNames ? toolSearchCallIds(requestMessages) : undefined;

  for (const msg of requestMessages) {
    if (msg.role === "system" || msg.role === "developer") continue;

    const formatted =
      searchCallIds && deferredNames && msg.role === "tool" && searchCallIds.has(msg.tool_call_id!)
        ? formatToolSearchResult(msg, deferredNames)
        : formatSingleMessage(msg, webSearch);
    const lastMsg = messages[messages.length - 1];

    if (lastMsg && lastMsg.role === formatted.role) {
      // Merge content
      const existingContent = Array.isArray(lastMsg.content)
        ? lastMsg.content
        : [{ type: "text", text: lastMsg.content } as AnthropicContentBlock];

      const newContent = Array.isArray(formatted.content)
        ? formatted.content
        : [{ type: "text", text: formatted.content } as AnthropicContentBlock];

      lastMsg.content = [...existingContent, ...newContent];
    } else {
      messages.push(formatted);
    }
  }
  return messages;
}

function toolSearchCallIds(messages: Message[]): Set<string> {
  const ids = new Set<string>();
  for (const message of messages) {
    for (const call of message.tool_calls ?? []) {
      if (call.function.name === TOOL_SEARCH_NAME) ids.add(call.id);
    }
  }
  return ids;
}

/**
 * With deferred loading on, a `tool_search` result is sent as `tool_reference`
 * blocks: the API expands each into the tool's full definition for the model.
 * A result that loaded nothing, or names a tool the request does not defer,
 * stays as text.
 */
function formatToolSearchResult(msg: Message, deferredNames: Set<string>): AnthropicMessage {
  const loaded = loadedByToolSearch(msg.content);
  if (msg.isError || loaded.length === 0 || !loaded.every((name) => deferredNames.has(name))) {
    return formatSingleMessage(msg);
  }
  return {
    role: "user",
    content: [
      {
        type: "tool_result",
        tool_use_id: msg.tool_call_id!,
        content: loaded.map((name) => ({ type: "tool_reference" as const, tool_name: name }))
      }
    ]
  };
}

function formatSingleMessage(msg: Message, webSearch = false): AnthropicMessage {
  const role: "user" | "assistant" = msg.role === "user" ? "user" : "assistant";

  // Handle Tool Responses (role: "tool")
  if (msg.role === "tool") {
    return {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: msg.tool_call_id!,
          content: typeof msg.content === "string" ? msg.content : JSON.stringify(msg.content),
          is_error: msg.isError
        }
      ]
    };
  }

  // Handle Assistant Messages (which might have tool_calls)
  if (msg.role === "assistant" && msg.tool_calls) {
    const blocks: AnthropicContentBlock[] = [];

    // Assistant text content
    const text = String(msg.content || "");
    const searched = webSearch ? searchedBlocks(msg.tool_calls, text) : undefined;
    if (searched) return { role: "assistant", content: searched };
    if (text.length > 0) {
      blocks.push({ type: "text", text });
    }

    // Assistant tool uses
    for (const toolCall of msg.tool_calls) {
      blocks.push({
        type: "tool_use",
        id: toolCall.id,
        name: toolCall.function.name,
        input: JSON.parse(toolCall.function.arguments || "{}")
      });
    }
    return { role: "assistant", content: blocks };
  }

  const contentText = String(msg.content || "");

  if (contentText && typeof msg.content === "string") {
    return { role, content: contentText };
  }

  if (contentText && msg.content instanceof String) {
    return { role, content: contentText };
  }

  // Handle multimodal content (images)
  const blocks: AnthropicContentBlock[] = [];
  if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part.type === "text") {
        blocks.push({ type: "text", text: part.text });
      } else if (part.type === "image_url") {
        const url = part.image_url.url;
        if (url.startsWith("data:")) {
          const parts = url.split(",");
          const meta = parts[0];
          const data = parts.slice(1).join(",");

          if (meta && data) {
            const mimeMatch = meta.match(/:(.*?);/);
            const mediaType = mimeMatch ? mimeMatch[1] : "image/jpeg";

            if (mediaType === "application/pdf") {
              blocks.push({
                type: "document",
                source: {
                  type: "base64",
                  media_type: "application/pdf",
                  data: data
                }
              });
            } else {
              blocks.push({
                type: "image",
                source: {
                  type: "base64",
                  media_type: mediaType || "image/jpeg",
                  data: data
                }
              });
            }
          }
        }
      }
    }
  }
  return { role, content: blocks };
}

/**
 * Add the thinking fields for a ThinkingConfig to a request body.
 * Call after tool_choice is set.
 *
 * - `budget` is sent as a fixed thinking budget, exactly as given.
 * - On generations that only think adaptively (no budget option in the registry:
 *   Opus 4.7+, Sonnet 5+, Fable), `effort` turns on adaptive thinking and is sent
 *   as `output_config.effort`. Forced tool choice skips the thinking block, which
 *   the API rejects alongside it.
 * - On generations that take a budget, `effort` alone is not sent, so calls that
 *   worked before keep the same request.
 * - `display` is forwarded on the thinking block, and alone turns on adaptive thinking.
 */
export function applyThinking(
  body: AnthropicMessageRequest,
  thinking: ThinkingConfig | undefined,
  maxTokensSet: boolean
): void {
  if (!thinking) return;

  const options = ModelRegistry.getReasoningOptions(body.model, "anthropic");
  const takesEffort = options.some((option) => option.type === "effort");
  const adaptiveOnly = takesEffort && !options.some((option) => option.type === "budget_tokens");
  const effort = thinking.effort && thinking.effort !== "none" ? thinking.effort : undefined;
  const display = thinking.display ? { display: thinking.display } : {};
  const forcedTool = body.tool_choice?.type === "any" || body.tool_choice?.type === "tool";

  if (thinking.budget) {
    body.thinking = { type: "enabled", budget_tokens: thinking.budget, ...display };
    // Extended thinking models require a larger max_tokens
    if (!maxTokensSet) {
      body.max_tokens = Math.max(body.max_tokens, thinking.budget + 1024);
    }
  } else if (thinking.display || (effort && adaptiveOnly && !forcedTool)) {
    body.thinking = { type: "adaptive", ...display };
  }

  if (effort && takesEffort && (thinking.budget || adaptiveOnly)) {
    body.output_config = { ...body.output_config, effort };
  }
}

/**
 * The Messages API request body for a chat request, shared by streaming and non-streaming calls.
 * Fields NodeLLM doesn't map itself, such as those from `withParams()`, are sent as they are.
 */
export function buildMessageRequest(
  request: ChatRequest,
  stream: boolean
): AnthropicMessageRequest {
  const {
    model,
    messages: _messages,
    tools,
    temperature,
    max_tokens,
    response_format,
    thinking,
    headers: _headers,
    tool_choice,
    parallel_tool_calls: _parallel,
    requestTimeout: _timeout,
    signal: _signal,
    promptCache,
    webSearch,
    ...params
  } = request;

  let system = formatSystemPrompt(request.messages);
  // Models that take a schema natively are held to it; others are asked for it in the prompt.
  const nativeSchema =
    response_format?.type === "json_schema" &&
    response_format.json_schema?.schema &&
    Capabilities.supportsStructuredOutputs(model)
      ? structuredOutputSchema(response_format.json_schema.schema)
      : undefined;
  if (response_format && !nativeSchema) {
    let schemaText = "";
    if (response_format.type === "json_schema" && response_format.json_schema?.schema) {
      schemaText = "\nSchema:\n" + JSON.stringify(response_format.json_schema.schema, null, 2);
    }
    const instruction = `CRITICAL: Respond ONLY with a valid JSON object matching the requested schema.${schemaText}\n\nDo not include any other text or explanation.`;
    system = system ? `${system}\n\n${instruction}` : instruction;
  }

  const deferred = Capabilities.supportsToolSearch(model) ? deferredToolsOf(tools) : undefined;
  const deferredNames = deferred?.length
    ? new Set(deferred.map((tool) => tool.function.name))
    : undefined;

  const body: AnthropicMessageRequest = {
    model,
    messages: formatMessages(request.messages, deferredNames, !!webSearch),
    max_tokens: max_tokens || Capabilities.getMaxOutputTokens(model) || DEFAULT_MAX_TOKENS,
    system,
    ...params,
    stream
  };

  if (temperature !== undefined) {
    body.temperature = temperature;
  }

  if (nativeSchema) {
    body.output_config = {
      ...body.output_config,
      format: { type: "json_schema", schema: nativeSchema }
    };
  }

  if (tools && tools.length > 0 && tool_choice !== "none") {
    const toAnthropic = (tool: ToolDefinition) => ({
      name: tool.function.name,
      description: tool.function.description,
      input_schema: tool.function.parameters
    });
    body.tools =
      deferred && deferredNames
        ? // Every tool, in the same order on every request, so the tool list never changes
          // and the prompt cache holds. Deferred ones load when tool_search finds them.
          [
            ...tools.filter((tool) => !deferredNames.has(tool.function.name)).map(toAnthropic),
            ...deferred.map((tool) => ({ ...toAnthropic(tool), defer_loading: true }))
          ]
        : tools.map(toAnthropic);
  }

  if (webSearch && tool_choice !== "none") {
    body.tools = [...(body.tools ?? []), webSearchTool(webSearch)];
  }

  if (tool_choice && tool_choice !== "none") {
    if (tool_choice === "auto") {
      body.tool_choice = { type: "auto" };
    } else if (tool_choice === "required") {
      body.tool_choice = { type: "any" };
    } else if (typeof tool_choice === "string") {
      body.tool_choice = { type: "tool", name: tool_choice };
    } else if (typeof tool_choice === "object" && "function" in tool_choice) {
      body.tool_choice = { type: "tool", name: tool_choice.function.name };
    }
  }

  // Top-level cache_control caches everything up to the last cacheable block, and moves the
  // breakpoint forward as the conversation grows.
  if (promptCache) {
    body.cache_control = { type: "ephemeral" };
    // A second breakpoint after the instructions (and the tools before them): the moving one at
    // the end stops fitting when an app rewrites earlier messages, such as leaving out old tool
    // results, and then the instructions and tools would be paid for in full on every call.
    if (typeof body.system === "string" && body.system)
      body.system = [{ type: "text", text: body.system, cache_control: { type: "ephemeral" } }];
  }

  applyThinking(body, thinking, Boolean(max_tokens));
  return body;
}

/** Whether the request sends a PDF, which needs the PDF beta header. */
export function hasPdf(body: Pick<AnthropicMessageRequest, "messages">): boolean {
  return body.messages.some(
    (msg) => Array.isArray(msg.content) && msg.content.some((block) => block.type === "document")
  );
}

/**
 * NodeLLM usage from Anthropic's. Anthropic's input_tokens leave out cache reads and writes;
 * NodeLLM's input_tokens count every input token, so costs and totals include cached input.
 */
export function toUsage(usage: AnthropicUsage): Usage {
  const cached = usage.cache_read_input_tokens || 0;
  const written = usage.cache_creation_input_tokens || 0;
  const input = usage.input_tokens + cached + written;
  return {
    input_tokens: input,
    output_tokens: usage.output_tokens,
    total_tokens: input + usage.output_tokens,
    cached_tokens: usage.cache_read_input_tokens,
    cache_creation_tokens: usage.cache_creation_input_tokens,
    ...searchUsage(usage.server_tool_use?.web_search_requests)
  };
}

// Constraints Anthropic's structured outputs reject. The response is still checked against the
// full schema afterwards, when it is a Zod schema.
const UNSUPPORTED_CONSTRAINTS = new Set([
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minProperties",
  "maxProperties"
]);

/**
 * The schema to send as `output_config.format`: without the constraints Anthropic rejects, and
 * with `additionalProperties: false` on every object, which it requires. Undefined for a schema it
 * can't take, such as one with open-ended objects (a record) or one that refers to itself, which
 * is then asked for in the prompt as before.
 */
export function structuredOutputSchema(
  schema: Record<string, unknown>
): Record<string, unknown> | undefined {
  let supported = true;
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (node === null || typeof node !== "object") return node;
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (UNSUPPORTED_CONSTRAINTS.has(key)) continue;
      // A schema that refers to itself, which structured outputs can't take.
      if (key === "$ref" && value === "#") supported = false;
      // Keys under "properties" and "$defs" are names, not keywords.
      if (key === "properties" || key === "$defs" || key === "definitions") {
        result[key] = Object.fromEntries(
          Object.entries(value as Record<string, unknown>).map(([name, child]) => [
            name,
            visit(child)
          ])
        );
        continue;
      }
      result[key] = visit(value);
    }
    if (result.type === "object" || "properties" in result) {
      if (result.additionalProperties !== undefined && result.additionalProperties !== false)
        supported = false;
      result.additionalProperties = false;
    }
    return result;
  };
  const converted = visit(schema) as Record<string, unknown>;
  return supported ? converted : undefined;
}
