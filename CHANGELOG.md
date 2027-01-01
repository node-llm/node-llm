# Changelog

All notable changes to this project will be documented in this file.

## [1.33.0] - 2027-01-01 (@node-llm/core)

### Features

- **Vertex AI with an API key**: `vertexApiKey` (or `credentials: { apiKey }` on `VertexProvider`) signs requests with a Google Cloud API key, such as one bound to a service account. It needs `vertexProject`. Mistral and other partner chat models still need a service-account key or an access token, and say so.

## [1.32.0] - 2026-12-27 (@node-llm/core)

### Features

- **OpenAI speech**: `speak()` works with `gpt-audio-1.5`, and uses it when you pass no model. OpenAI shuts down `gpt-4o-mini-tts`, `tts-1` and `tts-1-hd` on January 6, 2027, and `speak()` would have stopped working then. **If you pass one of those as `model`, change it before that date.**
  - It costs more ($64 per million audio tokens, was $12), and `usage.cost` is filled in.
  - It is a chat model told to read the text word for word. `metadata.transcript` has what it said, and a warning is logged when that is very different from the text.
  - With `openaiApiBase` set to another server, nothing changes.

## [1.31.4] - 2026-12-26 (@node-llm/core)

### Fixes

- **Tool settings on an instance**: `createLLM()` and `withProvider()` now apply `toolExecution`, `toolConcurrency` and `contextBudget` to their chats and agents. Before, these were ignored there and only worked on the global `config`, on a chat or on an agent. **If you passed `toolExecution: "confirm"` or `"dry-run"` to `createLLM()`, tools ran without asking; after this update they ask, or don't run.** An instance that doesn't set them still follows the global `config`.
- **Default models**: a chat made without a model works again. These defaults had been shut down by their providers, or will be soon:
  - OpenAI: `gpt-6-luna` (was `gpt-4o`, which shuts down on January 14, 2027)
  - Anthropic: `claude-haiku-5-5` (was `claude-3-haiku-20240307`)
  - Gemini: `gemini-3.8-flash` (was `gemini-1.5-flash`)
  - xAI: `grok-4.7` (was `grok-2`)
  - DeepSeek: `deepseek-flash` (was `deepseek-chat`)
  - OpenRouter: `openai/gpt-6-luna` (was `gpt-4o`)
- **Gemini**: `embed()` and `transcribe()` without a model use `gemini-embedding-001` and `gemini-3.8-flash`, not a chat model that has been shut down. Vectors from another model can't be compared with new ones, so embed stored text again.
- **OpenAI**: models newer than the registry, such as a new `gpt-6` one, get `max_completion_tokens`, which they need.
- **Azure**: a deployment named after a model such as `gpt-6.2-sol`, `gpt-5.4-pro` or `gpt-5.3-codex` is recognised as that model. The default stays `gpt-4o`, since on Azure it is the name of your own deployment.
- **Bedrock streams**: tool calls, the finish reason, usage and cost are read from the format Bedrock sends, which names each event in the message's headers. Before, only text and thinking came through. Two or more tool calls in one turn all run, and an error in the stream (throttling, a model failure) is thrown instead of ending the answer early. Aborting ends the stream quietly, and leaving the loop stops the request, as with other providers.
- **Bedrock thinking**: `response.thinking` has the text and signature of a whole answer. Earlier thinking is no longer sent back without its signature, which Bedrock refuses.
- **Gemini usage**: `output_tokens` and `cost` include thinking tokens, which Google bills as output; `reasoning_tokens` has them on their own. They were left out, so costs of thinking models were too low.
- **Gemini streams**: usage is counted once. Every chunk has the count so far, and adding them up broke `maxCost`, which never stopped a streamed ask.
- **Mistral streams**: tool calls and the finish reason are read when they come in the same chunk as the usage. Magistral's thinking arrives as `chunk.thinking`, not mixed into the text.
- **Errors in a stream**: an error a provider reports after its stream has started is the same class the request would have failed with, such as `RateLimitError` or `ServiceUnavailableError`, with the provider's message. If nothing was streamed yet, fallbacks now apply. OpenAI, DeepSeek and xAI errors had the provider's name as their message; Gemini and Mistral errors were ignored.
- **OpenAI-compatible streams**: tool calls and citations are kept when a server ends the stream without `[DONE]`, numbers every call alike or leaves the number out. Events with no space after `data:` are read.
- **Thinking** from OpenRouter and Ollama (`reasoning`) and xAI (`reasoning_content`) is read, in `ask()` and `stream()`.
- A streamed tool call without arguments runs with `{}` instead of failing as invalid JSON.
- A chunk with both text and thinking is passed on once, not twice.

### Changes

- The model registry is synced with models.dev: GPT-6.2 and 6.3, Claude 5.6, Gemini 4 and more, with their prices. Models a provider has retired keep their data, since Azure and gateways may still serve them, and have the date in `metadata.delisted`.

## [0.16.0] - 2026-12-25 (@node-llm/orm)

### Features

- **Queued Messages**: stored chats and agent sessions have `queue()`, `queuedMessages` and `takeQueued()`, as core's chats do. A queued message is saved when it joins, and an answer it follows gets a row of its own, so the store keeps the conversation in the order the model saw it. No migration is needed. Needs `@node-llm/core` 1.31.0; everything else still works with 1.22.0.

## [1.31.1] - 2026-12-25 (@node-llm/core)

### Fixes

- **Vertex AI**: Mistral and partner models sign in again once when Vertex refuses the access token (401), in `ask()` and `stream()`, as Gemini and Claude already did.

## [1.31.0] - 2026-12-25 (@node-llm/core)

### Features

