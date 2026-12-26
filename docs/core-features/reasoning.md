---
layout: default
title: Reasoning
parent: Core Features
nav_order: 10
description: Access the inner thoughts and chain-of-thought process of advanced reasoning models like DeepSeek R1 and OpenAI o1/o3.
---

# {{ page.title }}
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

**Added in v1.7.0**
{: .label .label-green }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

`NodeLLM` provides a unified way to access the "thinking" or "reasoning" process of models from OpenAI, Anthropic, Google, DeepSeek and others. Many return their thinking as text, let you set how much effort they spend on it, or both.

---

## Configuring Thinking <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.7.0+</span>

You can control the reasoning behavior using the `.withThinking()` or `.withEffort()` methods. Use them with models such as `gpt-6.2-sol` or `claude-sonnet-5-6`.

### Setting Effort Level
Effort levels (low, medium, high) allow you to balance between speed/cost and reasoning depth. Newer models also accept `"xhigh"` and `"max"`. Pass `"none"` to explicitly disable thinking on models that support turning it off.

```ts
import { NodeLLM } from "@node-llm/core";

const chat = NodeLLM.chat("gpt-6.2-sol")
  .withEffort("high"); // Options: "low", "medium", "high", "xhigh", "max", "none"

const response = await chat.ask("Solve this complex architecture problem...");
```

### Per-Request Configuration
If you prefer to be stateless or set configuration only for a specific request, you can pass the thinking configuration directly to `ask()` or `stream()`.

```ts
const response = await chat.ask("Solve this puzzle", {
  thinking: { effort: "high" }
});
```

### Claude Models

Claude generations take thinking settings in one of two ways, and `NodeLLM` picks the request shape from the model registry:

- **Adaptive thinking** (Claude Opus 4.7 and later, and every Claude 5 model): the model decides how much to think. Set an `effort`; these models reject a fixed `budget` with a 400 error.
- **Budget thinking** (Haiku 4.5, Opus 4.5, Opus 4.6, Sonnet 4.6): set a `budget` in tokens. On these models `effort` alone is not sent; pass a `budget` with it.

Newer Claude models hide their thinking text by default. Pass `display: "summarized"` to get a readable summary in `response.thinking.text`. Thinking is billed the same either way.

```ts
const chat = NodeLLM.chat("claude-sonnet-5-6")
  .withThinking({ effort: "high", display: "summarized" });

// Budget generations
const older = NodeLLM.chat("claude-haiku-4-5")
  .withThinking({ budget: 8000 });
```

Adaptive thinking may skip thinking on simple prompts, so `response.thinking` can be empty even when it is enabled. With a forced tool choice (`withToolChoice("required")` or a named tool), the thinking block is left out because Claude rejects the two together; the effort level is still sent.

---

## Accessing Thinking Results <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.7.0+</span>

The results of thinking are available via the `.thinking` property on the response object. This unified object contains the text, tokens used, and any cryptographic signatures provided by the model.

```ts
const response = await chat.ask("Prove that the square root of 2 is irrational.");

// High-level access via response.thinking
if (response.thinking) {
  console.log("Thought Process:", response.thinking.text);
  console.log("Tokens Spent:", response.thinking.tokens);
  console.log("Verification Signature:", response.thinking.signature);
}

// Show the final answer
console.log("Answer:", response.content);
```

### Streaming Thinking

When using `.stream()`, thinking content is emitted in chunks. You can capture it by checking `chunk.thinking`.

```ts
const chat = NodeLLM.chat("deepseek-v4-pro");

for await (const chunk of chat.stream("Explain quantum entanglement")) {
  if (chunk.thinking?.text) {
    process.stdout.write(`[Thinking] ${chunk.thinking.text}`);
  }
  if (chunk.content) {
    process.stdout.write(chunk.content);
  }
}
```

---

## Backward Compatibility (Deprecated)

Reasoning text used to be in `response.reasoning`, and in `chunk.reasoning` while streaming. Both still work but are deprecated. Use `response.thinking?.text` and `chunk.thinking?.text`.

---

## Provider Support

| Provider | Setting | What comes back |
| :--- | :--- | :--- |
| **OpenAI**, **Azure** | `effort` | A count of reasoning tokens. OpenAI doesn't return the thinking itself. |
| **Anthropic** | `effort`, or `budget` on the older models [above](#claude-models) | Thinking text and a signature |
| **Gemini** | `effort` or `budget` | Thinking text |
| **Amazon Bedrock** | As for Anthropic, on Claude models | Thinking text and a signature |
| **DeepSeek** | None yet | Thinking text, on `deepseek-v4-pro` and `deepseek-flash` |
| **Mistral** | None yet | Thinking text, on models that return it |
| **xAI** | None yet | A count of reasoning tokens |

On DeepSeek, Mistral and xAI, `withThinking()` and `withEffort()` are left out of the request. To set the effort there, pass the provider's own field:

```ts
const chat = llm.chat("grok-4.7").withParams({ reasoning_effort: "high" });
```
