---
layout: default
title: ElevenLabs
parent: Providers
nav_order: 15
description: Text to speech on ElevenLabs, with its voices, voice settings and character-level timestamps.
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

The ElevenLabs provider covers `speak()`. It has no chat: `chat()` throws `UnsupportedFeatureError`. For ElevenLabs' speech-to-text, use Scribe through [fal.ai](fal.md).

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({
  provider: "elevenlabs",
  elevenlabsApiKey: process.env.ELEVENLABS_API_KEY
});
```

Or via environment variables:

```env
NODELLM_PROVIDER=elevenlabs
ELEVENLABS_API_KEY=your-key
```

Set `elevenlabsApiBase` (or `ELEVENLABS_API_BASE`) for a proxy or a regional host. Leave `/v1` out of it.

---

## Text to Speech

```ts
const speech = await llm.speak("ഇന്നത്തെ സ്വർണ്ണ വില", {
  model: "eleven_v3",
  voice: "JBFqnCBsd6RMkjVDRZzb",
  language: "ml",
  timestamps: "word",
  providerOptions: { voice_settings: { stability: 0.5 } }
});

await speech.save("voice.mp3");
console.log(speech.timestamps);
console.log(speech.metadata?.characterCost); // credits taken from your plan
```

- **Voice:** an ElevenLabs voice id. Without one, NodeLLM uses "George" (`JBFqnCBsd6RMkjVDRZzb`), the voice in ElevenLabs' own examples.
- **Model:** `eleven_v4` by default. Languages differ by model: Malayalam, for example, needs `eleven_v4`, `eleven_v4_turbo` or `eleven_v3`.
- **Format:** `mp3` (44.1 kHz, 128 kbps) by default. `wav` and `pcm` are 24 kHz, `opus` is 48 kHz, and `mulaw` and `alaw` are 8 kHz. Pass ElevenLabs' own name, such as `"wav_44100"`, for another rate; some need a higher plan.
- **Other fields:** `providerOptions` takes `voice_settings`, `seed`, `previous_text`, `next_text` and the rest of ElevenLabs' request fields.

See [Text to Speech](../core-features/text-to-speech.md) for all options, usage and cost.

---

## Errors

Errors map to NodeLLM's types: `AuthenticationError` (401, 403), `BadRequestError` (400, 422, with ElevenLabs' validation messages), `NotFoundError` (404, such as an unknown voice), `InsufficientQuotaError` when the plan has no credits left, `RateLimitError` (429) and `ServerError` (5xx).

---

## Getting an API Key

Create a key at [elevenlabs.io/app/settings/api-keys](https://elevenlabs.io/app/settings/api-keys).
