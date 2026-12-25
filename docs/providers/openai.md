---
layout: default
title: OpenAI
parent: Providers
nav_order: 1
description: Full support for the complete range of NodeLLM features including tool calling, vision, image generation, and the advanced Developer role.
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

The OpenAI provider supports the full range of `NodeLLM` features, including robust tool calling, vision, and structured outputs.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "openai", 
  openaiApiKey: process.env.OPENAI_API_KEY // Optional if set in env 
});
```

---

## Specific Parameters

You can pass OpenAI-specific parameters using `.withParams()`.

```ts
const chat = llm.chat("gpt-5").withParams({
  seed: 42, // for deterministic output
  user: "user-123", // for user tracking
  presence_penalty: 0.5,
  frequency_penalty: 0.5
});
```

---

## Features

- **Models**: `gpt-5`, `gpt-5-mini`, `o3`, `o4-mini`, etc.
- **Vision**: Specific models like `gpt-5` support image analysis.
- **Tools**: Fully supported, including parallel tool execution.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, through the Responses API. See [Web Search](../core-features/web-search.md).
- **Reasoning**: Automatic tracking of reasoning tokens and costs for `o1` and `o3` models.
- **Smart Developer Role**: Modern instructions are automatically mapped to the `developer` role for compatible models when using the official API.
- **Strict Structured Output**: Supports OpenAI's "Strict Mode" for 100% schema adherence.
- **Predicted Outputs**: Optimize latency for code-editing tasks by providing expected output previews.
- **Embeddings**: Vector generation via `text-embedding-3-small`/`text-embedding-3-large`.
- **Image Generation & Editing**: GPT Image generation, plus in-painting and edits, via `paint()`. The default is `gpt-image-2.6-flare`; the result is image data, not a link.
- **Transcription**: Audio transcription via Whisper, including word-level timestamps.
- **Text to Speech** (v1.28.0+): `speak()` with `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd`. OpenAI shuts these down on 2027-01-06; see [Text to Speech](../core-features/text-to-speech.md#providers) for other providers.
- **Moderation**: Content moderation via the `omni-moderation`/`text-moderation` model family.

---

## Strict Mode

OpenAI's "Strict Mode" ensures that the model's output exactly matches your JSON schema with 100% reliability. When enabled, OpenAI generates a context-free grammar from your schema to constrain the output.

### Using Strict Mode with Schema
By default, `NodeLLM` enables strict mode when you use `.withSchema()`.

```ts
const chat = llm.chat("gpt-5-mini").withSchema(myZodSchema);
// Internally sets strict: true and enforces additionalProperties: false
```

### Using Strict Mode with Tools
You can enable strict mode for individual tools by setting the `strict` property to `true`.

```ts
class MyTool extends Tool {
  name = "my_tool";
  strict = true; // Enables OpenAI Strict Mode for this tool
  schema = z.object({ ... });
}
```

---

## Tools on GPT-5.6

OpenAI's GPT-5.6 models take function tools only through the Responses API; Chat Completions rejects them while the model reasons. NodeLLM sends those requests, and only those, through the Responses API, so tools work the same as on any other model. Nothing is stored on OpenAI's side (`store: false`): as always, each request carries the conversation. Since v1.29.0, streaming such a request streams its text; before, the answer came as one chunk.

## Predicted Outputs

For tasks like code refactoring or document editing where much of the output is already known, you can use **Predicted Outputs** to significantly reduce latency.

```ts
const originalCode = "function foo() { return true; }";

const response = await chat
  .withPrediction(originalCode) // Provide the expected/existing content
  .ask("Refactor this to return false:\n\n" + originalCode);
```

When using `.withPrediction()`, OpenAI only generates the "diffs," allowing it to stream results much faster. `NodeLLM` safely ignores this parameter for other providers, so your code remains portable.

---

## Custom Endpoints

OpenAI's client is also used for compatible services like Ollama, LocalAI, and Azure OpenAI. See [Custom Endpoints](/advanced/custom_endpoints.html) for details.

---

## Getting an API Key

Sign up and get your API key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
