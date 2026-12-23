/** What xAI reports for a picture or video. A tick is a ten-billionth of a US dollar. */
export interface XAIMediaUsage {
  cost_in_usd_ticks?: number;
  input_tokens?: number;
  output_tokens?: number;
}

export function costOf(usage: XAIMediaUsage | undefined): number | undefined {
  const ticks = usage?.cost_in_usd_ticks;
  return typeof ticks === "number" ? ticks / 1e10 : undefined;
}
