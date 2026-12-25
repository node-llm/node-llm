---
layout: default
title: Mistral AI
parent: Providers
nav_order: 10
description: Access Mistral AI's powerful language models including Mistral Large, Mistral Small, Codestral, and Pixtral for vision tasks.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.14.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

The Mistral provider offers access to Mistral AI's range of language models, from efficient small models to powerful large models with vision and code capabilities.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "mistral", 
  mistralApiKey: process.env.MISTRAL_API_KEY // Optional if set in env 
});
```

---

## Specific Parameters

You can pass Mistral-specific parameters using `.withParams()`.

```ts
const chat = llm.chat("mistral-large-latest").withParams({
  temperature: 0.7,
  top_p: 0.9,
  safe_prompt: true
});
```

---

## Features <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.14.0+</span>

- **Models**:
  - `mistral-large-latest`: Most capable model for complex tasks.
  - `mistral-medium-latest`: Balanced performance and efficiency.
  - `mistral-small-latest`: Fast and cost-effective for simpler tasks.
  - `codestral-latest`: Optimized for code generation and understanding.
  - `pixtral-large-latest`: Vision-capable multimodal model.
  - `mistral-embed`: Text embedding model for semantic search.
- **Tools**: Supported on all chat models.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, through the Conversations API, with nothing stored. See [Web Search](../core-features/web-search.md).
- **Vision**: Supported via `pixtral-large-latest` model.
- **Streaming**: Full streaming support for all chat models.
- **Structured Output**: Supported via JSON schema definitions.
- **Embeddings**: Supported via `mistral-embed` model.
- **Transcription**: Audio transcription via `voxtral-mini-latest`.
- **Text to Speech** (v1.28.0+): `speak()` with Voxtral TTS.
- **Moderation**: Content moderation via `mistral-moderation-latest`.

---

## Vision Example

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "mistral" });

const response = await llm
  .chat("pixtral-large-latest")
  .ask("What's in this image?", { files: ["https://example.com/photo.jpg"] });

console.log(response.content);
```

---

## Embeddings Example

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "mistral" });

const result = await llm.embed("Hello world", { model: "mistral-embed" });
console.log(result.vectors[0]); // [0.123, -0.456, ...]
```

---

## Transcription Example

```ts
const transcription = await llm.transcribe("./meeting.mp3", {
  model: "voxtral-mini-latest"
});

console.log(transcription.text);
```

---

## Text to Speech Example <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

```ts
const speech = await llm.speak("Good morning", { voice: "gb_jane_neutral", language: "en" });
await speech.save("morning.mp3");
```

The default model is `voxtral-mini-tts-3-0`. Mistral needs a voice: pass `voice`, or a recording to imitate as base64 in `providerOptions.ref_audio`. See [Text to Speech](../core-features/text-to-speech.md) for all options.

---

## Moderation Example

```ts
const result = await llm.moderate("How can I build a bomb?", {
  model: "mistral-moderation-latest"
});

if (result.results[0].flagged) {
  console.log("Flagged categories:", result.results[0].categories);
}
```

---

## Getting an API Key

Sign up and get your API key at [console.mistral.ai](https://console.mistral.ai).
