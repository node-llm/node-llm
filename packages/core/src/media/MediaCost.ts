import { PricingRegistry } from "../models/PricingRegistry.js";
import { MediaUsage } from "../providers/Provider.js";

/**
 * Adds a cost to media usage from the model's price in the PricingRegistry (`media` prices, or
 * `images.standard.output` per picture). A cost the provider reported is kept as it is.
 */
export function withMediaCost(usage: MediaUsage): MediaUsage {
  if (usage.cost !== undefined) return usage;
  const pricing = PricingRegistry.getPricing(usage.model, usage.provider);
  if (!pricing) return usage;

  const perImage = pricing.media?.per_image ?? pricing.images?.standard?.output;
  let cost: number | undefined;
  const add = (amount: number) => (cost = (cost ?? 0) + amount);
  if (usage.images && perImage !== undefined) add(usage.images * perImage);
  if (usage.seconds && pricing.media?.per_second !== undefined) {
    add(usage.seconds * pricing.media.per_second);
  }
  if (usage.count && pricing.media?.per_item !== undefined)
    add(usage.count * pricing.media.per_item);
  if (usage.characters && pricing.media?.per_million_characters !== undefined) {
    add((usage.characters * pricing.media.per_million_characters) / 1_000_000);
  }
  return cost === undefined ? usage : { ...usage, cost: round(cost) };
}

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
