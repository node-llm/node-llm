---
layout: default
title: fal.ai
parent: Providers
nav_order: 13
description: Image generation, speech-to-text and text to speech on fal.ai, through fal's queue API. FLUX, ElevenLabs Scribe, Whisper, and any fal image model.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.24.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

[fal.ai](https://fal.ai) hosts image, audio and video models behind one queue API. The fal provider covers three NodeLLM features: `paint()` for image generation, `transcribe()` for speech-to-text and `speak()` for text to speech. fal hosts no chat models, so `chat()` throws `UnsupportedFeatureError`; use another provider for chat in the same app.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({
  provider: "fal",
  falApiKey: process.env.FAL_KEY
});
```

Or via environment variables:

```env
NODELLM_PROVIDER=fal
FAL_KEY=your-fal-key
```

To use fal next to a chat provider, scope it:

```ts
const fal = NodeLLM.withProvider("fal");
const image = await fal.paint("A gold necklace on dark velvet, studio light");
```

### Custom Endpoint

Requests go to `https://queue.fal.run`. Point `falApiBase` (or `FAL_API_BASE`) at a proxy that speaks fal's queue API:

```ts
const llm = createLLM({
  provider: "fal",
  falApiBase: "https://fal-proxy.example.com"
});
```

---

## How Requests Run

fal runs every request through a queue. NodeLLM submits it (`POST https://queue.fal.run/<model>` with `Authorization: Key <FAL_KEY>`), checks its status until it is `COMPLETED` (every 0.5 s at first, then up to every 2 s), and fetches the result.

`requestTimeout` covers the whole request: the wait in the queue, the run and the result. It defaults to the config's `requestTimeout` (30 s). When it runs out, NodeLLM cancels the request on fal and throws an error with code `FAL_TIMEOUT` that carries `requestId`. Give slow models more time:

```ts
await llm.paint("...", { model: "fal-ai/flux-pro/v1.1-ultra", requestTimeout: 120_000 });
```

Errors from fal map to NodeLLM's error types: `AuthenticationError` (401, 403), `BadRequestError` (400, 422, with fal's validation messages), `RateLimitError` (429), `ServerError` (5xx).

### Request IDs

Every image and transcription carries fal's `request_id` in `metadata`, to match a request to fal's usage and billing records. fal does not return a cost with the result.

```ts
const image = await llm.paint("...");
console.log(image.metadata?.request_id); // "764cabcf-b745-4b3e-ae38-1200304cf45b"
```

---

## 🎨 Image Generation

The default model is `fal-ai/flux-pro/v1.1`. Any fal image model id works, such as `fal-ai/flux/schnell`, `fal-ai/flux-pro/v1.1-ultra` or `fal-ai/recraft-v3`.

```ts
const image = await llm.paint("A Kerala temple at dawn, cinematic", {
  model: "fal-ai/flux-pro/v1.1",
  size: "1024x768"
});

console.log(image.url);              // https://fal.media/files/...
console.log(image.metadata?.seed);   // the seed fal used
await image.save("temple.jpg");
```

How NodeLLM's options become fal input:

| Option | fal input |
| :----- | :-------- |
| `prompt` | `prompt` |
| `size: "1024x768"` | `image_size: { width: 1024, height: 768 }` |
| `size: "landscape_16_9"` | `image_size: "landscape_16_9"` (a fal preset, as is) |
| `n` | `num_images` |
| `images: [url]` | `image_url` (`image_urls` for two or more) |
| `mask` | `mask_url` |
| any other option | sent as is, such as `seed`, `output_format`, `safety_tolerance`, `aspect_ratio` |

```ts
await llm.paint("Same scene at night", {
  model: "fal-ai/flux-pro/v1.1-ultra",
  aspect_ratio: "9:16",
  seed: 42,
  output_format: "png"
});
```

With `n` above 1, the first image is returned as the result; `metadata.images` lists them all. `quality` is not sent: fal models have no common quality setting.

---

## 🎙️ Transcription

The default model is `fal-ai/elevenlabs/speech-to-text/scribe-v2`, which returns word timestamps. `fal-ai/whisper` and `fal-ai/wizper` work too.

```ts
const transcript = await llm.transcribe("./voiceover.mp3", {
  language: "ml"
});

console.log(transcript.text);
for (const w of transcript.words) {
  console.log(w.word, w.start, w.end);
}
console.log(transcript.metadata?.request_id);
```

- **Files:** a URL (`https://...`) is passed to fal as is, and fal downloads it. A local file is read (with the usual `fileSecurity` rules) and sent as a base64 data URI; for long recordings, upload the file and pass its URL.
- **Scribe:** `language` becomes `language_code`. Words come back with timestamps; spacing and audio events are left out. When Scribe tells speakers apart, `segments` holds one segment per turn with its `speaker`.
- **Whisper:** `language` and `prompt` are sent. Pass `timestamp_granularities: ["word"]` for word timestamps (`chunk_level: "word"`); otherwise `segments` holds Whisper's chunks.

---

## 🔊 Text to Speech <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

The default model is `fal-ai/elevenlabs/tts/eleven-v3`.

```ts
const speech = await llm.speak("ഇന്നത്തെ സ്വർണ്ണ വില", { voice: "Rachel", language: "ml" });
await speech.save("voice.mp3");
```

- NodeLLM downloads the audio. If that fails, `speech.data` is empty and `speech.url` holds fal's link.
- `requestTimeout` is 2 minutes by default here.
- For ElevenLabs models, `format` and `timestamps` are sent too; fal's timings are in `metadata.timestamps` as fal returns them.
- For other models, pass their own fields in `providerOptions`.

See [Text to Speech](../core-features/text-to-speech.md) for all options.

---

## Models and Capabilities

fal hosts hundreds of models, so NodeLLM tells them apart by id: ids with `speech-to-text`, `whisper`, `wizper` or `scribe` are transcription models, ids with `tts` or `text-to-speech` are speech models, and every other id is an image model. For a model these rules misread, pass `assumeModelExists: true`.

| Feature               | Supported |
| :-------------------- | :-------: |
| Image Generation      | ✅        |
| Transcription         | ✅        |
| Text to Speech        | ✅        |
| Chat                  | ❌        |
| Streaming             | ❌        |
| Embeddings            | ❌        |
| Moderation            | ❌        |

Video and music models on fal are not covered yet.

---

## Getting an API Key

Create a key at [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys).
