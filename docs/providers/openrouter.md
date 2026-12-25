---
layout: default
title: OpenRouter
parent: Providers
nav_order: 5
description: Access hundreds of open-source and proprietary models through a single gateway with unified tool calling, vision, and reasoning support.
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

The OpenRouter provider acts as a unified gateway to AI models from multiple providers. `NodeLLM` leverages OpenRouter's standardized API while providing additional capabilities like integrated tool calling and vision.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "openrouter", 
  openrouterApiKey: process.env.OPENROUTER_API_KEY 
});
```

### Custom Endpoint

To route requests through a proxy, override the base URL via `openrouterApiBase` (or the `OPENROUTER_API_BASE` environment variable):

```ts
const llm = createLLM({
  provider: "openrouter",
  openrouterApiBase: "https://my-proxy.example.com/api/v1"
});
```

---

## Features

- **Model Discovery**: Full support for `llm.listModels()` to explore available models.
- **Unified API**: Switch between models from OpenAI, Anthropic, Google, and Meta using a single configuration.
- **Vision**: Supported for multimodal models.
- **Tools**: Supported for models with function calling capabilities.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, with OpenRouter's search tool, on every model. See [Web Search](../core-features/web-search.md).
- **Reasoning**: Access chain-of-thought for reasoning-capable models (e.g., DeepSeek R1).
- **Streaming**: Native streaming support with the advanced `Stream` utility.
- **Embeddings**: Supported for embedding-capable models routed through OpenRouter.
- **Video Generation** (v1.26.0+): `generateVideo()` with OpenRouter's video models.
- **Text to Speech** (v1.28.0+): `speak()` with OpenRouter's speech models.

---

## Specific Parameters

OpenRouter supports various unique parameters that can be passed via `.withParams()`:

```ts
const chat = llm.chat("google/gemini-2.5-flash").withParams({
  transforms: ["middle-out"], // OpenRouter specific compression
  route: "fallback"
});
```

---

## Video Generation

<span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.75em; font-weight: 600;">v1.26.0+</span>

OpenRouter's video API runs as a job: NodeLLM starts it with `POST /videos`, checks `GET /videos/{id}` until it is `completed` (`failed`, `cancelled` and `expired` throw `MediaJobError`), then downloads `GET /videos/{id}/content`. Name the model: OpenRouter's video models change often and their prices vary a lot, so there is no default.

```ts
const openrouter = createLLM({ provider: "openrouter" });

const video = await openrouter.generateVideo("The shop mascot waves a rice packet", {
  model: "google/veo-3.1-fast",
  image: "./first-frame.png", // sent as a first_frame data URL
  lastFrame: "./last-frame.png", // sent as a last_frame data URL
  durationSeconds: 4,
  aspectRatio: "9:16",
  resolution: "720p"
});

await video.save("ad.mp4");
console.log(video.usage?.cost); // OpenRouter's own figure, in US dollars
```

`generateAudio` is sent as `false` unless you set it. Other OpenRouter fields, such as `provider` or `input_references`, go in `providerOptions`.

To see which models take a first or last frame, and their prices:

```ts
import { OpenRouterProvider } from "@node-llm/core";

const models = await new OpenRouterProvider({ apiKey: process.env.OPENROUTER_API_KEY! }).listVideoModels();
// [{ id, supported_frame_images, supported_aspect_ratios, supported_durations, pricing_skus, ... }]
```

Retries, `mediaConcurrency` and `usage` work as for every media request; see [Video and Music](../core-features/video-and-music.md).

---

## Text to Speech <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

```ts
const speech = await llm.speak("Good morning", { model: "x-ai/grok-voice-tts-1.0", timestamps: "word" });
await speech.save("morning.mp3");
```

There is no default model, since OpenRouter's list changes; `GET https://openrouter.ai/api/v1/audio/speech/models` lists them. The format is `mp3` unless you pass another. See [Text to Speech](../core-features/text-to-speech.md) for all options.

---

## Getting an API Key

Sign up and get your API key at [openrouter.ai/keys](https://openrouter.ai/keys).
