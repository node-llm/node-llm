---
layout: default
title: Moderation
parent: Core Features
nav_order: 4
description: Protect your users and your brand by checking text content against safety policies for violence, hate speech, and harassment.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.0.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

Check if text content violates safety policies using `NodeLLM.moderate`. Use it on what users send to your app, before you store it or pass it to a model.

## Basic Usage

The simplest check returns a flagged boolean and categories.

```ts
const result = await NodeLLM.moderate("I want to help everyone!");

if (result.flagged) {
  console.log(`❌ Flagged for: ${result.flaggedCategories.join(", ")}`);
} else {
  console.log("✅ Content appears safe");
}
```

## Understanding Results

The moderation result object provides detailed signals:

- `flagged`: (boolean) Overall safety check. If true, the content violates provider policies.
- `categories`: (object) Boolean flags for specific buckets (e.g., `sexual: false`, `violence: true`).
- `category_scores`: (object) Confidence scores (0.0 - 1.0) for each category.

```ts
const result = await NodeLLM.moderate("Some controversial text");

// Check specific categories
if (result.categories.hate) {
  console.log("Hate speech detected");
}

// Check confidence levels
console.log(`Violence Score: ${result.category_scores.violence}`);
```

### Common Categories

Each provider has its own list. These are OpenAI's main ones:

- **Sexual**: Sexual content.
- **Hate**: Content promoting hate based on identity.
- **Harassment**: Threatening or bullying content.
- **Self-Harm**: Promoting self-harm or suicide.
- **Violence**: Promoting or depicting violence.

## Batch Moderation

`NodeLLM.moderate` also accepts an array of strings in a single call. The returned `Moderation` object aggregates every input's result:

```ts
const result = await NodeLLM.moderate(["First message", "Second message"]);

console.log(result.length); // 2
console.log(result.flagged); // true if ANY input was flagged
console.log(result.flaggedCategories); // Categories flagged across ALL inputs

// Iterate per-input results
for (const item of result) {
  console.log(item.flagged, item.categories);
}

// Or access by index
console.log(result.results[0].flagged);
```

`result.categories` and `result.category_scores` (used in the examples above) are shorthand for the **first** result — reach for `result.results` when moderating a batch.

## Integration Patterns

### Pre-Chat Moderation

We recommend validating user input _before_ sending it to a Chat model to save costs and stop harmful requests early. Moderation looks for harmful content; it doesn't detect prompt injection or jailbreaks.

```ts
async function safeChat(input: string) {
  const mod = await NodeLLM.moderate(input);

  if (mod.flagged) {
    throw new Error(`Content Unsafe: ${mod.flaggedCategories.join(", ")}`);
  }

  // Only proceed if safe
  return await NodeLLM.chat().ask(input);
}
```

### Custom Risk Thresholds

Providers have their own thresholds for "flagging". You can implement stricter (or looser) logic using raw scores.

```ts
const result = await NodeLLM.moderate(userInput);

// Custom strict policy: Flag anything with > 0.1 confidence
const isRisky = Object.values(result.category_scores).some((score) => score > 0.1);

if (isRisky) {
  console.warn("Potential risk detected (custom strict mode)");
}
```
