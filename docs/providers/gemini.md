---
layout: default
title: Gemini
parent: Providers
nav_order: 2
description: Use Google's Gemini models with text, images, PDFs, audio and video, and make pictures, video, music and speech.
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

Google's Gemini provider offers multimodal capabilities including native video and audio understanding.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "gemini", 
  geminiApiKey: process.env.GEMINI_API_KEY // Optional if set in env 
});
```

### Custom Endpoint

To route requests through a proxy or Gemini-compatible gateway, override the base URL via `geminiApiBase` (or the `GEMINI_API_BASE` environment variable):

```ts
const llm = createLLM({
  provider: "gemini",
  geminiApiBase: "https://my-proxy.example.com/v1beta"
});
```

---

## Specific Parameters

Gemini uses `generationConfig` and `safetySettings`.

```ts
const chat = llm.chat("gemini-pro-latest").withParams({
  generationConfig: {
    topP: 0.8,
    topK: 40,
    maxOutputTokens: 8192
  },
  safetySettings: [
    {
      category: "HARM_CATEGORY_HARASSMENT",
      threshold: "BLOCK_LOW_AND_ABOVE"
    }
  ]
});
```

---

## Features

- **Models**: `gemini-pro-latest`, `gemini-flash-latest`, `gemini-flash-lite-latest`.
- **Multimodal**: Takes images, PDFs, audio and video files.
- **Tools**: Supported.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, with Google Search. Google asks you to show the search suggestions in `answer.metadata.searchSuggestions`. See [Web Search](../core-features/web-search.md).
- **System Instructions**: Supported.
- **Structured Output**: Native JSON schema support.
- **Embeddings**: Vector generation via `gemini-embedding-001`.
- **Image Generation**: Nano Banana (Gemini image models) via `llm.paint()`.
- **Video and Music Generation**: Gemini Omni via `llm.generateVideo()` and Lyria via `llm.generateMusic()`.
- **Text to Speech** (v1.28.0+): Gemini TTS via `llm.speak()`.
- **Transcription**: Audio transcription via Gemini's multimodal `generateContent` endpoint.

---

## Video Support

Gemini takes video files as they are.

```ts
await chat.ask("What happens in this video?", {
  files: ["./video.mp4"]
});
```

---

## Embeddings

Generate vector embeddings using Gemini's embedding models.

```ts
const embedding = await llm.embed("The concept of general relativity", {
  model: "gemini-embedding-001"
});

console.log(embedding.vector); // number[]
```

---

## Image Generation

Use the `paint()` method to draw with Gemini's image models. `gemini-nano-banana-3` is the default.

```ts
const image = await llm.paint("Put this mango on a wooden table", {
  images: ["./mango.jpg"], // reference pictures
  aspectRatio: "16:9",
  imageSize: "2K",
  requestTimeout: 120_000 // larger pictures take longer than the 30 s default
});

await image.save("./mango-table.jpg");
```

`imagen-*` models are still sent to `predict`, but Google has shut Imagen 4 down on the Gemini API.

---

## Video Generation <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.27.0+</span>

`generateVideo()` uses Gemini Omni, `gemini-omni-1.2-flash` by default.

```ts
const video = await llm.generateVideo("Slow pan across the fruit stall", {
  image: "./first-frame.png",
  durationSeconds: 6,
  aspectRatio: "16:9",
  resolution: "720p"
});

await video.save("./stall.mp4");
```

- Omni always makes sound, and takes no `seed` or negative prompt.
- With `lastFrame`, Omni gets both pictures in order; describe the change between them in the prompt.
- The job runs in the background and is checked until it is done. To make one direct call instead, pass `providerOptions: { background: false }`.
- Veo is no longer on the Gemini API. Use it through [Vertex AI](vertex.md).

---

## Music Generation <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.27.0+</span>

`generateMusic()` uses Lyria, `lyria-4` by default. Ask for the length in the prompt.

```ts
const track = await llm.generateMusic("A 60-second upbeat acoustic jingle, no vocals");

await track.save("./jingle.mp3");
console.log(track.metadata.text); // lyrics or the song plan, when Lyria returns them
```

For WAV, pass `providerOptions: { responseFormat: { audio: { mimeType: "AUDIO_WAV" } } }`. See [Video and Music](../core-features/video-and-music.md) for all options, usage and errors.

---

## Text to Speech <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

```ts
const speech = await llm.speak("ഇന്നത്തെ സ്വർണ്ണ വില", {
  voice: "Kore",
  instructions: "Warm and clear"
});
await speech.save("voice.wav");
```

The default model is `gemini-3.8-flash-tts`; `gemini-3.8-flash-lite-tts` costs less. Gemini detects the language. It makes `wav`, `pcm`, `mulaw` and `alaw`, not `mp3`. See [Text to Speech](../core-features/text-to-speech.md) for all options.

---

## Transcription

Transcribe audio files using Gemini's native multimodal understanding.

```ts
const transcription = await llm.transcribe("./meeting.mp3", {
  model: "gemini-flash-latest"
});

console.log(transcription.text);
```

---

## Getting an API Key

Sign up and get your API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
