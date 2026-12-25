import { ThinkingResult } from "../Provider.js";
import { ToolCall } from "../../chat/Tool.js";
import {
  approximateLocation,
  Citation,
  uniqueSources,
  WebSearchOptions,
  WebSource
} from "../../chat/WebSearch.js";
import { AnthropicCitation, AnthropicContentBlock } from "./types.js";

/** How many times a turn the API paused to keep searching is continued. */
export const MAX_CONTINUATIONS = 8;

/**
 * The basic search tool: every platform that hosts Claude has it, and it needs no code execution.
 * A newer version can be chosen with `providerOptions: { type: "web_search_…" }`.
 */
export function webSearchTool(options: WebSearchOptions) {
  return {
    type: "web_search_20250305",
    name: "web_search",
    max_uses: options.maxUses,
    allowed_domains: options.allowedDomains,
    blocked_domains: options.blockedDomains,
    user_location: approximateLocation(options),
    ...options.providerOptions
  };
}

/** A citation of the text block that starts at `start` in the answer. */
export function toCitation(citation: AnthropicCitation, text: string, start: number): Citation {
  const title = citation.title ?? citation.document_title;
  return {
    ...(citation.url && { url: citation.url }),
    ...(title && { title }),
    ...(citation.cited_text && { citedText: citation.cited_text }),
    ...(text && { text, startIndex: start, endIndex: start + text.length })
  };
}

/** The pages a `web_search_tool_result` block returned; none when the search failed. */
export function sourcesOf(block: AnthropicContentBlock): WebSource[] {
  if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) return [];
  return block.content.flatMap((result) =>
    result.url ? [{ url: result.url, title: result.title }] : []
  );
}

/** The answer, thinking, tool calls and sources in a message's content blocks. */
export function readBlocks(blocks: AnthropicContentBlock[]) {
  let content: string | null = null;
  let thinking: ThinkingResult | undefined;
  const toolCalls: ToolCall[] = [];
  const citations: Citation[] = [];
  const sources: WebSource[] = [];

  for (const block of blocks) {
    if (block.type === "text") {
      const start: number = content?.length ?? 0;
      const text = block.text ?? "";
      content = (content ?? "") + text;
      for (const citation of block.citations ?? []) {
        citations.push(toCitation(citation, text, start));
      }
    } else if (block.type === "thinking") {
      thinking ??= { text: "" };
      if (block.thinking) thinking.text = (thinking.text || "") + block.thinking;
      if (block.signature) thinking.signature = block.signature;
    } else if (block.type === "tool_use") {
      toolCalls.push({
        id: block.id!,
        type: "function",
        function: { name: block.name!, arguments: JSON.stringify(block.input ?? {}) }
      });
    }
    sources.push(...sourcesOf(block));
  }

  return {
    content,
    thinking,
    toolCalls: toolCalls.length ? toolCalls : undefined,
    citations: citations.length ? citations : undefined,
    webSources: uniqueSources(sources)
  };
}

/**
 * The blocks of turns that searched and then called a tool, by their first tool call. The search
 * results are only in these blocks, so without them the model would have to search again once the
 * tool answers. They last as long as the conversation holds the tool call itself; a conversation
 * loaded from storage is sent as text and tool calls, as any other is.
 */
const searchedTurns = new WeakMap<ToolCall, AnthropicContentBlock[]>();

export function rememberSearch(
  blocks: AnthropicContentBlock[],
  toolCalls: ToolCall[] | undefined
): void {
  const first = toolCalls?.[0];
  const answered = new Set(
    blocks.flatMap((b) => (b.type === "web_search_tool_result" ? [b.tool_use_id] : []))
  );
  if (!first || answered.size === 0) return;
  // A search asked for next to a tool call hasn't run; the model asks again if it still needs it.
  searchedTurns.set(
    first,
    blocks.filter((block) => block.type !== "server_tool_use" || answered.has(block.id))
  );
}

/** A remembered turn's blocks, unless the app has changed the turn's text since. */
export function searchedBlocks(
  toolCalls: ToolCall[] | undefined,
  content: string
): AnthropicContentBlock[] | undefined {
  const blocks = toolCalls?.[0] && searchedTurns.get(toolCalls[0]);
  if (!blocks) return undefined;
  const text = blocks.map((block) => (block.type === "text" ? (block.text ?? "") : "")).join("");
  const calls = blocks.filter((block) => block.type === "tool_use");
  return text === content && calls.length === toolCalls.length ? blocks : undefined;
}
