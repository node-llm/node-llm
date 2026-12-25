import { checkSearchOptions, Citation, WebSearchOptions } from "../../chat/WebSearch.js";
import { BedrockCitation, BedrockContentBlock } from "./types.js";

const GROUNDING_TOOL = "nova_grounding";

/** Nova's search, which Bedrock runs itself and which has no settings. */
export function groundingTool(options: WebSearchOptions) {
  checkSearchOptions("Bedrock", options, []);
  return { systemTool: { name: GROUNDING_TOOL, ...options.providerOptions } };
}

/** Whether Bedrock runs this tool call itself, so the chat must not. */
export function isGroundingCall(toolUse: NonNullable<BedrockContentBlock["toolUse"]>): boolean {
  return toolUse.type === "server_tool_use" || toolUse.name === GROUNDING_TOOL;
}

/** Citations of the block of text that starts at `start` in the answer. */
export function blockCitations(
  citations: BedrockCitation[] | undefined,
  text: string,
  start: number
): Citation[] {
  return (citations ?? []).flatMap((citation) => {
    const url = citation.location?.web?.url;
    const quoted = (citation.sourceContent ?? []).map((part) => part.text ?? "").join("");
    if (!url && !quoted) return [];
    return [
      {
        ...(url && { url }),
        ...(citation.title && { title: citation.title }),
        ...(quoted && { citedText: quoted }),
        ...(text && { text, startIndex: start, endIndex: start + text.length })
      }
    ];
  });
}
