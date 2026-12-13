/**
 * Boring, standard JSON extraction logic.
 * Avoids cleverness in favor of predictable industry-standard patterns.
 */
export function extractJson(text: string): string {
  const cleaned = text.trim();

  // 1. Fast path: The string is already just JSON
  try {
    JSON.parse(cleaned);
    return cleaned;
  } catch {
    // Continue extraction
  }

  // 2. Handle Markdown blocks (the most common LLM artifact)
  const markdownMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (markdownMatch?.[1]) {
    const candidate = markdownMatch[1].trim();
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // Invalid JSON inside backticks, fall through
    }
  }

  // 3. Last resort: take the text from the first opening bracket to the last closing one.
  // This handles conversational filler like "Here is your data: { ... }". A top-level array
  // ("Here are the items: [{ ... }, { ... }]") is tried first when it wraps the object span;
  // otherwise the object span keeps priority, so a stray "[1]" in the prose does not win.
  const objectSpan = bracketSpan(cleaned, "{", "}");
  const arraySpan = bracketSpan(cleaned, "[", "]");
  const arrayWrapsObject =
    arraySpan !== null &&
    (objectSpan === null || (arraySpan.start < objectSpan.start && arraySpan.end > objectSpan.end));
  const spans = arrayWrapsObject ? [arraySpan, objectSpan] : [objectSpan, arraySpan];

  for (const span of spans) {
    if (!span) continue;
    const candidate = cleaned.substring(span.start, span.end + 1);
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      // Not valid JSON
    }
  }

  // 4. Return as-is and let the final JSON.parse() fail loudly
  return cleaned;
}

function bracketSpan(
  text: string,
  open: string,
  close: string
): { start: number; end: number } | null {
  const start = text.indexOf(open);
  const end = text.lastIndexOf(close);
  return start !== -1 && end > start ? { start, end } : null;
}
