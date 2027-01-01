---
layout: default
title: Google Vertex AI
parent: Providers
nav_order: 14
description: Chat (Gemini, Claude, Mistral, Llama and more), pictures (Nano Banana, Imagen), video (Veo, Gemini Omni), music (Lyria) and speech (Gemini TTS) on Google Vertex AI, signed in as a service account and billed to Google Cloud.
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

The `vertex` provider calls Gemini, Claude and other models through Vertex AI, which Google now calls Agent Platform, rather than with each maker's own key. Requests are billed to a Google Cloud project, so Google Cloud credit applies to them.

It covers five features:

| Feature | Models | Method |
| :------ | :----- | :----- |
| Chat | `gemini-3.8-flash` (default), Claude, Mistral, Llama and other partner models | `chat()` |
| Pictures | `gemini-nano-banana-3` (default) and other Gemini image models, `imagen-*` | `paint()` |
| Video | `veo-3.1-lite-generate-001` (default), `veo-3.1-fast-generate-001`, `veo-3.1-generate-001`, `gemini-omni-1.2-flash` | `generateVideo()` |
| Music | `lyria-002` (default), `lyria-3-clip-preview`, `lyria-3-pro-preview` | `generateMusic()` |
| Speech | `gemini-3.8-flash-tts` (default) | `speak()` |

Embeddings and transcription are not supported on Vertex AI yet; use the `gemini` provider or another one in the same app.

---

## Configuration

Create a service account in the Google Cloud console with the **Vertex AI User** role, and download a JSON key for it. Then point NodeLLM at the key:

```ts
import { createLLM } from "@node-llm/core";

const vertex = createLLM({
  provider: "vertex",
  vertexCredentials: "/secrets/vertex-key.json", // or the JSON text itself
  vertexProject: "my-project" // optional: the key's project_id by default
});
```

Or via environment variables:

```env
NODELLM_PROVIDER=vertex
GOOGLE_APPLICATION_CREDENTIALS=/secrets/vertex-key.json
GOOGLE_CLOUD_PROJECT=my-project
```

To use Vertex next to a chat provider, scope it:

```ts
const vertex = NodeLLM.withProvider("vertex");
const picture = await vertex.paint("A shop mascot holding a rice packet");
```

| Setting | Environment variable | Default | Use |
| :------ | :------------------- | :------ | :-- |
| `vertexCredentials` | `GOOGLE_APPLICATION_CREDENTIALS` | none | Service-account key: a file path or the JSON text |
| `vertexAccessToken` | none | none | An OAuth access token, instead of a key |
| `vertexApiKey` | none | none | A Google Cloud API key, instead of a key file. Needs `vertexProject` |
| `vertexProject` | `GOOGLE_CLOUD_PROJECT` | the key's `project_id` | Project to bill |
| `vertexLocation` | `GOOGLE_CLOUD_LOCATION` | `global` | Location for chat and Gemini models (Nano Banana, Omni, Lyria 3) |
| `vertexRegion` | none | `us-central1` | Region for models served only in regions (Mistral, Veo, Lyria 2, Imagen) |

`global` uses `https://aiplatform.googleapis.com`. A region such as `us-central1` uses `https://us-central1-aiplatform.googleapis.com`. A request can name its own with the `location` option.

### Signing In With an API Key