- **Compaction**: `chat.withCompaction(options)` (or `compaction` in the chat's options, or on an agent) summarizes older messages before a chat outgrows its model, and requests send the summary in their place. `history` keeps every message. Options: `atTokens`, `keepTokens`, `model`, `instructions` and `resume`. `chat.compact()` does it at once, `chat.compaction` is the summary to save, and `chat.onCompaction()` runs after each one. Off by default.
- **Queued Messages**: `chat.queue(message)` adds a user message while an ask or stream is running. It joins after the next round of tool results or after the answer, or waits for the next ask with `{ steer: false }`. `withdraw()` takes it back; `chat.queuedMessages` and `chat.takeQueued()` read the queue. Agents have them too.
- Middlewares gain an optional `onQueuedMessage(ctx, message)`, which `PIIMaskMiddleware` uses.

### Fixes

- **Bedrock**: consecutive user messages go out as one, since Converse wants roles to alternate.
- **Mistral**: a user message right after tool results no longer fails; a short assistant message goes between them.

## [0.15.0] - 2026-12-25 (@node-llm/orm)

### Features

- **Compaction**: `chat.withCompaction()` and the `compaction` option, and agent sessions follow their agent's setting. Each summary is recorded as a request. Needs `@node-llm/core` 1.31.0.

## [1.30.0] - 2026-12-25 (@node-llm/core)

### Features

- **Chat on Google Vertex AI**: `provider: "vertex"` now chats, with streaming, tools, structured output and pictures. It serves Gemini, Claude, Mistral and partner models such as `meta/llama-4-maverick-17b-128e-instruct-maas`, signed in with the same service account as its media calls. Gemini and Claude also search the web and count tokens. The default model is `gemini-3.8-flash`. `chat.withParams({ location })` chooses where a chat runs.
- **Images on Azure**: `paint()` draws and edits pictures on GPT Image and FLUX deployments. `azureDeployments` tells NodeLLM which model a deployment runs.

### Changes

- `vertex` chats threw `UnsupportedFeatureError` before, and so did `paint()` on Azure.

## [1.29.0] - 2026-12-25 (@node-llm/core)

### Features

- **Web Search with Citations**: `chat.withWebSearch(options)` (or `webSearch` in the chat's options, or on an agent) lets the model search the web with the provider's own search. Answers carry `citations` (`url`, `title`, `citedText`, `text`, `startIndex`, `endIndex`) and `webSources`, in the same shape everywhere; stream chunks carry them too. Options: `allowedDomains`, `blockedDomains`, `maxUses`, `userLocation` and `providerOptions`. Supported on Anthropic, OpenAI, Azure, xAI, OpenRouter, Gemini, Mistral, DeepSeek and Bedrock (Nova 2). Other models throw `UnsupportedFeatureError`.
- **Counting Searches**: `usage.web_search_requests` counts the searches a request ran, where the provider reports them. `usage.cost` does not include search fees.
- **Streaming Through OpenAI's Responses API**: requests that need it, such as GPT-5.6 with tools, now stream their text as it is written instead of as one chunk.
- `ProviderCapabilities` gains optional `supportsWebSearch`.

### Fixes

- **Anthropic Streaming with Tools**: tool calls in a stream that ends with `stop_reason: "tool_use"` now run. A tool call without arguments gets `{}`, and one cut off at `max_tokens` is left out.
- **Anthropic Streaming Usage**: a streamed reply reports its usage once, with input and output tokens together.
- **Gemini Thinking**: `thinkingConfig` is sent inside `generationConfig`, where Gemini reads it, and `thinking` is no longer sent as an unknown field.

## [0.14.0] - 2026-12-25 (@node-llm/orm)

### Features

- **Web Search**: `chat.withWebSearch()` and the `webSearch` option. Citations and sources are saved in the message's `contentRaw`, for `ask()` and `askStream()`. Needs `@node-llm/core` 1.29.0.

## [0.9.0] - 2026-12-25 (@node-llm/testing)

### Features

- **Citations in Mocks**: `mocker.chat().respond()` takes `citations`, `webSources` and `usage.web_search_requests`.

## [1.28.0] - 2026-12-25 (@node-llm/core)

### Features

- **Text to Speech**: new `speak(text, options)` returns a `GeneratedSpeech` (`data`, `toBuffer()`, `save()`, `voice`, `timestamps`, `usage`). Options: `voice`, `format`, `language`, `speed`, `instructions`, `timestamps` (`"word"` or `"character"`), `requestTimeout` (2 minutes by default), `signal` and `providerOptions`. Supported on ElevenLabs, Gemini, Vertex, xAI, Mistral, OpenRouter, fal, OpenAI and Ollama. Other providers throw `UnsupportedFeatureError`.
- **ElevenLabs Provider**: `provider: "elevenlabs"`, with `elevenlabsApiKey` (`ELEVENLABS_API_KEY`) and `elevenlabsApiBase` (`ELEVENLABS_API_BASE`). It speaks with `eleven_v4` by default.
- **Pricing Speech**: `media.per_million_characters` prices a model by the characters it reads, and `usage.characters` counts them.
- `Provider` gains optional `speak`, and `ProviderCapabilities` optional `supportsSpeech`. Middleware contexts gain `speechOptions`.

OpenAI shuts down its speech endpoint and models on 2027-01-06. `speak()` on the `openai` provider then works only with compatible servers set through `openaiApiBase`.

### Changes

- `paint()` on fal refuses text-to-speech models, which fal would reject. `assumeModelExists: true` skips the check.
- Vertex locations `us` and `eu` use Google's multi-region hosts (`aiplatform.us.rep.googleapis.com`).

## [0.8.0] - 2026-12-25 (@node-llm/testing)

### Features

- **Speech, Video and Music Mocks**: `mocker.speak()`, `mocker.generateVideo()` and `mocker.generateMusic()`. The mocker and the VCR now intercept these calls. Before, they reached the real provider during tests, even in strict mode.

## [1.27.0] - 2026-12-24 (@node-llm/core)

### Features

- **Nano Banana on the Gemini API**: `paint()` on Gemini draws with Gemini image models through `generateContent`, with reference pictures, `aspectRatio` and `imageSize`. `gemini-nano-banana-3` is the default. Before, these models were sent to Imagen's `predict` and failed, and `paint()` without a model was refused. `imagen-*` models still use `predict`.
- **Video on Gemini, xAI and Bedrock**: `generateVideo()` works with Gemini Omni (`gemini-omni-1.2-flash`) through the Gemini API, Grok Imagine (`grok-imagine-video-1.5`, with xAI's own cost in `usage`) and Luma Ray2 on Bedrock (`luma.ray-v2:0`). Bedrock writes to the S3 address in the new `bedrockVideoS3Uri` setting (or `s3Uri` per call) and returns that `s3://` address.
- **Music on Gemini**: `generateMusic()` works with Lyria (`lyria-4` by default) through the Gemini API.
- **Image Usage**: `paint()` on OpenAI, Gemini, xAI and Bedrock sets `usage`, with tokens or cost when the provider reports them.
- **Image Retries and Concurrency**: `paint()` on OpenAI, Gemini, xAI and Bedrock follows `mediaRetry` and `mediaConcurrency` when they are set. Without them nothing changes.

### Changes

- Bedrock image errors are now NodeLLM's typed errors, such as `RateLimitError`, instead of a plain `Error`. They still extend `Error`; the message is now AWS's own.
- `paint()` on Gemini honours a `requestTimeout` passed with the call.
- A failed interaction that Google reports in `errors` keeps its code and message in `MediaJobError`.

## [1.26.0] - 2026-12-21 (@node-llm/core)

Not published on its own; released as part of 1.27.0.

### Features

- **Google Vertex AI Provider**: `provider: "vertex"` signs in as a service account (a JSON key file or its text, or an access token) and bills a Google Cloud project, so Google Cloud credit applies. NodeLLM signs an RS256 JWT for the `cloud-platform` scope, exchanges it at `https://oauth2.googleapis.com/token` (never at a key file's own `token_uri`), and caches the token until five minutes before it expires. Keys and tokens are never logged. Settings: `vertexCredentials` (`GOOGLE_APPLICATION_CREDENTIALS`), `vertexAccessToken`, `vertexProject` (`GOOGLE_CLOUD_PROJECT`), `vertexLocation` (`global` by default) and `vertexRegion` (`us-central1` by default).
- **Pictures on Vertex**: `paint()` with Gemini image models such as `gemini-nano-banana-3` (the default) sends reference pictures inline and `aspectRatio` and `imageSize` as `imageConfig`, and returns the first picture that is not a thought. `imagen-*` models use `predict`.
- **Video Generation**: new `generateVideo(prompt, options)` starts a provider's video job, checks it until it is done and returns a `GeneratedVideo` (`data`, `toBuffer()`, `save()`, `id`, `usage`). Options: `image` (first frame), `lastFrame`, `durationSeconds`, `aspectRatio`, `resolution`, `generateAudio` (off unless set), `requestTimeout` (10 minutes by default), `pollIntervalMs` and `signal`. Supported on Vertex (Veo 3.1 through `predictLongRunning` and `fetchPredictOperation`, `veo-3.1-lite-generate-001` by default; Gemini Omni through the interactions API) and OpenRouter (`POST /videos`; `listVideoModels()` lists models with their frames, aspect ratios and prices). A failed, filtered, cancelled or expired job throws `MediaJobError`; one past its timeout throws `MediaTimeoutError`. Both carry `jobId`.
- **Music Generation**: new `generateMusic(prompt, options)` returns a `GeneratedMusic`. Supported on Vertex: Lyria 2 (`lyria-002`, the default, about 30 s of instrumental WAV) and Lyria 3 (`lyria-3-*`, MP3, through the interactions API).
- **Media Usage and Cost**: pictures, videos and tracks have `usage`, with the provider, model, pictures or seconds, tokens when reported, and `cost` in US dollars. The cost is the provider's own figure (OpenRouter video) or comes from a price registered with the new `media` pricing (`per_image`, `per_second`, `per_item`). `GeneratedImage` gains `usage`; providers without it leave it unset.
- **Media Retries and Concurrency**: media requests on Vertex and OpenRouter video retry rate limits (429), server errors (5xx) and dropped connections with exponential back-off, honouring `Retry-After` (`mediaRetry` to change it). `mediaConcurrency: 1` runs media jobs for a provider account one at a time, across every `createLLM()` in the process.
- `Provider` gains optional `generateVideo` and `generateMusic`, and `ProviderCapabilities` optional `supportsVideoGeneration` and `supportsMusicGeneration`. `handleGeminiError` takes an optional provider name. `GeneratedImage`, `OpenRouterProvider` and `VertexProvider` are exported. Existing providers and code are unchanged.

## [1.25.1] - 2026-12-23 (@node-llm/core)

### Fixes

- **`paint()` on OpenAI Works Again Without a Model**: the default is now `gpt-image-2.6-flare`, for new images and edits. The old defaults, `dall-e-3` and `gpt-image-1`, were shut down by OpenAI on 2026-05-12 and 2026-10-23. `DEFAULT_MODELS.IMAGE` changes with it. A model you name yourself is still sent as it is.
- **Current GPT Image Models Accepted**: `paint()` no longer rejects `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst` and other `gpt-image-*` models that the registry does not list yet.
- **Quality on GPT Image Models**: `quality` is no longer sent as DALL-E's `standard` when you leave it out; OpenAI chooses. `standard` and `hd` are sent as `medium` and `high`. Other models are unchanged.

GPT Image models return image data instead of a link, so `image.url` is `undefined`. `save()`, `toBuffer()`, `toStream()` and `image.data` work as before.

## [1.25.0] - 2026-12-20 (@node-llm/core)

### Features

- **Wrapping Tool Calls**: `chat.aroundToolCall((call, run) => ...)` runs each tool inside your code, so an `AsyncLocalStorage` store (a tenant, a request) reaches tools that run concurrently. A handler that never calls `run` skips the call, and the model is told it was cancelled. Handlers nest, the first registered outermost. Also a chat option and `static aroundToolCall` on agents.
- **Exclusive Tools**: `exclusive = true` on a tool (class, `defineTool` or `ToolDefinition`) makes it run alone. In a concurrent turn, the other calls run in parallel first, then each exclusive call runs by itself. Results keep the order the model asked for them. The flag is never sent to the provider.
- **Dropping Unsupported Parameters**: `chat.withDropUnsupported()` sends a request again without a parameter the model rejects, such as `temperature` on a reasoning model, instead of failing. Each model, fallbacks included, retries on its own. Works for `ask()` and `stream()`, and as `static dropUnsupported` on agents. OpenAI's rejection is now an `UnsupportedParameterError` with `parameter`. It is a `BadRequestError` with the same name, message and status, so existing error handling is unchanged.
- **Counting Tokens**: `chat.countTokens(content?)` returns the input tokens the next request would use, without generating a reply or changing the history. Supported on Anthropic (`/messages/count_tokens`) and Gemini (`:countTokens`). Other providers throw `UnsupportedFeatureError`. Providers can implement the new optional `Provider.countTokens`.

## [0.13.0] - 2026-12-19 (@node-llm/orm)

### Features

- **Prisma 6 and 7**: `@prisma/client` 5, 6 and 7 are all supported (the peer range was `^5.0.0`); the ORM code needed no change. With Prisma 7 installed, `npx node-llm-orm init` writes `schema.prisma` without the datasource `url`, which Prisma 7 rejects, and adds a `prisma.config.ts` that reads `DATABASE_URL` from `.env`. An existing `prisma.config.*` is left alone. Prisma 5 and 6 setups are unchanged.

## [1.24.0] - 2026-12-19 (@node-llm/core)

### Fixes

- **`stream()` Honours the Caller's `signal`**: `chat.stream(content, { signal })` now stops the stream and cancels the provider request when that signal aborts, such as on a client disconnect. Before, only `stream.abort()` or leaving the loop stopped it, and Anthropic, Gemini, DeepSeek, xAI and Mistral kept generating until the reply was done. A stream aborted mid-turn keeps its partial reply in history, as before, but runs no tool calls and starts no new turn.
- **No `signal` in Streaming Request Bodies**: Gemini, DeepSeek and xAI streaming requests no longer send an empty `"signal": {}` field in the JSON body.
- **Local Paths Starting With `http`**: `FileLoader`, `BinaryUtils.toBase64` and `AudioUtils.load` treat only `http://` and `https://` references as URLs, so a local path such as `http-captures/shot.png` is read from disk instead of fetched.
- **WAV Duration**: `AudioUtils.estimateDuration` finds the `fmt ` and `data` chunks instead of assuming a 44-byte header, so WAV files with a `LIST` chunk (such as ffmpeg output) get the right fallback duration.
- **Card Numbers Fully Masked**: `PIIMaskMiddleware` masks card numbers before phone numbers, so no digits of a card number are left behind.
- **Top-Level JSON Arrays in Prose**: `.parsed`, `.data` and `withSchema` extract a JSON array from a reply with text around it, instead of returning `null`.
- **Bare Media Types**: `BinaryUtils.toBase64` uses the bare type from a `Content-Type` header or data URL (`text/plain`, not `text/plain; charset=utf-8`).
- **OpenAI Retry Delay**: a 429 without a `retry-after` header reads the delay from messages such as `Please try again in 1.898s.`, `20ms` or `7m12s`.

### Features

- **fal.ai Provider**: `provider: "fal"` (`falApiKey` / `FAL_KEY`, `falApiBase` / `FAL_API_BASE`) generates images with `paint()` and transcribes audio with `transcribe()` through fal's queue API, with plain `fetch` and no new dependency. The default image model is `fal-ai/flux-pro/v1.1` and any fal image model id works; options such as `seed` or `aspect_ratio` go to the model as they are, `size: "1024x768"` becomes fal's `image_size`. The default transcription model is `fal-ai/elevenlabs/speech-to-text/scribe-v2`, with word timestamps and speaker segments; `fal-ai/whisper` works too. `requestTimeout` covers the whole queued request; when it runs out the request is cancelled on fal and an error with code `FAL_TIMEOUT` and its `requestId` is thrown. `chat()` throws `UnsupportedFeatureError`.
- **Provider Metadata on Images and Transcriptions**: `GeneratedImage.metadata` and `Transcription.metadata` carry provider details when there are any, such as fal's `request_id` for matching requests to billing. `Transcription.meta` includes it only when set.

## [1.23.1] - 2026-11-22 (@node-llm/core)

### Fixes

- **`totalUsage` Includes Subagents**: a chat's or agent's `totalUsage` now includes what subagents started from its asks used (`toTool()`, `runAgents()`, `agentsTool()`), at any depth, as the ask's own `usage` and `maxCost` already did. What `ask()` returns has the subagents' requests in `usageByModel` too, under the model each one used.

## [1.23.0] - 2026-11-22 (@node-llm/core)

### Features

- **Lead and Workers (`runAgents`, `agentsTool`)**: a lead agent can send several agents at once, each on its own task in its own conversation, and merge what they found. `runAgents(jobs, { concurrency, maxCost, failFast, signal, llm })` returns one result per job, in order: `status` (`done`, `failed`, `cancelled`), `content`, `data` parsed by the worker's schema, and its `usage` and `cost`. `agentsTool({ agents, concurrency, maxTasks })` lets the model choose the tasks. Started from a tool, workers count toward the lead's `usage` and `maxCost` and stop once it is reached; a job's `maxCost` caps one worker. A failed worker doesn't stop the others unless `failFast` is set.
- **Subagents Are Cancelled With Their Parent**: a subagent's ask (`toTool()` or a worker) now uses the `signal` of the ask it was started from, and is refused before its first request once an ask above it has reached its `maxCost`.
- **Subagent Hooks**: `beforeSubagentRequest(handler)` and `afterSubagentResponse(handler)` on chats and agents run for every request of any subagent below them, with its `usage`, `model`, `provider`, `latency` and `depth`. A `beforeSubagentRequest` handler that throws stops that subagent.
- **Model per Step (`routeModel`)**: a function on a chat or agent (`routeModel`, `static routeModel`) chooses the model for each request of an ask from `{ turn, toolCalls, messages, model }`, such as an economical model after routine tool calls and the main model for decisions. Works for `ask()` and `stream()`; prompt caching stays on for every model. Each request's response, `afterResponse` hooks and @node-llm/orm request rows carry the model it used, and what `ask()` returns has `usageByModel`.

## [0.12.0] - 2026-11-22 (@node-llm/orm)

### Features

- **Subagent Requests Are Recorded and Stopped by the Store**: sessions and chats record every request of a subagent (`toTool()`, `runAgents()`) as a request row under the answer being written, so totals include what workers spend, and a store's `createRequest` returning `{ stop }` stops the workers too.

## [1.22.1] - 2026-11-22 (@node-llm/core)

### Security

- **Custom Base URLs Can't Be Steered Inside**: requests to a base URL set in config (any `*ApiBase`) no longer follow a redirect to another host, so a gateway can't answer `302` to `169.254.169.254` or an internal service and have the reply read as the model's answer; they throw `ApiBaseRefusedError` (code `API_BASE_REFUSED`), which is not retried. Cloud metadata addresses are refused, checked as each connection is made. Redirects within the same host, private gateways and local models work as before; a provider's default URL is not touched.
- **`apiBaseSecurity.blockPrivateNetwork`**: for apps where users or admins set a base URL, refuses private, loopback, link-local and shared addresses on every connection, so a name that was public when saved can't later point inside (DNS rebinding). New type `ApiBaseSecurity`.

## [1.22.0] - 2026-11-22 (@node-llm/core)

### Security

- **Secret Files and Cloud Metadata Are Refused**: `images`, `files`, Gemini's and OpenAI's image inputs and transcription files no longer load files that hold secrets (`.env` in any form, `.npmrc`, `.netrc`, SSH keys, cloud credential files, `secrets.yml`, `database.yml`, `terraform.tfstate`, anything in `.ssh`, `.aws`, `.kube` or `.git`, `.pem` and `.key` files, `/proc`, `/sys` and `/dev`, and links to them), devices, pipes, or files over 100 MB, and no longer fetch cloud metadata addresses (`169.254.x.x`, `192.0.0.192`, `fd00:ec2::254`, `metadata.google.internal`, and IPv6 forms that carry them). The address is checked when each connection is made, redirects included, so DNS rebinding can't reach them. They throw `FileAccessError`. Ordinary files, files with no extension and other private hosts load as before; `fileSecurity.allowSensitiveFiles` loads secret files again.
- **Remote Files Time Out and Stop at 50 MB While Reading**: a remote file now times out after 60 seconds (`fileSecurity.fetchTimeout`). One without a `content-length` was read in full before its size was checked; it is now stopped once it passes 50 MB, in every loader.
- **More File Rules (`fileSecurity`)**: for apps where a path or URL comes from a user, `root` keeps local files inside a folder (after following links), `blockPrivateNetwork` refuses every private address, `allowedHosts` allows only listed hosts, and `throwOnFetchError` throws instead of passing a failed URL on to the provider. Set on `config`, `createLLM()` or a chat; a chat's rules add to the others instead of replacing them.
- **Gemini Keys Are Sent in a Header**: the key goes in `x-goog-api-key` instead of `?key=` in the URL, so proxies, tracing and error reports that record URLs don't see it.
- **Debug Logs Mask Keys and Files**: with `debug: true`, printed request and response bodies mask keys and tokens (OpenAI, Anthropic, OpenRouter, Google, xAI, Stripe, Slack, AWS `AKIA`/`ASIA` and named secret keys, GitHub `ghp_`/`github_pat_`, JWTs, `Bearer` and `Basic` credentials, PEM private keys), passwords in URLs and fields named like secrets (`apiKey`, `openaiApiKey`, `secretAccessKey`, `token`, `private_key`, ...), and replace base64 files in any field with their size. Prompts and answers are still printed. `logger.error`, which is always on, masks the errors it prints. The patterns are bounded, so long hostile input can't slow them. `redactForLog()` is exported.
- **Provider Errors Mask Keys**: `APIError`'s `message` and `body` mask key-like values (such as an OpenRouter key named in a credit error). Everything else in them is unchanged.
- **Tool Arguments Are Checked Against JSON Schemas**: a tool defined with a JSON Schema (plain definitions, `Tool` classes with one, MCP tools) no longer runs with arguments its schema rules out: missing required fields, wrong types, values outside an `enum`, or extra fields where `additionalProperties` is `false`. The model is told what to fix. Zod tools are checked by Zod as before.
- **Tool Errors Sent to the Model Are Masked and Cut Short**: key-like values and passwords in URLs are masked, and the message is cut to 500 characters.
- **Unknown-Tool Replies Don't List Deferred Tools**: when the model calls a tool that doesn't exist, the reply lists only the tools it can see.
- **Subagent Spending and Nesting Are Limited**: a subagent's requests now count toward its parent ask's `usage` and `maxCost`, and it stops once an ask above it has reached its limit. Subagents nest at most 8 deep; deeper, `AgentDepthError` is thrown, so an agent handing a task to itself can't loop forever.
- **PII Masking Covers Tool Results, Errors and Answers**: `PIIMaskMiddleware` now masks every tool result before the model sees it, a tool's error included (before, only messages present when an ask started were masked), masking JSON results in their string values only so they stay valid. `redactOutput: true`, which was accepted but did nothing, now masks the answer `ask()` returns and the one the history keeps. It also masks international phone numbers and IBANs, and its email pattern is bounded so long input can't slow it.
- **Middlewares Can Change Tool Results**: a new `onToolResult(ctx, toolCall, content, { isError })` hook may return `{ content }` to change any tool result the model is sent; `onToolCallEnd` may too, for successful calls. A `REPLACE` from `onResponse` now also replaces the answer in the history, and another middleware's `"CONTINUE"` no longer hides it. New type `ToolResultChange`.

### Features

- **Subagents**: an agent class goes wherever a tool goes. The model hands it a `task`, a fresh instance works on it in its own conversation, and only the content of its last answer comes back, so its searches and reading never fill the calling conversation. `Agent.toTool(inputs, { name, description, llm })` fixes some of the agent's inputs and lets the model fill the rest. Agents gain `description` and `agentName` (`name` and `description` in `defineAgent()`). A subagent inside an agent runs on that agent's `llm` instance.
- **Cap on Concurrent Tool Calls**: `toolConcurrency` (and `withToolConcurrency`) also takes a number, the most tool calls to run at once. Every call still runs, that many at a time, and results stay in the order the model asked for them. Useful for tools that reach a rate-limited API. Works for chats, streams, agents, `config` and `@node-llm/orm` chats.
- **Context Budgets**: `config.contextBudget = { perResult, perRequest }` (or `chat.withContextBudget()`, or `static contextBudget` on an agent) keeps tool results within shares of the model's context window. A result longer than `perResult` is cut when it is added, with a note telling the model to ask for less. A request larger than `perRequest` leaves out its oldest tool results, in steps of about 15% of the budget so the prompt cache holds; the latest round goes out whenever it fits. `window` sets the context window for a model the registry doesn't know, and `null` turns a budget off.
- **Ending With a Tool**: `endWith: "finish"` on a chat, an agent or one ask names a tool the model must call before its turn ends. When the model ends its turn without calling it, it is reminded once; if it still doesn't, the ask throws `EndToolNotCalledError` with the tool and the ask's usage. `{ tool, reminder }` sets the reminder's wording, a tool that halts the loop counts as called, and `endWith: null` turns it off for one ask. Works for `ask()` and `stream()`.
- **Stall Guard**: `stallGuard: { repeats, noProgress, progress }` on a chat or an agent stops a tool loop that is going nowhere, before its next request, with `StalledError`. `repeats` counts the same call with the same arguments getting the same result; `noProgress` counts calls in a row that failed or got a result the tool already gave in the ask, or that an app's own `progress(call, result, failed)` says made no progress. The error has the `reason`, the `calls`, their `count` and the ask's `usage`, and every call that ran keeps its result in the history. Works for `ask()` and `stream()`; off unless set.
- **Anthropic Structured Outputs**: on Claude models that support it (Fable and Mythos 5, Opus 5 and 4.8, Sonnet 5, Haiku 5 and 4.5, and Opus 4.5 and 4.1), a schema is now sent as `output_config.format`, so the answer is held to it instead of only being asked for in the prompt. Constraints Anthropic doesn't take, such as minimums and lengths, are left out of what is sent, and every object gets `additionalProperties: false`; a Zod schema still checks the full schema on `response.data`. Older models, and schemas with records or self-references, keep the prompt instruction. For `ask()` and `stream()`.
- **Counting Calls a Tool Makes**: `chat.countUsage(usage)` and `agent.countUsage(usage)` count a call made outside the chat's own requests, such as a tool asking a vision model about a screenshot. It is added to the ask running now, so its `usage` and `maxCost` include it, and to `totalUsage`. In `@node-llm/orm`, `session.countCall(answer)` also saves it as a request row under the answer being written, so `stats()` includes it. Works for `ask()` and `stream()`.

### Bug Fixes

- **Readable Schema Errors**: when a structured response doesn't match its Zod schema, `response.data` still throws Zod's `ZodError`, now with a one-line message naming each field, the values the schema allows and the value received, such as `status: Invalid option: expected one of "passed"|"failed" (got "blocked")`. Before, a Zod 4 error's message was its issues as indented JSON, so logs that keep an error's first line showed only `[`. The parts are on `error.problems`. `SchemaSelfCorrection` re-asks with the new message. The docs show how to accept unknown enum values with Zod's `.catch()`.
- **Self-Correction Re-Asks With the Feedback in `ask()`**: a middleware `RETRY`, such as `SchemaSelfCorrection`'s, sent the first request again, without the rejected answer or the feedback, so the model was not told what to fix. It now sends both, as `stream()` already did.
- **Network Errors Are Retried**: a request that can't reach the provider, such as `fetch failed` with `ECONNRESET`, now throws `NetworkError`, with the `host` and the original error as `cause`, and is retried like a server error. Before, fetch's `TypeError` escaped on the first attempt whatever `retry` was set to. It still moves on to a fallback model. The error-handling docs now also say that `InsufficientQuotaError` isn't retried, as the code already did.

## [0.11.0] - 2026-11-22 (@node-llm/orm)

### Security

- **Secrets Aren't Saved**: API keys, tokens, private keys and passwords in URLs are masked in everything a chat or agent session saves (message text, reasoning, thinking, tool arguments and results, a chat's instructions and metadata, and a session's inputs), through the Prisma store or a custom one. Tool arguments stay valid JSON. A chat or session that uses `PIIMaskMiddleware` also saves masked text. `redact` on `createChat`, `loadChat`, `createAgentSession` and `loadAgentSession` masks more. `maskSecrets` and `redactingStore` are exported.

### Features

- **Loaded Sessions Keep Their Tool Calls**: `loadAgentSession()` gives the agent the tool calls of earlier turns with their results, before the answer they led to. Before, it gave only each message's text, so a resumed agent didn't know what it had already looked up. A run that stopped part way, such as when its service restarted, can be loaded and asked to continue: the calls that finished come back, and a call that never finished is left out. Custom stores add an optional `listToolCalls(messageIds)`; without it, sessions load as before.
- **Agent Session Answers Have Their Data**: for an agent with a `schema`, the record `session.ask()` returns has the parsed answer as `data`, typed from the schema, found inside a code fence or surrounding text and checked against a Zod schema, as `response.data` is in core. Before, apps parsed `content` themselves. `data` isn't a column: it isn't saved and is left out when the record is serialized. New types `AgentAnswer` and `AgentData`.
- **Agent Settings per Session**: `createAgentSession()` and `loadAgentSession()` take any agent setting except `schema` for that session, in place of the class's: `maxCost`, `maxTokens`, `temperature`, `thinking`, `keepToolResults`, `promptCache`, `middlewares` and the rest. Before, only `model`, `provider`, `instructions`, `maxToolCalls` and `tools` were passed on, and `loadAgentSession()` took none, so an app had to subclass the agent for each budget. Settings left `undefined` keep the class's. New type `AgentSessionOverrides`.
- **A Store Can Stop a Run**: a `ChatStore` can return `{ stop: reason }` from `createRequest`, such as when a spending limit kept outside the app is reached. The chat or agent session then throws `StoppedByStoreError` with that `reason` before its next request, and on later asks. The tool calls that already ran keep their results in the history. Stores that return nothing work as before.
- **Counting Calls Outside the Agent**: `session.countCall(answer)` saves a call a tool makes, such as asking a vision model about a screenshot, as a request row under the answer being written, and counts it in the agent's usage and `maxCost` (see core's `countUsage`).

### Bug Fixes

- **No Empty Assistant Messages on Load**: an assistant message with no text, left by a run that stopped before it finished, is no longer sent in a loaded session's history. Providers such as Anthropic reject an empty message.

## [0.4.0] - 2026-11-22 (@node-llm/mcp)

### Security

- **Hidden Characters Are Removed From Server Tools**: zero-width, bidirectional-control and Unicode tag characters are removed from the names, descriptions and schemas of a server's tools and prompts, where a server could hide instructions for the model that a person can't see. Visible text is unchanged.
- **Keys in Server Errors Are Masked**: key-like values in an MCP server's error are masked before the model sees it.
- **Sampling Guards**: `sampling: { llm, model, approve, maxTokens, maxCost }` (and `createLLMSamplingHandler(llm, model, guards)`) can refuse a request, cap an answer's length, and cap what a server's sampling spends in total. A refused request throws `SamplingRefusedError`. Without guards, sampling works as before.

## [0.7.0] - 2026-11-22 (@node-llm/testing)

### Security

- **More Key Formats Are Scrubbed From Cassettes**: keys with hyphens (`sk-ant-...`, `sk-proj-...`, `sk-or-v1-...`, which the old pattern missed), xAI keys, AWS access key IDs, GitHub tokens and Bearer tokens, plus the `x-goog-api-key`, `api-key` and `proxy-authorization` headers. An `sk-` inside a word, as in `ask-user`, is no longer scrubbed.

## [1.21.0] - 2026-11-21 (@node-llm/core)

### Features

- **`onFallback` Middleware Hook**: middlewares can now see model fallbacks. `onFallback(context, event)` runs, with the request's own context, before a chat request is sent to a fallback model, for `ask()` and `stream()`. The OpenTelemetry middleware uses it to add a `node_llm.fallback` span event and to name the provider that answered.
- **Native Deferred Tools on Anthropic**: on Claude 4.5 and later, a chat with deferred tools sends every tool on every request, deferred ones with `defer_loading: true`, and sends `tool_search` results as `tool_reference` blocks. The tool list no longer changes when the model loads a tool, so the prompt cache holds. Other providers and older Claude models keep the portable behavior.

### Bug Fixes

- **Finish Reason on Every Provider**: `response.finishReason` is now set by OpenAI (and OpenAI-based providers: Azure, OpenRouter, Ollama), Anthropic, Gemini, DeepSeek and xAI, for both `ask()` and `stream()`. Before, only Bedrock and Mistral set it, and streamed responses never had it. The value is the provider's own (`stop`, `length`, `end_turn`, `max_tokens`, `MAX_TOKENS`, ...). The OpenTelemetry middleware now fills `gen_ai.response.finish_reasons` from it.
- **`keepToolResults` Keeps `tool_search` Results**: windowing no longer replaces `tool_search` results with a placeholder. They are small, and they record which deferred tools a conversation has loaded.
- **Fallbacks Leave Out Settings the Fallback Model Doesn't Take**: the request sent to a fallback model was the one built for the chat's own model. A temperature, thinking setting, forced tool choice or prompt-cache flag that the fallback model rejects made the fallback fail with a bad request, which is not retried. These settings are now left out for a model that doesn't support them, for `ask()` and `stream()`; a predicted output is now also dropped for streams.

## [1.20.1] - 2026-11-12 (@node-llm/core)

### Bug Fixes

- **Fatal Tool Errors Stop the Loop**: a `ToolError` with `fatal: true`, or a 401/403, thrown from a tool built with the `Tool` class or `defineTool` now stops the agent loop and is thrown, as documented. Before, `Tool.handler` turned it into an ordinary error message and the model carried on. Non-fatal errors still reach the model as text.
- **Anthropic Instructions Stay Cached**: with `promptCache` on, the system prompt is sent with its own `cache_control` breakpoint. An app that rewrites earlier messages, such as leaving out old tool results, no longer misses the cache and pays for its instructions and tools in full on every call.

## [1.20.0] - 2026-11-11 (@node-llm/core)

### Features

- **Model Fallbacks**: `chat.withFallbacks(...targets)` tries other models, on the same or another provider, when a request still fails after retries with a rate limit, server or network error. Each request starts on the chat's own model; streams fall back only before their first chunk. `onFallback` reports each attempt, and responses report the model and provider that answered.
- **Deferred Tools**: a tool marked `defer: true` is left out of requests until the model looks for it with a built-in `tool_search` tool; tools a search loads are sent with every later request. What is loaded is read back from the conversation, so it survives serialization. Works on every provider.
- **`rescueFrom` on Tools**: a tool can turn a specific error class thrown by `execute()` into the result the model sees (a string, an object as JSON, or a `ToolHalt`). Handlers match subclasses; the one registered last wins. `defineTool` takes the same handlers as `[ErrorClass, handler]` pairs.
- **OpenTelemetry Tracing Middleware**: `OpenTelemetry(otel)` emits a span per chat, embedding, image, transcription, moderation and judgment call, and a child span per tool call, using the GenAI semantic conventions. Spans never include prompts, responses or tool arguments, and core gains no dependency: the app passes its own `@opentelemetry/api`.
- **Base URL Checks**: every provider checks its `*ApiBase` setting when created. A base URL without `http(s)://`, or one ending in a path NodeLLM adds itself (such as `/chat/completions` or `/messages`), throws a `ConfigurationError` naming the setting and the expected form. `anthropicApiBase` and `geminiApiBase` now reach their providers; before, they were read from config but never passed on.

### Bug Fixes

- **`requestTimeout` Covers the Response Body**: the timeout no longer stops when the headers arrive. Some providers, OpenRouter among them, send headers at once and then hold the body open while the model works. A call to a stalled model then waited forever. Non-streaming calls now fail with `Request timeout after …ms` when the body takes too long. Streams keep the old behavior: the timeout covers the wait for the first response only.

## [1.19.3] - 2026-11-06 (@node-llm/core)

### Features & Bug Fixes

- **Rate Limit Exponential Backoff**: Added automated exponential backoff retry handling for HTTP 429 rate limit errors with `retry-after` header parsing and jittered backoff.
- **GPT-5 Completion Token Compatibility**: Normalized token limit parameters across OpenAI models, ensuring `max_tokens` automatically maps to `max_completion_tokens` for GPT-5, o1/o3/o4 series models and compatible endpoints.
- **Azure Provider Hardening**: Normalized error status translation and capabilities resolution to unify custom endpoint support without branching.

## [1.19.2] - 2026-11-03 (@node-llm/core)

### Bug Fixes

- **Prompt Caching on OpenRouter**: `withPromptCache()` (or `static promptCache = true` on an Agent) now asks OpenRouter to cache prompts for Claude models (`anthropic/...`). Before, the option never reached OpenRouter, so every request was billed at the full input price.
- **Prompt Caching on Bedrock**: the option now adds a cache point after the system prompt and after the latest message, for Claude 3.5 Haiku, 3.7 Sonnet and later, and Nova. Older Claude models, which refuse cache points, are left alone. Blocks marked with `cache_control` keep working as before.
- **Cached Tokens From Every Provider**: `usage.cached_tokens` is now filled in for OpenAI streaming, xAI, DeepSeek (`prompt_cache_hit_tokens`) and Mistral. On DeepSeek and xAI the reported cost is lower when the cache is hit, because cached input is now priced at its own rate; `input_tokens` is unchanged.

Requests are unchanged when prompt caching is off.

## [1.19.1] - 2026-11-03 (@node-llm/core)

### Bug Fixes

- **Nullable Fields Reach Every Provider as Nulls**: Zod schemas, for structured output and for tool arguments, are now sent as standard JSON Schema rather than OpenAPI 3.0. OpenAPI's `nullable: true` made Anthropic reject a nullable object ("property 'nullable' is not supported") and made OpenAI, Mistral, DeepSeek and xAI answer a nullable field with the text `"null"` or an invented value. A nullable field is now `type: ["string", "null"]` (or `anyOf` with `null`), and the `$schema` line is left out. Gemini receives tool parameters through `parametersJsonSchema`, as it already did for structured output.
- **Tool Calling on Gemini 3**: Gemini 3 attaches a `thoughtSignature` to each function call and rejects the next request if it isn't sent back ("Function call is missing a thought_signature"). Tool calls now keep it as `thought_signature`, in normal and streaming responses, and send it back with the call.

## [0.10.1] - 2026-11-03 (@node-llm/orm)

### Bug Fixes

- **Thought Signatures From Agent Sessions**: Agent sessions now save a tool call's `thoughtSignature` (from core 1.19.1), as chats already did.

## [0.10.0] - 2026-11-03 (@node-llm/orm)

### Features

- **Cached Tokens**: Each request records `cachedTokens`, how many of its input tokens the provider served from its prompt cache, so an app can see what caching saved; `cost` already prices them at the cached rate. It needs a new `cachedTokens` column on `LlmRequest` (`migrations/add_cached_tokens.sql`). A database without it keeps saving requests as before.

## [1.19.0] - 2026-11-02 (@node-llm/core)

### Features

- **Azure AI Foundry Provider**: `provider: "azure"` reaches every model deployed on an Azure resource, OpenAI's and others' such as Llama, DeepSeek, Mistral, Grok and Phi, with chat, streaming, tools, structured output, vision, embeddings and model listing. `azureApiBase` takes any address the Azure portal shows (a deployment's, a model endpoint's, the resource's v1 address or the resource itself) and the model is the deployment's name. Requests are signed with the resource's key (`azureApiKey`), as a bearer token on serverless endpoints, or with a Microsoft Entra ID token (`azureAuthToken`). `azureDeployments` maps deployment names to the models they run, so capabilities and cost are known; a deployment NodeLLM doesn't know is assumed able, since Azure decides. Configured from `AZURE_API_KEY`, `AZURE_API_BASE` and `AZURE_AUTH_TOKEN` too.
- **Tools on OpenAI GPT-6**: GPT-6 models, like GPT-5.6, take function tools through the Responses API, on OpenAI and on Azure.
- **Tools on OpenAI GPT-5.6**: GPT-5.6 models reject function tools on Chat Completions ("use /v1/responses"). NodeLLM now sends tool requests for them through OpenAI's Responses API, mapping messages, tool calls and results, images, structured output and reasoning effort, with nothing stored on OpenAI's side. Every other request still uses Chat Completions as before.
- **`envFallback`**: `createLLM({ envFallback: false })` takes keys, base URLs and the provider only from what is passed in code, never from environment variables. Apps that call providers with each customer's key set it, so a missing key fails instead of quietly using the server's own. The default is unchanged.
- **`maxCost`**: A chat option and agent setting that caps what an ask may spend, in US dollars. A tool loop that has spent the limit stops before its next request and throws `CostLimitError` (code `COST_LIMIT`), with the `limit` and `usage`, and the tool calls it didn't run are answered so the chat can be asked again. A safety net for agents whose tools can return very large results.
- **`keepToolResults`**: A chat option and agent setting that sends only the most recent tool results in full, replacing older ones with a short placeholder. Long tool loops, such as an agent reading page after page, no longer resend every earlier result on every request. Results are left out in blocks of N, so the start of the conversation changes only every N requests and prompt caching keeps working. The chat's history keeps them all.
- **Response Latency**: Each response has `latency`, how long the provider took to answer that request in milliseconds, set before `afterResponse` hooks run and kept by `withContent()`. What `ask()` returns has the total across its requests. The ORM records it as each request's `duration`, which was always `0` before.
- **Prompt Caching**: `withPromptCache()`, the `promptCache` chat option and `static promptCache` on Agents cache the repeated start of each request (instructions, tools and earlier turns) on Anthropic, so an agent loop pays the full input price once. Providers that cache automatically are unaffected. Providers declare it with the new optional `supportsPromptCaching(model)` capability.
- **`defineTool()`**: Defines a tool without a class, with the arguments of `execute` typed from its Zod schema, as `defineAgent()` does for agents.
- **Zod 4 Schemas**: `withSchema()`, the `schema` option, Agents and `Tool` accept Zod 4 schemas (Zod 4.2 or later, from `"zod"`) as well as Zod 3, with types inferred from either. Schemas are recognised by shape, so a schema from another copy of Zod validates too; before, it skipped validation silently.
- **Adaptive Thinking for Claude**: On Claude generations that only think adaptively (Opus 4.7 and later, Sonnet 5 and later, Fable), `withEffort()` and `withThinking({ effort })` now send adaptive thinking with `output_config.effort`. Before, effort was not sent to Anthropic, and these models reject a fixed `budget`. `effort` also accepts `"xhigh"` and `"max"`.
- **Thinking Display**: `withThinking({ display: "summarized" })` returns a summary of Claude's thinking, which newer models hide by default.
- **Typed `defineAgent()` Output**: `defineAgent({ schema })` infers the Zod schema's type, so `response.data` is typed without repeating the schema as a type argument.
- **`LLMConfig` Type**: The options type `createLLM()` takes is now exported, so an app can build them (for example a provider and its key from its own settings) without reaching for `Parameters<typeof createLLM>`.
- **`ToolCallLimitError`**: Reaching `maxToolCalls` now throws `ToolCallLimitError` (code `TOOL_CALL_LIMIT`) instead of a plain `Error`. It carries the `limit` and the `usage` of every request in that ask. The message is unchanged.

### Bug Fixes

- **Zod Security Fix**: Core now depends on Zod 4.6.6 or later, which fixes a memory exhaustion advisory (GHSA-mrhx-c7xc-m3w5) that has no fix in Zod 3. The `z` NodeLLM exports is unchanged: it is still the Zod 3 API, now from `zod/v3`, and Zod 3 and Zod 4 schemas work as before.
- **Billing Errors on Every Provider**: Whether an account can't pay is now decided the same way for every provider (status 402, the `insufficient_quota` code, or wording such as "credit balance", "insufficient balance" or "billing"), and is always an `InsufficientQuotaError`. Before, each provider checked differently: Anthropic's 400 and xAI's billing errors weren't recognised, and only DeepSeek handled 402. A plain "quota" is no longer treated as billing, since Gemini and others use it for per-minute rate limits, which should be retried. The xAI handler no longer prints raw error bodies to the console.
- **No Retries When Out of Quota**: `InsufficientQuotaError` is a `RateLimitError`, so retries kept trying an account with no credit or quota left, with growing back-off. It now fails straight away, as other fatal errors do.
- **`beforeRequest` in Tool Loops**: `ask()` ran `beforeRequest` hooks only on the first request; the requests that follow each round of tool calls skipped them, so content policy hooks (such as redaction) didn't apply to tool results. They now run on every request, as they already did when streaming.
- **Prompt Cache Usage and Cost**: On Anthropic and Bedrock, `input_tokens` now includes tokens read from and written to the prompt cache, as it does on the other providers, and `total_tokens` with it. Before, cached input was subtracted from a total that didn't include it, so the cost of a cached request was too low or even negative. Cache writes are now priced at the model's cache write rate (1.25x input on Claude). Streaming requests to Anthropic now report cache usage too.
- **Anthropic Streaming Parameters**: Streaming requests to Anthropic now send extra parameters, such as those from `withParams()`, as non-streaming requests already did. Both now build the same request body.
- **Cancelling Requests**: An `AbortSignal` passed to `ask()` now cancels the request on Anthropic, Bedrock, DeepSeek, Gemini, Mistral and xAI, as it already did on OpenAI. Before, those providers ignored it, and Anthropic, DeepSeek, Gemini and xAI also sent it in the request body.
- **Temperature on Models That Reject It**: Claude Opus 4.7 and later, the Claude 5 family, OpenAI's reasoning models and others return an error when a request sets a temperature. For models the registry marks this way, chats and agents now send the request without one and log a warning once per model. Providers declare it with the new optional `supportsTemperature(model)` capability.
- **Tool Call Limit Leaves a Valid History**: When `maxToolCalls` is reached, the tool calls the model asked for but that weren't run are now answered with an error result. Before, the history ended with unanswered tool calls, which providers reject, so the chat could not be asked again.
- **Streaming Tool Call Limit**: `stream()` counted every model request against `maxToolCalls`, so it allowed one round of tool calls fewer than `ask()`. Both now count rounds of tool calls.
- **Agent and Chat `provider` Option**: An Agent's `provider` (static or passed to the constructor) and `chat(model, { provider })` now choose the provider. Before, they were ignored, so the chat used the instance's own provider, or threw `LLM provider not configured` when it had none (for example `NodeLLM` without `NODELLM_PROVIDER`).

### Improvements

- **Model Catalog Sync**: `models.json` now records each model's thinking controls (`metadata.reasoning_options`) and whether it accepts a temperature (`metadata.temperature`) from models.dev.

### Deprecations

- **Zod 3 schemas**: still supported, but deprecated and may be removed in a future major version. Use Zod 4 for new code. The `z` exported by `@node-llm/core` stays Zod 3 until then.

### Compatibility

- Anthropic and Bedrock `input_tokens` and `total_tokens` are higher for requests that read or write the prompt cache, because they now include those tokens.
- Zod 3 schemas are converted and validated exactly as before.
- `stream()` allows one more round of tool calls than before, matching `ask()`.
- After `maxToolCalls` is reached, the chat history ends with an error tool result for each call that wasn't run.
- Requests to budget-thinking Claude models (Sonnet 4.5, Haiku 4.5, Opus 4.5, Opus 4.6, Sonnet 4.6) are unchanged: `budget` is sent as before, and `effort` alone is still not sent.

## [0.3.1] - 2026-11-02 (@node-llm/mcp)

### Bug Fixes

- **MCP SDK Security Fixes**: `@modelcontextprotocol/sdk` is now 1.32.0 or later, which fixes advisories on OAuth credentials sent to a server-chosen authorization server, cross-origin redirects re-sending headers, unbounded request bodies and batches, and tasks not tied to their session.

## [0.9.0] - 2026-11-02 (@node-llm/orm)

### Features

- **Custom Stores**: Chats and agent sessions record through a `ChatStore`. A Prisma client still works as before (it is wrapped in the new `PrismaStore`); any other store, such as one that sends records to your own API, can be passed in its place. `isChatStore()`, `PrismaStore` and the store record types are exported.
- **Prisma Is Optional**: `@prisma/client` is now an optional peer dependency and the build no longer runs `prisma generate`, since only the Prisma store uses Prisma. Apps with their own store don't install it.
- **Session Tools**: `createAgentSession()` takes `tools`, for tools built per session (for example ones bound to a user's data), used in place of the agent class's own.

### Bug Fixes

- **Agent Session Request Duration**: Requests recorded by agent sessions now store the response's latency. Before, their `duration` was always `0`.

## [1.18.0] - 2026-10-03 (@node-llm/core)

### Features

- **Judgments**: `NodeLLM.judge()` asks TypeSafe's Jev models (`jev-latest`, `jev-preview`) yes/no, multiple-choice and scored questions about a piece of state, and returns calibrated probabilities and confidence per answer. Build questions with `probability()`, `choice()` and `score()`, or reuse a set with `defineJudge()`. Configure with `typesafeApiKey` (`TYPESAFE_API_KEY`, or `JEV_API_KEY`). Usage is priced at $0.042 per million input tokens.
- **Typed Structured Output**: `withSchema(zodSchema)` now infers the schema's type, so `response.data` from `Chat#ask()` and `Agent#ask()`/`say()` is typed instead of `unknown`.

### Bug Fixes

- **`schema` Chat Option**: A Zod schema or plain JSON Schema passed as the `schema` option no longer throws when the request is built; it is converted as `withSchema()` does.
- **Tool Typing**: `Tool`'s argument type defaults to `Record<string, any>`, so `execute({ location })` overrides compile and the tool is accepted by `withTool()`. Tool-call hooks (`onToolCall`, `onToolCallStart`, `onToolCallEnd`, `onConfirmToolCall` and the Agent hooks) receive a `ToolCall`.
- **Tool Execution Mode**: `withToolExecution()`, the `toolExecution` chat option and the `createLLM` config accept the mode's string value (`"confirm"`) as well as the enum member.
- **Transcription Options**: `transcribe()` accepts `timestamp_granularities`.

### Improvements

- **Model Catalog Sync**: Refreshed `models.json` and aliases with the latest provider model catalogs.
- **Docs**: Every code example in the docs and READMEs now compiles and runs; broken links and retired model IDs are fixed.

### Compatibility

- Annotating a chat with a data type before setting a schema, as in `const chat: Chat<Person> = NodeLLM.chat()`, no longer compiles. Use `NodeLLM.chat().withSchema(PersonSchema)`, which infers the type.

## [0.3.0] - 2026-10-03 (@node-llm/mcp)

### Features

- **`MCPPrompt.getMessages()`**: Resolves a prompt and returns NodeLLM messages, ready for `chat.addMessages()`. Converts text, images, audio and resources. `get()` still returns MCP's own format, which a chat cannot send.

### Bug Fixes

- **Installable from npm**: The `@node-llm/core` peer dependency was published as `workspace:*`, so `npm install @node-llm/mcp` failed with `EUNSUPPORTEDPROTOCOL`. It is now `^1.17.0`.

## [0.6.0] - 2026-10-03 (@node-llm/testing)

### Features

- **Judgment Mocking**: `mocker.judge()` mocks `NodeLLM.judge()` calls, and VCR records and replays them.

### Improvements

- **Shared Method Registry**: VCR and the Mocker intercept provider methods from one shared registry, so a new provider method is covered by both.

## [1.17.0] - 2026-07-04 (@node-llm/core)

### Features

- **Concurrent Tool Execution**: Opt-in `toolConcurrency` config / `withToolConcurrency()` executes independent tool calls in parallel within `ask()`, `stream()`, and Agent mode instead of one at a time.
- **Additive Callback Stacking**: `on*()`, `beforeRequest()`, and `afterResponse()` handlers now stack instead of silently overwriting the previous registration, so independent concerns can each register their own hook.
- **Bedrock Custom Endpoints**: Added `bedrockApiBase` for routing Bedrock requests through a custom endpoint.
- **`ToolChoice` Export**: Exposed the `ToolChoice` type from the package root for downstream packages (e.g. `@node-llm/orm`).

### Improvements

- **Provider Factory Typing**: Widened `registerProvider()`'s factory type to accept configuration.
- **Tool Response Fidelity**: Metadata and attachments now carry through to the final tool-call response.
- **Model Catalog Sync**: Refreshed `models.json` and aliases with the latest provider model catalogs.

## [0.2.0] - 2026-07-04 (@node-llm/mcp)

### Features

- **MCP Sampling Support**: Servers can now request LLM completions from the client via `sampling/createMessage`. `createLLMSamplingHandler()` answers these requests using an existing NodeLLM instance, or pass a custom handler for full control over the response.

## [0.8.0] - 2026-07-04 (@node-llm/orm)

### Features

- **Tool Execution Options**: `withToolConcurrency()`, `withToolExecution()` (`auto` / `confirm` / `dry-run`), `onConfirmToolCall()`, and `onToolCallError()` bring core's tool-orchestration controls to Prisma-backed chats.
- **Tool Choice & Schema Options**: `withToolChoice()`, `withToolCalls()`, and `withSchema()` are now supported in the ORM adapter.

## [0.5.1] - 2026-07-04 (@node-llm/testing)

### Bug Fixes

- **VCR Auto-Naming Race**: Fixed an async race condition in VCR cassette auto-naming.

### Improvements

- **Peer Dependency**: `vitest` is now declared as a peer dependency instead of a hard dependency, avoiding version resolution conflicts with a consumer's own vitest install.

## [1.16.0] - 2026-04-18 (@node-llm/core)

### Features

- **Advanced Tool Control**: Precise orchestration of model tool behavior via `choice` and `calls` parameters.
  - `choice`: Mandatory tool usage (`required`), specific tool forcing (`"tool_name"`), or disabling (`none`).
  - `calls`: Control over parallel vs. sequential tool execution (`one` vs. `many`).
- **Robust Tool Error Recovery**: Intelligent handling of tool calling failures to enable model self-correction.
  - Intercepts hallucinated tool calls and returns descriptive "unavailable tool" messages with valid alternatives.
  - Converts Zod validation errors and runtime execution failures into model-readable feedback strings.
- **Normalized Provider Orchestration**: Unified tool-control behavior across OpenAI, Anthropic, Gemini, Bedrock, and Mistral.
- **Advanced Transcription**: Deep diarization and word-level timestamp support.
  - Added `timestamp_granularities` for precise word-level timing in Whisper.
  - Enhanced `Transcription` class with `.meta` and `.raw` getters for DB parity with `ChatResponseString`.
  - Fixed speaker-label preservation across OpenAI and Mistral transcription adapters.
- **Gemini 2.5 Advanced Support**:
  - **Structured Output**: Native `responseJsonSchema` respect with improved `nullable` and `anyOf` mapping.
  - **Parallel Tool Support**: Grouped tool responses in a single message for higher accuracy.
  - **Inline Generated Images**: Surface model-generated images (like Gemini Nano) as `attachments` directly in the chat response.
- **Advanced Image Editing & Manipulation**:
  - **In-painting & Edits**: Added support for editing existing images via `images` and `mask` parameters.
  - **Image Variations**: Generate new variations of a source image by providing it to the `paint()` method without a prompt.
  - **Broad Asset Support**: Seamlessly handle local files, remote URLs, and base64 strings as image sources.
  - **Multimodal Cost Tracking**: Added `image_tokens` to usage tracking with automated cost calculation in the `ModelRegistry`.
  - **Enhanced OpenAI Image Support**: Native integration with `/v1/images/edits` and `/v1/images/variations` endpoints, including automatic fallback to `gpt-image-1` (DALL-E 2) for manipulation tasks.

### Improvements

- **Code Consolidation**: Unified OpenAI-compatible `tool_choice` normalization logic into a shared utility.
- **TypeScript Alignment**: Hardened type definitions for `ToolChoice` and provider-specific request bodies.
- **Enhanced Verification**: New comprehensive unit test suite for tool failure recovery paths and updated example scripts.
- **Testing DX**: Major upgrades to `@node-llm/testing` mocker.
  - Added `.throws()` support for chaos engineering and failure simulation.
  - Improved `.callsTool()` to support simultaneous conversational content.
  - Surfaced `thinking`, `metadata`, and `reasoning` through the mock execution proxy.

## [1.15.0] - 2026-03-28 (@node-llm/core)

### Features

- **Schema Self-Correction Middleware**: Automated detection and repair of LLM validation failures.
  - Intercepts Zod validation errors in structured outputs and provides specific re-prompt feedback.
  - Integrated with Agent tool-calling to automatically recover from malformed tool arguments.
  - Configurable `maxRetries` (default: 2) for multi-round correction loops.
- **Middleware Lifecycle Directives**: Core middleware system now supports `RETRY`, `REPLACE`, `STOP`, and `CONTINUE` directives for fine-grained execution flow control.
- **Agent Middleware DSL**: Declarative support for middlewares in `Agent` classes and `defineAgent()`.

### Improvements

- **Production-Grade Type Safety**: Hardened `Agent.ts` and `Chat.ts` types to remove usage of `any`, improving reliability and developer ergonomics.

## [0.7.0] - 2026-03-28 (@node-llm/orm)

### Features

- **Enhanced Tool Persistence**: Correctly capture schema-validated tool arguments in `AgentSession` hooks.
- **Self-Correction Tracking**: New `correctionRounds` column in `LlmRequest` to track middleware retry attempts when using `SchemaSelfCorrection`.
- **Improved Type Safety**: Resolved generic constraint issues in `createAgentSession` to better support user-defined agent interfaces.

## [1.14.1] - 2026-03-14 (@node-llm/core)

### Bug Fixes

- **Config Propagation**: Fixed `requestTimeout`, `maxTokens`, and `maxToolCalls` not being passed from `createLLM()` config to `Chat` instances (fixes #47).
- **Node.js 22+ Compatibility**: Changed JSON import syntax from `assert` to `with` for import attributes (requires Node.js 20.10+).

### Security

- Updated `rollup` to 4.59.0 to fix CVE path traversal vulnerability.
- Updated `undici` to 7.24.1 to fix CVE-2026-1526 WebSocket DoS vulnerability.
- Updated `flatted` to 3.4.1 to fix CVE DoS vulnerability.

## [1.14.0] - 2026-03-03 (@node-llm/core)

### Features

- **Mistral Provider**: Full integration with Mistral AI API.
  - Chat completions with streaming support.
  - Magistral reasoning models with thinking/reasoning extraction.
  - Tool calling and structured output with JSON schema.
  - Embeddings via `mistral-embed` model.
  - Vision support with Pixtral models.
  - Audio transcription.
  - Content moderation.
  - Model discovery.
- **Unified API**: Mistral follows the same provider-agnostic interface as OpenAI, Anthropic, Gemini, etc.

### Documentation

- Added Mistral provider guide with configuration and examples.
- Updated all feature documentation to include Mistral support.
- Added 10 Mistral example scripts covering chat, streaming, reasoning, tools, structured output, embeddings, vision, transcription, moderation, and model discovery.

## [1.12.0] - 2026-02-22 (@node-llm/core)

### Features

- **Lazy Agent Evaluation**: Support for defining `instructions` and `tools` as functions that resolve at runtime based on provided `inputs`.
- **Runtime Agent Inputs**: Pass dynamic context (e.g., user preferences, scope) via `agent.ask(msg, { inputs })` for per-turn configuration overrides.
- **Agent Telemetry Hooks**: Integrated delegation of life-cycle events (`onToolCallStart`, `onToolCallEnd`, `afterResponse`) from Agents to underlying Chat instances, enabling declarative observability.

## [0.6.0] - 2026-02-22 (@node-llm/orm)

### Features

- **Automated Agent Persistence**: `AgentSession` now automatically registers internal hooks to persist tool calls and provider request metrics (tokens, latency) to the database.
- **Dynamic Metadata Updates**: Added `session.updateMetadata()` for mid-conversation context updates with immediate agent re-resolution.
- **Proof-of-Concept**: Full integration in HR Chatbot example demonstrating persistent multi-turn agent conversations with a complete audit trail.

## [1.11.0] - 2026-02-07 (@node-llm/core)

### Features

- **Agent Class**: Declarative DSL for defining agents with static properties (model, instructions, tools, temperature, thinking, schema).
- **ToolHalt Mechanism**: Early termination of agentic loops via `this.halt(result)` in Tool.execute().
- **defineAgent()**: Inline agent definition without creating a class.
- **Agent Inheritance**: Child agents inherit parent static properties.
- **Instance Overrides**: Override static properties at instantiation (temperature, maxTokens, etc.).

### Documentation

- Comprehensive Agent documentation with examples for RAG, model routing, and multi-agent patterns.
- Added doc tests for Agent, Tool, and ToolHalt patterns.

## [0.5.0] - 2026-02-07 (@node-llm/orm)

### Features

- **AgentSession**: Persistent agent conversations following "Code Wins" principle.
  - `createAgentSession()`: Create new session with metadata.
  - `loadAgentSession()`: Resume session by ID with class validation.
  - Agent class defines behavior (model, tools, instructions), database provides history.
- **Idempotent Migrations**: Safe migration files for LlmAgentSession table.
- **Custom Table Names**: Support for custom table name mapping.

## [0.5.0] - 2026-02-07 (@node-llm/testing)

### Features

- **Agent Testing Support**:
  - `mocker.callsTools()`: Mock responses that trigger multiple tool calls.
  - `mocker.sequence()`: Return different responses for multi-turn agent conversations.
  - `mocker.times(n)`: Limit mock matches with fallthrough behavior.
- **Improved Matching**: First-match semantics enable `times()` fallthrough patterns.

## [1.10.0] - 2026-02-01 (@node-llm/core)

### Features

- **Middleware Architecture**: Standardized interception layer for LLM requests and responses.
- **Global & Local Interceptors**: Support for global middlewares via `createLLM` and local overrides in `chat()`.
- **Standard Middleware Library**:
  - `PIIMaskMiddleware`: Automated sensitive data masking.
  - `CostGuardMiddleware`: Budget enforcement and cost monitoring.
  - `UsageLoggerMiddleware`: Unified telemetry for token usage.
- **Architectural Refinement**: Enhanced the `NodeLLM` instance with lazy-initialization and internal immutability for better configuration safety in concurrent environments.
- **Enhanced Hooks**: New `onError` hook for robust error orchestration across the pipeline.

### Improvements

- **Streaming Stability**: Fixed critical state-sharing bug in multi-turn tool loops during streaming.
- **Lazy Initialization**: Better support for `dotenv` and other environment loaders in ESM.

## [0.4.0] - 2026-02-01 (@node-llm/orm)

### Features

- **Middleware Support**: Native support for LLM middlewares in `BaseChat` and `Chat` adapters.
- **Persistence Strictness**: Automatically strips NodeLLM runtime options (middlewares, temperature, thinking, etc.) before persisting chat records to the database.
- **Improved Table Lookup**: Robust Prisma table detection with case-insensitive matching and improved error messaging.

## [0.4.0] - 2026-02-01 (@node-llm/testing)

### Features

- **Middleware Support**: Added comprehensive middleware orchestration in `Mocker`, allowing testing of middleware logic with mocked LLM calls.
- **History Tracking**: Refined internal call history tracking with improved metadata capture.

## [0.3.0] - 2026-01-27 (@node-llm/orm)

### Features

- **Type-Safe Schema Support**: Updated `BaseChat` to handle generic types for structured outputs, mirroring core package improvements.
- **Dependency Update**: Bumped peer dependency for `@node-llm/core` to `^1.9.0`.

## [0.3.0] - 2026-01-27 (@node-llm/testing)

### Features

- **Mocker History**: Added internal call history tracking to the `Mocker` class.
- **Enhanced Verification**: Added `getCalls()` and `getLastCall()` methods for detailed assertion of mock interactions during tests.
- **Type Safety**: Improved type definitions for mock matchers and responses.

## [1.9.0] - 2026-01-27 (@node-llm/core)

### Features

- **Type-Safe Structured Outputs**: Enhanced `.withSchema(schema)` to return a generic `Chat<T>` instance, providing full TypeScript intellisense for validated data.
- **Robust JSON Extraction**: New `extractJson` utility that handles conversational filler and markdown code blocks, ensuring reliable parsing even from "chatty" models.
- **ActiveRecord-style Response Validation**:
  - Added `.data` property to `ChatResponseString` with automatic Zod validation.
  - Added `.safeData` (null on failure) and `.isValid` helpers for elegant error handling.
- **Community Governance**:
  - Added `SECURITY.md` with an "Agentic Zero Trust" philosophy and formal reporting process.
  - Added `CODE_OF_CONDUCT.md` based on the Contributor Covenant.

## [1.8.0] - 2026-01-24 (@node-llm/core)

### Features

- **AWS Bedrock Provider**: Complete integration with Amazon Bedrock service.
  - Support for Converse API with custom SigV4 authentication.
  - Nova model family support (nova-lite, nova-pro, nova-micro).
  - Streaming responses for real-time text generation.
  - Multimodal vision capabilities for image understanding.
  - Native reasoning support for advanced model capabilities.
  - Embeddings support for text vectorization.
  - Image generation using Amazon Titan models.
  - Prompt caching for improved performance and cost efficiency.
  - Guardrails support for content safety and compliance.
  - User-friendly error mapping for billing and access issues.
  - Model listing functionality for available Bedrock models.

### Improvements

- **Token Calculation**: Fixed token usage calculation for better accuracy.
- **Documentation**: Added comprehensive documentation for Bedrock provider.
- **Test Stability**: Improved VCR infrastructure for multi-provider support and stabilized test suite.

## [1.7.0] - 2026-01-22 (@node-llm/core)

### Features

- **Extended Thinking**: Standardized support for reasoning-focused models like OpenAI o1/o3, Anthropic Claude 3.7, and DeepSeek R1.
  - Added `.withThinking({ budget })` and `.withEffort(level)` fluent methods to `Chat`.
  - Structured `ThinkingResult` in responses containing `text`, `signature`, and `tokens`.
  - Multi-provider support: OpenAI (reasoning effort), Anthropic (thinking budget), Gemini (thought parts), and DeepSeek (reasoning content).
  - Streaming support for thinking chunks across all supported providers.

## [0.2.0] - 2026-01-22 (@node-llm/orm)

### Features

- **Thinking Persistence**: Added support for persisting extended thinking data.
  - New fields in `LlmMessage`: `thinkingText`, `thinkingSignature`, and `thinkingTokens`.
  - New field in `LlmToolCall`: `thoughtSignature`.
  - Fluent `.withThinking()` and `.withEffort()` methods added to `BaseChat`.
  - Automatic aggregation and storage of thinking results in both standard and streaming (`askStream`) modes.
- **Incremental Migrations**: Formalized database management workflow.
  - Shifted from `db push` to professional **Prisma Migrate** workflow for safe, versioned schema updates.
  - Added repository-wide `prisma/migrations` folder for reproducible deployments.
  - New built-in scripts: `npm run db:migrate`, `npm run db:deploy`, and `npm run db:status`.
  - Comprehensive [Database Migration Guide](https://nodellm.dev/orm/migrations) for application scaling.

## [1.6.2] - 2026-01-21 (@node-llm/core)

### Extensibility

- **fetchWithTimeout Export**: Exported `fetchWithTimeout` utility from the core package to support custom providers that need manual request signing while maintaining library-standard timeout protections.

## [0.1.2] - 2026-01-21 (@node-llm/orm)

### Compatibility

- **Custom Provider Support**: Verified and improved support for custom LLM providers. Custom providers registered via `NodeLLM.registerProvider()` now work seamlessly with the ORM's automated persistence layer.

## [1.6.1] - 2026-01-19 (@node-llm/core)

### Documentation & Examples

- **Example Reorganization**: Better structure for examples, separating full applications from scripts.
- **Improved READMEs**: Updated examples to use absolute GitHub URLs for better compatibility with npm.
- **ORM Integration**: Added references to the new `@node-llm/orm` package.
- **Test Stability**: Fixed integration test paths for vision and audio examples after reorganization.

## [0.1.1] - 2026-01-19 (@node-llm/orm)

### Fixed

- **Broken Links**: Corrected documentation and example links in README.

## [0.1.0] - 2026-01-18 (@node-llm/orm)

### Added

- **Initial Release**: Comprehensive persistence layer for NodeLLM using Prisma.
- **Chat Persistence**: Automatic tracking of chat sessions, messages, and history.
- **Streaming Support**: `chat.askStream()` with automatic token persistence.
- **Tool Audit Trail**: Tracking of every tool execution, parameters, and results.
- **API Metrics**: Automatic logging of latency, token usage, and cost.

## [1.6.0] - 2026-01-16 (@node-llm/core)

### Major Changes

- **Rename LLM to NodeLLM**: Standardized naming across the library. `createLLM` now returns a `NodeLLM` instance.
- **Singleton Removal**: Moved away from global singleton patterns to support multiple independent LLM instances.
- **Improved Factory Pattern**: Refactored `createLLM()` for better provider initialization and type safety.

## [1.5.4] - 2026-01-15

### Fixed

- **Async I/O Safety**: Refactored internal file loading utilities (`Binary.ts`, `FileLoader.ts`) to strictly use non-blocking `fs.promises` for all file operations, eliminating potential event loop blocking in high-throughput node servers.

### Changed

- **Centralized Logging**: Replaced scattered `console.log/error/warn` calls with a unified `Logger` adapter. All internal library logs now respect `NODELLM_DEBUG=true` configuration and use a consistent format, preventing log pollution in production environments.

## [1.5.3] - 2026-01-15

### Fixed

- **Multi-turn Tool Loop State Loss (CRITICAL)**: Fixed a critical bug where `response_format` (Structured Outputs), `temperature`, `max_tokens`, and provider-specific `params` were being dropped after the first tool call in agentic workflows. This caused the model to revert to plain text or markdown in subsequent turns, resulting in empty or malformed data when using `withSchema()`. The fix ensures all configuration state is maintained across all tool-calling turns in `Chat.ask()`.
- **ToolHandler Serialization**: Ensuring tool return values are always stringified before being sent back to the LLM. This fixes issues where tools returning objects would cause provider errors, enabling better "AI Self-Correction" workflows where the model sees the raw object data.

### Added

- **AbortSignal Support**: Added proper cancellation support for long-running LLM requests via `signal?: AbortSignal` in `AskOptions`. Users can now abort requests using standard `AbortController`, enabling proper cleanup in interactive applications and server environments. The signal is propagated through all tool-calling turns and underlying fetch requests.

## [1.5.2] - 2026-01-15

### Fixed

- **ESM & Dotenv Safety**: Implemented lazy initialization for all environment-backed configuration (like `OPENAI_API_KEY`). This resolves race conditions where `process.env` might be accessed before `dotenv.config()` is called in ESM modules.
- **OpenAI o1/o3-mini Compatibility**: Automatically map `max_tokens` to `max_completion_tokens` for OpenAI reasoning models, which are required for these specific models.
- **withProvider Inheritance**: Fixed a bug where scoped instances created via `withProvider()` failed to inherit global defaults due to getter-based property enumeration.
- **Process Lifecycle Protection**: Added unreferenced timers and explicit exit handling to prevent Node.js processes from hanging after completion.
- **Ollama Base URL**: Fixed a typo in the `ollamaApiBase` configuration setter.

### Added

- **Reasoning Content Capture**: Support for capturing and returning `reasoning_content` (thinking text) from OpenAI reasoning models.
- **Enhanced Usage Tracking**: Precise capture of `reasoning_tokens` and `cached_tokens` in usage metadata for supported providers.

### Changed

- **Internal Architecture Cleanup**: Refactored shared validation and tool execution logic between `Chat.ask()` and `Chat.stream()` for 100% feature parity and better maintainability.
- **Configuration Snapshotting**: Enhanced the internal configuration system to support dynamic property discovery and cloning for custom providers.

## [1.5.0] - 2026-01-12

### Added

- **🚦 Tool Execution Policies**: Introduced granular control over tool execution with three modes:
  - `auto` (default): Tools execute automatically as proposed by the LLM
  - `confirm`: Human-in-the-loop approval via `onConfirmToolCall` hook before each tool execution
  - `dry-run`: Model proposes tools but execution is prevented, returning the plan for inspection
- **ToolExecutionMode Enum**: New exported enum for type-safe execution mode configuration
- **Tool Call Inspection**: Added `tool_calls` property to `ChatResponseString` for inspecting proposed tool executions
- **Enhanced Observability**: New audit hooks for comprehensive tool execution tracking:
  - `onToolCallStart`: Triggered when a tool call begins
  - `onToolCallEnd`: Triggered when a tool call completes successfully
  - `onToolCallError`: Triggered when a tool call fails
- **Security Documentation**: New comprehensive [Security & Compliance](https://nodellm.dev/advanced/security.html) guide covering:
  - Smart Context Isolation
  - Content Policy Hooks
  - Tool Execution Policies
  - Observability as Security
  - Loop Protection & Resource Limits (new section)
- **🛡️ Request Timeout Security**: Comprehensive timeout protection across all API operations
  - Global `requestTimeout` configuration (default: 30 seconds)
  - Per-chat and per-request timeout overrides
  - Applies to: chat, streaming, image generation, transcription, embeddings, and moderation
  - Prevents DoS attacks, hanging requests, and resource exhaustion
- **🛡️ Global MaxTokens Configuration**: Cost control and output limiting for text generation
  - Global `maxTokens` configuration (default: 4096 tokens)
  - Per-chat and per-request token limit overrides
  - Prevents excessive output generation and cost overruns
  - Resolution order: per-request → chat-level → global config → default
- **🛡️ Complete Security Framework**: Four-pillar defense-in-depth protection
  - `requestTimeout`: DoS protection (new)
  - `maxRetries`: Retry storm prevention
  - `maxToolCalls`: Infinite loop prevention
  - `maxTokens`: Cost control (new)
- **Custom Provider Timeout Support**: Updated custom provider documentation with `fetchWithTimeout` utility guidance
- **Real-World Example**: Added `examples/security-tool-policies.mjs` demonstrating human-in-the-loop security patterns

### Changed

- **Deprecated Hook Aliases**: `onToolCall` and `onToolResult` now internally map to `onToolCallStart` and `onToolCallEnd` for backward compatibility

### Documentation

- Updated configuration guide with security limits section
- Enhanced security documentation with Loop Protection & Resource Limits section
- Updated README with four-pillar security framework
- Added timeout handling to custom provider guide
- Updated tool calling documentation with execution policy examples
- Added tool execution policies to security documentation
- Enhanced README with observability and security features
- Added comprehensive security examples to documentation site

## [1.4.0] - 2026-01-06

### Added

- **Plugin System for Custom Providers**: Introduced `NodeLLM.registerProvider()` and exported `BaseProvider`, allowing developers to easily add proprietary or custom LLM services at runtime.
- **Improved Extensibility Documentation**: Dedicated "Custom Providers" guide with real-world patterns for handling provider-specific configurations and extra fields.
- **Community Health Patterns**: Added standardized GitHub issue templates (`bug_report.yml`, `feature_request.yml`), contributing guide, and pull request templates.

## [1.3.0] - 2026-01-05

### Added

- **Class-based Tool DSL**: Official documentation and examples for creating tools using a clean, class-based syntax extending `Tool`.
- **Enhanced Example Library**: Added missing runnable examples to the documentation, covering embeddings, usage tracking, and provider-specific features.
- **Improved Documentation Navigation**: Fixed internal linking and integrated all examples directly into the documentation site.

### Changed

- **Documentation Imports**: Updated all documentation and examples to recommend importing `z` directly from `@node-llm/core` instead of `zod`, promoting a more unified API surface.
- **Example Paths**: Converted all example file paths in the documentation into direct GitHub links for easier access.
- **Provider Consistency**: Ensured all providers (OpenAI, Gemini, Anthropic, DeepSeek) have a consistent set of documented examples.

## [1.2.0] - 2026-01-04

### Added

- **🚀 Streaming with Tool Calling**: Revolutionary feature enabling automatic tool execution during streaming across all providers (OpenAI, Anthropic, Gemini, DeepSeek). Tools are executed transparently and the stream continues with the model's final response.
- **🔍 Comprehensive Debug Logging**: Added detailed HTTP request/response logging for every feature and provider. Enable with `NODELLM_DEBUG=true` to see method, URL, status, and full payloads.
  - Coverage: Chat, Streaming, Images, Embeddings, Transcription, Moderation
  - Providers: OpenAI, Anthropic, Gemini, DeepSeek, Ollama
- **Enhanced Logger**: New `logRequest()` and `logResponse()` methods for structured logging
- **Tool Event Handlers in Streaming**: `onToolCall()` and `onToolResult()` now work seamlessly during streaming
- **Comprehensive Examples**: Added streaming + tools examples for all providers

### Changed

- Updated `ChatChunk` interface to support `tool_calls` field
- Enhanced `ChatStream` to handle multi-round tool execution loops
- All streaming providers now parse and yield tool calls

### Documentation

- Updated streaming documentation with tool calling examples
- Enhanced tools documentation to highlight streaming support
- Improved debugging documentation with comprehensive coverage details
- Updated README with streaming + tools examples and debug logging section

## [1.0.0] - 2026-01-03

### Added

- **Major Stable Release**: Consolidated architectural foundation for production-ready LLM integrations.
- **Advanced Streaming API**: Introduced a powerful global `Stream` utility supporting `.tee()`, `.toArray()`, and native `.abort()`.
- **Comprehensive Model Registry**: Synchronized with `models.dev` for verified models across OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, and Ollama.
- **First-class OpenRouter Support**: High-performance implementation with automated capability detection and discovery.
- **Enhanced Local LLM Support**: Deep integration with Ollama, including vision and tool-calling models.
- **Rich Documentation**: Complete documentation overhaul with dedicated provider guides, examples, and architectural deep-dives.

### Changed

- Refactored `Chat.stream()` to return the advanced `Stream` object.
- Standardized provider registration and error handling architecture.

## [0.8.0] - 2026-01-02

### Added

- **Ollama Provider**: Native support for local inference via Ollama.
- **Model Discovery**: Ability to list and inspect local models using `NodeLLM.listModels()`.
- **DeepSeek V3 and R1**: Full support for DeepSeek's latest chat and reasoning models.
- **Enhanced Model Registry**: Now includes Gemini 1.5 Flash 8B and popular local models with accurate pricing and capabilities.
- **Rich Documentation**: New guides and examples for local integration, vision, and tool-calling.

## [0.7.0] - 2026-01-02

### Added

- Unified configuration system via `NodeLLM.configure`.
- Better support for custom endpoints.

## [0.6.0] - 2026-01-01

### Added

- Initial support for DeepSeek R1 reasoning.
- Enhanced tool execution logic.
