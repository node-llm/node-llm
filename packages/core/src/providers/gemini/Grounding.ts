import { ToolCall } from "../../chat/Tool.js";
import { Citation, uniqueSources, WebSource } from "../../chat/WebSearch.js";
import { GeminiGroundingMetadata, GeminiPart } from "./types.js";

export interface Grounding {
  citations?: Citation[];
  webSources?: WebSource[];
  /** How many searches ran */
  searches: number;
  /** `searchSuggestions`: HTML Google's terms ask apps to show with a grounded answer */
  metadata?: { searchSuggestions: string };
}

/** What Google Search found for an answer, and which parts of the answer it supports. */
export function readGrounding(
  grounding: GeminiGroundingMetadata | undefined,
  answer: string
): Grounding {
  if (!grounding) return { searches: 0 };
  const chunks = grounding.groundingChunks ?? [];

  const citations = (grounding.groundingSupports ?? []).flatMap((support): Citation[] => {
    const span = findSegment(answer, support.segment);
    return (support.groundingChunkIndices ?? []).flatMap((index) => {
      const web = chunks[index]?.web;
      return web?.uri ? [{ url: web.uri, ...(web.title && { title: web.title }), ...span }] : [];
    });
  });
  const suggestions = grounding.searchEntryPoint?.renderedContent;

  return {
    citations: citations.length ? citations : undefined,
    webSources: uniqueSources(
      chunks.flatMap(({ web }) => (web?.uri ? [{ url: web.uri, title: web.title }] : []))
    ),
    searches: new Set((grounding.webSearchQueries ?? []).filter(Boolean)).size,
    ...(suggestions && { metadata: { searchSuggestions: suggestions } })
  };
}

/**
 * Where a supported segment is in the answer. Google counts bytes, within one part of the reply
 * when there are several, so the segment's text decides when the count points elsewhere.
 */
function findSegment(
  answer: string,
  segment: { startIndex?: number; endIndex?: number; text?: string } | undefined
): Pick<Citation, "text" | "startIndex" | "endIndex"> {
  if (!segment?.text) return {};
  const { text } = segment;
  const counted = Buffer.from(answer)
    .subarray(0, segment.startIndex ?? 0)
    .toString().length;
  const start = answer.startsWith(text, counted) ? counted : answer.indexOf(text);
  return start < 0 ? { text } : { text, startIndex: start, endIndex: start + text.length };
}

/**
 * The parts of turns that searched and then called a function, by their first tool call. Gemini
 * wants the search sent back with them, signatures included. They last as long as the
 * conversation holds the tool call; one loaded from storage is sent as text and function calls.
 */
const searchedTurns = new WeakMap<ToolCall, GeminiPart[]>();

export function rememberSearch(parts: GeminiPart[], toolCalls: ToolCall[]): void {
  if (toolCalls[0] && parts.some((part) => part.toolCall || part.toolResponse)) {
    searchedTurns.set(toolCalls[0], parts);
  }
}

/** A remembered turn's parts, unless the app has changed the turn's text since. */
export function searchedParts(
  toolCalls: ToolCall[] | undefined,
  content: string
): GeminiPart[] | undefined {
  const parts = toolCalls?.[0] && searchedTurns.get(toolCalls[0]);
  if (!parts) return undefined;
  const text = parts.map((part) => (part.thought ? "" : (part.text ?? ""))).join("");
  const calls = parts.filter((part) => part.functionCall);
  const same = (a: string, b: string) => a.replace(/\n/g, "") === b.replace(/\n/g, "");
  return same(text, content) && calls.length === toolCalls.length ? parts : undefined;
}
