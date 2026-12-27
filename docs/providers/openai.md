---
layout: default
title: OpenAI
parent: Providers
nav_order: 1
description: Use OpenAI's models for chat, tools, images, speech, transcription, embeddings and moderation.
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

The OpenAI provider supports the full range of `NodeLLM` features, including tools, vision and structured output.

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
const chat = llm.chat("gpt-6.2-sol").withParams({
  service_tier: "flex", // cheaper and slower
  user: "user-123" // to tell your users apart
});
```

Reasoning models, which include GPT-5 and later, reject `presence_penalty`, `frequency_penalty` and other sampling parameters. See [Dropping Unsupported Parameters](../advanced/error-handling.md) to leave out what a model refuses.

---

## Features

- **Models**: `gpt-6-luna` (the default), `gpt-6.2-sol`, `gpt-6.3-astra` and others.
- **Vision**: Images, on all current chat models.
- **Tools**: Fully supported, including parallel tool execution.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, through the Responses API. See [Web Search](../core-features/web-search.md).
- **Reasoning**: `withEffort()` sets how much a model reasons. Its reasoning tokens and their cost are in the usage.
- **Smart Developer Role**: System instructions are sent in the `developer` role to models that take it, on OpenAI's own API.
- **Strict Structured Output**: OpenAI's "Strict Mode" makes answers follow your schema.
- **Predicted Outputs**: Faster edits of long texts, on GPT-4o and GPT-4.1 models only.
- **Embeddings**: Vector generation via `text-embedding-3-small`/`text-embedding-3-large`.
- **Image Generation & Editing**: GPT Image generation, plus in-painting and edits, via `paint()`. The default is `gpt-image-2.6-flare`; the result is image data, not a link.
- **Transcription**: With `whisper-1`, including word timestamps. OpenAI shuts it down on 2027-02-26; see [Audio Transcription](../core-features/audio-transcription.md) for other providers.
- **Text to Speech** (v1.28.0+): `speak()` with `gpt-audio-1.5` (v1.32.0+). OpenAI shuts down `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd` on 2027-01-06; see [Text to Speech](../core-features/text-to-speech.md#openai) for what changes.
- **Moderation**: Content moderation via the `omni-moderation`/`text-moderation` model family.

---

## Strict Mode

OpenAI's "Strict Mode" makes the model's output match your JSON schema: OpenAI turns the schema into a grammar that limits what the model can write.

### Using Strict Mode with Schema
By default, `NodeLLM` enables strict mode when you use `.withSchema()`.

```ts
const chat = llm.chat("gpt-6-luna").withSchema(myZodSchema);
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

## Tools on GPT-5.6 and GPT-6

OpenAI's GPT-5.6 and GPT-6 models take function tools only through the Responses API; Chat Completions rejects them while the model reasons. NodeLLM sends those requests, and only those, through the Responses API, so tools work the same as on any other model. Nothing is stored on OpenAI's side (`store: false`): as always, each request carries the conversation. Since v1.29.0, streaming such a request streams its text; before, the answer came as one chunk.

## Predicted Outputs

When you edit code or a document and most of the output is known, **Predicted Outputs** make the answer faster. Only the GPT-4o and GPT-4.1 models take a prediction, and OpenAI shuts those down on 2027-01-14.

```ts
const originalCode = "function foo() { return true; }";

const response = await llm
  .chat("gpt-4.1-mini")
  .withPrediction(originalCode) // Provide the expected/existing content
  .ask("Refactor this to return false:\n\n" + originalCode);
```

OpenAI skips the parts that match the prediction. NodeLLM leaves the prediction out on other providers.

---

## Custom Endpoints

OpenAI's client is also used for compatible services such as LocalAI and LiteLLM. See [Custom Endpoints](/advanced/custom_endpoints.html). [Ollama](ollama.md) and [Azure](azure.md) have their own providers.

---

## Getting an API Key

Sign up and get your API key at [platform.openai.com/api-keys](https://platform.openai.com/api-keys).
