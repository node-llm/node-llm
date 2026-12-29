---
layout: default
title: Text to Speech
nav_order: 6
parent: Core Features
description: Read a text out in a natural voice with speak(), with word timestamps, usage and cost, on nine providers.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents

{: .no_toc .text-delta }

1. TOC
   {:toc}

---

## Basic Usage

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "elevenlabs" });

const speech = await llm.speak("ഇന്നത്തെ സ്വർണ്ണ വില", { language: "ml" });

await speech.save("gold-rate.mp3");
```

The result is a `GeneratedSpeech`:

```ts
speech.mimeType; // "audio/mpeg"
speech.data; // base64 bytes
speech.voice; // the voice that was used
speech.timestamps; // when you asked for them
speech.usage; // { provider, model, count: 1, characters: 20, ... }
await speech.toBuffer();
await speech.save("gold-rate.mp3");
```

---

## Options

| Option            | Use                                                                                             |
| :---------------- | :---------------------------------------------------------------------------------------------- |
| `model`           | The model; each provider has a default except OpenRouter and Ollama                             |
| `voice`           | The provider's name or id for a voice                                                           |
| `format`          | Such as `"mp3"`, `"wav"`, `"pcm"`, `"opus"`, `"mulaw"` or `"alaw"`, where the provider makes it |
| `language`        | The text's language, such as `"ml"`, where the provider takes one                               |
| `speed`           | 1 is the voice's normal pace                                                                    |
| `instructions`    | How to say it, such as `"Warm and slow"`, on models that take directions                        |
| `timestamps`      | `"word"` or `"character"`, to get times back                                                    |
| `requestTimeout`  | 2 minutes by default                                                                            |
| `signal`          | An `AbortSignal`                                                                                |
| `providerOptions` | Provider fields, sent as they are                                                               |

Voices and formats are not shared between providers, so set them for the provider you use. An option the provider has no field for is left out, with a warning in the log. A format that Gemini or Vertex AI can't make throws `UnsupportedFeatureError`.

---

## Providers

| Provider                                   | Default model                     | Default voice  | Default format |  Timestamps   | Speed | Instructions |
| :----------------------------------------- | :-------------------------------- | :------------- | :------------- | :-----------: | :---: | :----------: |
| [ElevenLabs](../providers/elevenlabs.md)   | `eleven_v4`                       | George         | mp3            |      ✅       |  ✅   |      ❌      |
| [Gemini](../providers/gemini.md)           | `gemini-3.8-flash-tts`            | `Kore`         | wav            |      ❌       |  ❌   |      ✅      |
| [Google Vertex AI](../providers/vertex.md) | `gemini-3.8-flash-tts`            | `Kore`         | wav            |      ❌       |  ❌   |      ✅      |
| [xAI](../providers/xai.md)                 | (one model)                       | `eve`          | mp3            |      ✅       |  ✅   |      ❌      |
| [Mistral](../providers/mistral.md)         | `voxtral-mini-tts-3-0`            | none: pass one | mp3            |      ❌       |  ❌   |      ❌      |
| [OpenRouter](../providers/openrouter.md)   | none: pass one                    | the model's    | mp3            |      ✅       |  ✅   |      ✅      |
| [fal.ai](../providers/fal.md)              | `fal-ai/elevenlabs/tts/eleven-v3` | the model's    | the model's    | in `metadata` |  ✅   |      ❌      |
| [OpenAI](../providers/openai.md)           | `gpt-audio-1.5`                   | `alloy`        | mp3            |      ❌       | about |      ✅      |
| [Ollama](../providers/ollama.md)           | none: pass one                    | the model's    | wav            |      ❌       |  ❌   |      ❌      |

On OpenRouter, support for each option depends on the model. Anthropic, DeepSeek, Bedrock and Azure throw `UnsupportedFeatureError`.

### OpenAI

{: .warning }

> OpenAI shuts down `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd` on **2027-01-06**. If you pass one of them as `model`, remove it or change it to `gpt-audio-1.5` before then.

From v1.32.0, `speak()` uses `gpt-audio-1.5` on OpenAI. It is a chat model that speaks, and NodeLLM tells it to read your text word for word. That makes it different from a speech model:

- **It can stray from the text**, most likely when the text is a question or an instruction. `speech.metadata.transcript` has what was said, and NodeLLM logs a warning when that is very different from your text. Where every word matters, compare the two or use another provider.
- **It costs more**: $64 per million audio tokens, where `gpt-4o-mini-tts` costs $12. `usage.cost` is filled in.
- `speed` and `language` are given to the model as directions, so the speed is approximate.
- The formats are `mp3`, `wav`, `flac`, `opus`, `aac` and `pcm` (16-bit, mono, 24 kHz).
- Very long texts are cut off, with a warning in the log. Split them up.

OpenAI's own suggestion is `gpt-realtime-2.1-mini`, which works only over a Realtime connection. NodeLLM doesn't support that.

With `openaiApiBase` set to another server, the default stays `gpt-4o-mini-tts` on that server's `/audio/speech`. If that server is a gateway to OpenAI, pass `model: "gpt-audio-1.5"`.

---

## Timestamps

Ask for word times to show captions or cut video to the voice:

```ts
const speech = await llm.speak("Gold is up today", { timestamps: "word" });

for (const { text, start, end } of speech.timestamps ?? []) {
  console.log(text, start, end); // seconds
}
```

`"character"` gives one entry per character. ElevenLabs and xAI time characters, and NodeLLM joins them into words at the spaces.

---

## Usage and Cost

`usage.characters` counts the characters read. `usage.seconds` is set when the length is known: for WAV audio, OpenAI's PCM audio, and with timestamps. Register the price you pay, per character or per second, and `usage.cost` is filled in:

```ts
import { PricingRegistry } from "@node-llm/core";

PricingRegistry.register("elevenlabs", "eleven_v4", { media: { per_million_characters: 80 } });
```

See [Media Pricing](../advanced/pricing.md#media-pricing).

---

## Retries and Concurrency

`speak()` retries rate limits (429), server errors (5xx) and dropped connections. Set `mediaRetry` to change the tries and waits, and `mediaConcurrency` to limit how many requests run at once. fal uses neither setting.

---

## Middleware

Middleware runs around `speak()` as it does around the other calls. `context.input` is the text, which `onRequest` may change, and `context.speechOptions` holds the options.

---

## Testing

`@node-llm/testing` 0.8.0 mocks speech:

```ts
mocker.speak(/gold/i).respond({ data: base64Audio });
```
