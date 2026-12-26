import type { Usage } from "../Provider.js";
import type { GeminiGenerateContentResponse } from "./types.js";

/**
 * Gemini counts thinking apart from the answer and bills both as output, so `output_tokens` has
 * both, as with every other provider.
 */
export function toUsage(
  metadata: NonNullable<GeminiGenerateContentResponse["usageMetadata"]>
): Usage {
  const thoughts = metadata.thoughtsTokenCount;
  return {
    input_tokens: metadata.promptTokenCount ?? 0,
    output_tokens: (metadata.candidatesTokenCount ?? 0) + (thoughts ?? 0),
    total_tokens: metadata.totalTokenCount ?? 0,
    cached_tokens: metadata.cachedContentTokenCount,
    ...(thoughts !== undefined && { reasoning_tokens: thoughts })
  };
}
