---
layout: default
title: Video and Music
nav_order: 8
parent: Core Features
description: Generate videos from a prompt and a first frame, and music tracks from a prompt, with the usage and cost of each.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.26.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

| Feature | Providers |
| :------ | :-------- |
| `generateVideo()` | [Google Vertex AI](../providers/vertex.md) (Veo, Gemini Omni), [OpenRouter](../providers/openrouter.md#video-generation), and from v1.27.0 [Gemini](../providers/gemini.md#video-generation-v1270) (Omni), [xAI](../providers/xai.md) (Grok Imagine) and [Bedrock](../providers/bedrock.md#video-generation-v1270) (Luma Ray2) |
| `generateMusic()` | [Google Vertex AI](../providers/vertex.md) (Lyria), and from v1.27.0 [Gemini](../providers/gemini.md#music-generation-v1270) (Lyria) |

Other providers throw `UnsupportedFeatureError`. OpenAI and Azure have no video model to call since Sora was shut down.

---

## Video

Video models run as long jobs. `generateVideo()` starts the job, checks it until it is done, and returns the video.

```ts
import { createLLM } from "@node-llm/core";

const vertex = createLLM({ provider: "vertex" });

const video = await vertex.generateVideo("The shop mascot waves a rice packet", {
  image: "./first-frame.png", // a path, URL, data URL or { data, mimeType }
  aspectRatio: "9:16",
  durationSeconds: 4,
  resolution: "720p"
});

await video.save("ad.mp4");
```

| Option | Use |
| :----- | :-- |
| `model` | The model; each provider has a default except OpenRouter |
| `image` | The first frame |
| `lastFrame` | The last frame, on models that support it |
| `durationSeconds` | Length, such as 4, 6 or 8 |
| `aspectRatio` | Such as `"9:16"` or `"16:9"` |
| `resolution` | Such as `"720p"` |
| `generateAudio` | Whether to add sound; off unless set. Gemini Omni always adds sound |
| `negativePrompt`, `seed` | Where the model takes them |
| `requestTimeout` | Time for the whole job, 10 minutes by default |
| `pollIntervalMs` | Wait between status checks, 10 s by default |
| `signal` | An `AbortSignal` that stops waiting |
| `providerOptions` | Provider fields, sent as they are |

The result is a `GeneratedVideo`:

```ts
video.id;          // the provider's job id
video.mimeType;    // "video/mp4"
video.data;        // base64 bytes
await video.toBuffer();
await video.save("ad.mp4");
video.usage;       // see below
```

---

## Music

```ts
const track = await vertex.generateMusic("Upbeat festival drums, no vocals", {
  negativePrompt: "vocals"
});

await track.save("music.wav");
```

The result is a `GeneratedMusic`, with the same `data`, `mimeType`, `toBuffer()`, `save()` and `usage` as a video.

---

## Usage and Cost

Every video and track, and every picture except fal's, has `usage`, so an app can record what it spent:

```ts
video.usage;
// { provider: "vertex", model: "veo-3.1-lite-generate-001", count: 1, seconds: 4, cost: 0.12 }
```

| Field | Meaning |
| :---- | :------ |
| `provider`, `model` | Who made it |
| `images` | Pictures returned (`paint()`) |
| `seconds` | Seconds of video or audio, all items together |
| `count` | Videos or tracks returned |
| `input_tokens`, `output_tokens` | When the provider reports them |
| `cost` | US dollars: the provider's own figure (OpenRouter video, xAI), or your price for the model |

Media prices change often and depend on resolution and sound, so NodeLLM ships none. Register the prices you pay, and `cost` is filled in:

```ts
import { NodeLLM } from "@node-llm/core";

NodeLLM.pricing.register("vertex", "veo-3.1-lite-generate-001", { media: { per_second: 0.03 } });
NodeLLM.pricing.register("vertex", "gemini-nano-banana-3", { media: { per_image: 0.034 } });
NodeLLM.pricing.register("vertex", "lyria-002", { media: { per_item: 0.06 } });
```

`media` takes `per_image`, `per_second`, `per_item` (per video or track) and, for [speech](text-to-speech.md), `per_million_characters`.

---

## Retries and Concurrency

Video and music requests, and every request to Vertex AI, retry rate limits (429), server errors (5xx) and dropped connections with exponential back-off. Set `mediaRetry` to change the tries and waits.

`paint()` on OpenAI, Gemini, xAI and Bedrock retries only when you set `mediaRetry` (v1.27.0+). fal's images use neither setting.

`mediaConcurrency` limits how many media jobs run at once per provider account. `mediaConcurrency: 1` runs them one at a time, for a low quota:

```ts
const vertex = createLLM({
  provider: "vertex",
  mediaConcurrency: 1,
  mediaRetry: { attempts: 6, delayMs: 2000, maxDelayMs: 30_000 }
});
```

---

## Errors

| Error | When |
| :---- | :--- |
| `MediaJobError` | The provider reports the job failed, was filtered, cancelled or expired. Has `jobId` and `providerCode`. |
| `MediaTimeoutError` | The job ran past `requestTimeout`. It may still finish, and be charged, on the provider. Has `jobId`. |
| `RateLimitError`, `ServerError` | Still failing after the retries |
| `ModelCapabilityError` | The model is not a video (or music) model. Pass `assumeModelExists: true` to skip the check. |

Middlewares see these requests too: `onRequest` gets `videoOptions` or `musicOptions` in the context, and `onResponse` gets the `GeneratedVideo` or `GeneratedMusic`.