A Google Cloud API key, such as one [bound to a service account](https://cloud.google.com/docs/authentication/api-keys), can sign requests instead of a key file. Name the project to bill:

```ts
const llm = createLLM({
  provider: "vertex",
  vertexApiKey: process.env.VERTEX_API_KEY,
  vertexProject: "my-project"
});
```

It is sent in the `x-goog-api-key` header. It works with Gemini models and the media models; Mistral and other partner chat models need an access token, so use a service-account key for them.

### How Sign-In Works

NodeLLM signs a JWT with the key's private key (RS256) for the `https://www.googleapis.com/auth/cloud-platform` scope and exchanges it at `https://oauth2.googleapis.com/token`. It caches the access token until five minutes before it expires, and signs in again once if Vertex refuses a token (401). The JWT is only ever sent to Google's token endpoint, whatever `token_uri` the key file names.

Keys and tokens never appear in logs or error messages.

To sign in another way (workload identity, `google-auth-library`), pass a token function:

```ts
import { VertexProvider } from "@node-llm/core";
import { GoogleAuth } from "google-auth-library";

const auth = new GoogleAuth({ scopes: "https://www.googleapis.com/auth/cloud-platform" });
const provider = new VertexProvider({
  credentials: { accessToken: async () => (await auth.getAccessToken())! },
  project: "my-project"
});
```

---

## 💬 Chat <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.30.0+</span>

```ts
const chat = vertex.chat("claude-sonnet-5");

const reply = await chat.ask("Summarize this contract");

for await (const chunk of chat.stream("Shorter, please")) {
  process.stdout.write(chunk.content ?? "");
}
```

Everything a chat does elsewhere works the same: streaming, tools, structured output, pictures, fallbacks. NodeLLM picks the format from the model's name:

| Models | Name | Web search | `countTokens` | Prompt caching |
| :----- | :--- | :--------: | :-----------: | :------------: |
| Gemini | `gemini-3.8-flash` | ✅ | ✅ | automatic |
| Claude | `claude-sonnet-5`, `claude-haiku-4-5@20251001` | ✅ | ✅ | ✅ |
| Mistral | `mistral-medium-3` | ❌ | ❌ | ❌ |
| Partner and open models (Llama, DeepSeek, Qwen, Kimi, GLM, gpt-oss) | `meta/llama-4-maverick-17b-128e-instruct-maas` | ❌ | ❌ | ❌ |

- **Enable the model first.** Claude, Mistral and partner models must be enabled for the project in Model Garden. Some Claude models also need data sharing turned on.
- **Dated Claude names** take either spelling: `claude-haiku-4-5@20251001` or Anthropic's own `claude-haiku-4-5-20251001`.
- **Location:** requests go to `vertexLocation` (`global` by default), and Mistral's to `vertexRegion`. Choose another one for a chat with `chat.withParams({ location: "us-east5" })`; some partner models are served in one region only.
- **Cost:** `usage.cost` uses the Gemini, Anthropic and Mistral prices in the model registry. Google charges 10% more for recent Claude models outside `global`, which is not included. Partner models have no cost until you register a price for the `vertex` provider.

---

## 🎨 Pictures: Nano Banana

Gemini image models run through `generateContent`. Reference pictures are sent inline. `aspectRatio` and `imageSize` become `imageConfig`.

```ts
const picture = await vertex.paint("The mascot holding this rice packet, shop counter behind", {
  model: "gemini-nano-banana-3",
  images: ["./mascot.png", "./rice-packet.jpg"], // paths, URLs or data URLs
  aspectRatio: "9:16",
  imageSize: "1K"
});

await picture.save("mascot-rice.png");
console.log(picture.usage); // { provider: "vertex", model: "gemini-nano-banana-3", images: 1, input_tokens: 560, output_tokens: 1290 }
```

NodeLLM returns the first picture in the reply that is not a thought. The reply's text, if any, is in `revisedPrompt`. A reply with no picture throws an `APIError` with the reason, such as `SAFETY`.

`paint()` waits up to the config's `requestTimeout` (30 s by default). Larger pictures can take longer, so pass `requestTimeout: 120_000` for `2K` and above.

`imagen-*` models use `predict` in `vertexRegion` instead.

---

## 🎬 Video: Veo

Veo runs as a long job. NodeLLM starts it with `predictLongRunning`, checks it with `fetchPredictOperation` every `pollIntervalMs` (10 s by default) until it is done, and returns the video bytes.

```ts
const video = await vertex.generateVideo("The mascot waves the rice packet, slow push-in", {
  model: "veo-3.1-lite-generate-001",
  image: "./mascot-rice.png", // the first frame
  aspectRatio: "9:16",
  durationSeconds: 4, // 4, 6 or 8
  resolution: "720p",
  requestTimeout: 5 * 60_000
});

await video.save("ad.mp4");
console.log(video.id);    // the operation name
console.log(video.usage); // { provider: "vertex", model: "veo-3.1-lite-generate-001", count: 1, seconds: 4 }
```

`generateAudio` is `false` unless you set it, since sound costs more. `lastFrame` sets the last frame on models that support it (`veo-3.1-generate-001`, `veo-3.1-fast-generate-001`). Other Veo parameters, such as `personGeneration` or `storageUri`, go in `providerOptions`. With `storageUri`, Veo writes to Cloud Storage and the result has `url` (`gs://...`) instead of bytes.

Google's model card for `veo-3.1-lite-generate-001` is unclear on whether it takes a first frame. If it refuses one, the job fails with a `MediaJobError`; use `veo-3.1-fast-generate-001` instead.

---

## 🎬 Video: Gemini Omni

Gemini Omni runs through the interactions API (`/v1beta1/projects/{project}/locations/global/interactions`). NodeLLM starts it in the background and checks `GET .../interactions/{id}` until it is completed.

```ts
const video = await vertex.generateVideo("The mascot dances behind the counter", {
  model: "gemini-omni-1.2-flash",
  image: "./mascot-rice.png",
  aspectRatio: "9:16",
  durationSeconds: 6,
  resolution: "720p"
});
```

`image` and `lastFrame` become image inputs, and `durationSeconds` becomes `duration: "6s"`. The video comes back inline. Google recommends Cloud Storage delivery for videos over 4 MB; pass it in `providerOptions` (`response_format` with `delivery: "uri"` and `gcs_uri`).

---

## 🎵 Music: Lyria

`lyria-002` returns about 30 seconds of instrumental WAV audio per track.

```ts
const track = await vertex.generateMusic("Upbeat Kerala festival drums with nadaswaram", {
  negativePrompt: "vocals",
  seed: 7
});

await track.save("music.wav");
```

Lyria 2 refuses `seed` together with more than one track, so `n` is ignored when `seed` is set. Lyria 3 models (`lyria-3-clip-preview`, `lyria-3-pro-preview`) run through the interactions API and return MP3; their text replies are in `metadata.text`.

---

## 🔊 Speech: Gemini TTS <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.28.0+</span>

```ts
const speech = await vertex.speak("ഇന്നത്തെ സ്വർണ്ണ വില", { voice: "Kore", instructions: "Warm and clear" });
await speech.save("voice.wav");
```

The default model is `gemini-3.8-flash-tts`. Google serves it from the `global`, `us` and `eu` locations only; pass `location` if `vertexLocation` is another one. It makes `wav`, `pcm`, `mulaw` and `alaw`, not `mp3`. See [Text to Speech](../core-features/text-to-speech.md) for all options.

---

## Retries, One Job at a Time, and Costs

These apply to every Vertex call except chat, and to [OpenRouter video](openrouter.md#video-generation):

- **Retries:** rate limits (429), server errors (5xx) and dropped connections are retried with exponential back-off: 4 tries, starting at 2 s, at most 30 s apart, longer if the provider sends `Retry-After`. Set `mediaRetry: { attempts, delayMs, maxDelayMs }` to change this. A retried start can, in rare cases, start a second job on the provider when the first one was accepted but its answer was lost.
- **One job at a time:** Vertex quotas for video are low. `mediaConcurrency: 1` makes jobs for a project wait for each other, across every `createLLM()` in the process.
- **Costs:** every result has `usage`, with the model, the pictures or seconds, and `cost` in US dollars once you give the model a price. See [Video and Music](../core-features/video-and-music.md#usage-and-cost).

```ts
const vertex = createLLM({
  provider: "vertex",
  vertexCredentials: process.env.VERTEX_KEY_JSON,
  mediaConcurrency: 1,
  mediaRetry: { attempts: 6 }
});
```

Errors map to NodeLLM's types: `AuthenticationError` (401, 403, or a refused key), `BadRequestError` (400), `RateLimitError` (429, after retries), `ServerError` (5xx, after retries). A job Google reports as failed or filtered throws `MediaJobError`, and one that runs past `requestTimeout` throws `MediaTimeoutError`. Both carry `jobId`.

Chats use the chat retries (`maxRetries`) and fallbacks, as on every provider.
