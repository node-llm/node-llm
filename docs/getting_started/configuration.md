---
layout: default
title: Configuration
nav_order: 3
parent: Getting Started
permalink: /getting-started/configuration
description: Learn how to configure NodeLLM with API keys, custom base URLs, security limits, and per-request overrides.
---

# {{ page.title }}
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

`NodeLLM` provides three ways to configure providers: **Zero-Config** (via environment variables), **Explicit Factory** (via `createLLM`), and **Isolated Branching** (via `.withProvider`).

---

## 1. Zero-Config (The "Direct" Pattern)

The simplest way to use NodeLLM is by relying on environment variables. NodeLLM reads them on first use.

**Environment variables (`.env`):**

```env
NODELLM_PROVIDER=openai
OPENAI_API_KEY=sk-....
```

**Code:**

```typescript
import "dotenv/config";
import { NodeLLM } from "@node-llm/core";

// Zero setup required
const chat = NodeLLM.chat();
```

---

## 2. Explicit Factory (`createLLM`)

Recommended for production applications where you want to explicitly define provider behavior or manage multiple providers in one application.

### Switching Providers

Since `NodeLLM` is immutable, you switch providers by creating a new instance using `createLLM()` or `withProvider()`.

```typescript
// Create an Anthropic instance
const llm = createLLM({
  provider: "anthropic",
  anthropicApiKey: process.env.ANTHROPIC_API_KEY
});
```

### Provider Configuration

#### API Keys

Configure API keys in the configuration object.

```typescript
const llm = createLLM({
  openaiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  geminiApiKey: process.env.GEMINI_API_KEY,
  deepseekApiKey: process.env.DEEPSEEK_API_KEY,
  openrouterApiKey: process.env.OPENROUTER_API_KEY,
  xaiApiKey: process.env.XAI_API_KEY,
  mistralApiKey: process.env.MISTRAL_API_KEY,
  falApiKey: process.env.FAL_KEY,
  elevenlabsApiKey: process.env.ELEVENLABS_API_KEY,
  azureApiKey: process.env.AZURE_API_KEY,
  typesafeApiKey: process.env.TYPESAFE_API_KEY
});
```

Amazon Bedrock and Google Vertex AI sign in with cloud credentials instead: see [AWS Bedrock](#aws-bedrock) below and [Vertex AI](/providers/vertex.html).

#### Custom Base URLs

Override the default API endpoints, for a proxy or an OpenAI-compatible server:

```typescript
const llm = createLLM({
  provider: "openai",
  openaiApiKey: process.env.OPENAI_API_KEY,
  openaiApiBase: "https://llm-proxy.example.com/v1"
});
```

#### Azure AI Foundry

Azure has its own provider: give it the address the Azure portal shows for your deployment or resource, and the deployment's name as the model. See [Azure AI Foundry](/providers/azure.html).

```typescript
const llm = createLLM({
  provider: "azure",
  azureApiKey: process.env.AZURE_API_KEY,
  azureApiBase: "https://my-resource.services.ai.azure.com/openai/v1"
});
```

#### AWS Bedrock

Bedrock uses AWS-native credentials rather than a single API key. NodeLLM supports two authentication styles:

```typescript
// Option A: Long-term Bearer token (simplest)
const llm = createLLM({
  provider: "bedrock",
  bedrockApiKey: process.env.AWS_BEARER_TOKEN_BEDROCK,
  bedrockRegion: "us-east-1"
});
```

```typescript
// Option B: SigV4 credentials (Access Key / Secret / optional Session Token)
const llm = createLLM({
  provider: "bedrock",
  bedrockAccessKeyId: process.env.AWS_ACCESS_KEY_ID,
  bedrockSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  bedrockSessionToken: process.env.AWS_SESSION_TOKEN, // optional
  bedrockRegion: process.env.AWS_REGION,
  // Optional: attach an AWS Bedrock Guardrail
  bedrockGuardrailIdentifier: process.env.AWS_GUARDRAIL_ID,
  bedrockGuardrailVersion: process.env.AWS_GUARDRAIL_VERSION
});
```

Like the other providers, Bedrock also supports a custom endpoint override via `bedrockApiBase` (or the `BEDROCK_API_BASE` environment variable) — useful for routing requests through a proxy or private gateway instead of the standard AWS Bedrock endpoint for `bedrockRegion`.

#### Loop Protection & Security Limits

Prevent runaway costs, infinite loops, and hanging requests by setting execution and timeout limits:

```typescript
const llm = createLLM({
  maxToolCalls: 5, // Stop after 5 rounds of tool calls
  maxRetries: 2, // Retry network/server errors 2 times
  requestTimeout: 30000, // Timeout requests after 30 seconds (default)
  maxTokens: 4096 // Limit output to 4K tokens (default)
});

// maxCorrections is set per chat, not on createLLM
const chat = llm.chat("gpt-6.2-sol", {
  maxCorrections: 5 // Stop after 5 middleware-driven self-correction retries
});
```

**Security Benefits:**

- **`maxToolCalls`**: Prevents infinite tool execution loops
- **`maxCorrections`** (per chat): Caps middleware-driven `RETRY` loops (e.g. schema self-correction) so a misbehaving middleware can't retry — and bill — indefinitely
- **`maxRetries`**: Prevents retry storms that could exhaust resources. Retries use exponential backoff with jitter and honor a provider's `Retry-After` header
- **`requestTimeout`**: Prevents hanging requests and DoS attacks
- **`maxTokens`**: Prevents excessive output generation and cost overruns

---

## Supported Configuration Keys

| Key                         | Description                         | Default                           |
| --------------------------- | ----------------------------------- | --------------------------------- |
| `openaiApiKey`              | OpenAI API key                      | `process.env.OPENAI_API_KEY`      |
| `openaiApiBase`             | OpenAI API base URL                 | `process.env.OPENAI_API_BASE`     |
| `anthropicApiKey`           | Anthropic API key                   | `process.env.ANTHROPIC_API_KEY`   |
| `anthropicApiBase`          | Anthropic API base URL              | `process.env.ANTHROPIC_API_BASE`  |
| `geminiApiKey`              | Google Gemini API key               | `process.env.GEMINI_API_KEY`      |
| `geminiApiBase`             | Gemini API base URL                 | `process.env.GEMINI_API_BASE`     |
| `deepseekApiKey`            | DeepSeek API key                    | `process.env.DEEPSEEK_API_KEY`    |
| `deepseekApiBase`           | DeepSeek API base URL               | `process.env.DEEPSEEK_API_BASE`   |
| `openrouterApiKey`          | OpenRouter API key                  | `process.env.OPENROUTER_API_KEY`  |
| `openrouterApiBase`         | OpenRouter API base URL             | `process.env.OPENROUTER_API_BASE` |
| `xaiApiKey`                 | xAI API key                         | `process.env.XAI_API_KEY`         |
| `xaiApiBase`                | xAI API base URL                    | `process.env.XAI_API_BASE`        |
| `mistralApiKey`             | Mistral API key                     | `process.env.MISTRAL_API_KEY`     |
| `mistralApiBase`            | Mistral API base URL                | `process.env.MISTRAL_API_BASE`    |
| `falApiKey`                 | fal.ai API key                      | `process.env.FAL_KEY`             |
| `falApiBase`                | fal.ai queue URL                    | `process.env.FAL_API_BASE`        |
| `elevenlabsApiKey`          | ElevenLabs API key                  | `process.env.ELEVENLABS_API_KEY`  |
| `elevenlabsApiBase`         | ElevenLabs API base URL             | `process.env.ELEVENLABS_API_BASE` |
| `azureApiKey`               | Azure resource key                  | `process.env.AZURE_API_KEY`       |
| `azureApiBase`              | Azure deployment or resource address | `process.env.AZURE_API_BASE`     |
| `azureAuthToken`            | Microsoft Entra ID token, instead of a key | `process.env.AZURE_AUTH_TOKEN` |
| `azureDeployments`          | Deployment names mapped to the models they run | -                     |
| `typesafeApiKey`            | TypeSafe (Jev) key for judgments    | `process.env.TYPESAFE_API_KEY` (or `JEV_API_KEY`) |
| `typesafeApiBase`           | System One endpoint                 | `process.env.TYPESAFE_API_BASE` (`https://api.typesafe.ai`) |
| `ollamaApiBase`             | Ollama API base URL                 | `process.env.OLLAMA_API_BASE`     |
| `bedrockApiKey`             | Bedrock long-term Bearer token      | `process.env.AWS_BEARER_TOKEN_BEDROCK` |
| `bedrockAccessKeyId`        | Bedrock SigV4 access key ID         | `process.env.AWS_ACCESS_KEY_ID`   |
| `bedrockSecretAccessKey`    | Bedrock SigV4 secret access key     | `process.env.AWS_SECRET_ACCESS_KEY` |
| `bedrockSessionToken`       | Bedrock SigV4 session token         | `process.env.AWS_SESSION_TOKEN`   |
| `bedrockRegion`             | AWS region for Bedrock              | `process.env.AWS_REGION` (`us-east-1`) |
| `bedrockApiBase`            | Bedrock custom endpoint override    | `process.env.BEDROCK_API_BASE`    |
| `apiBaseSecurity`           | Rules for custom base URLs, e.g. `{ blockPrivateNetwork: true }` | -                                 |
| `bedrockGuardrailIdentifier`| Bedrock Guardrail ID                | `process.env.AWS_GUARDRAIL_ID`    |
| `bedrockGuardrailVersion`   | Bedrock Guardrail version           | `process.env.AWS_GUARDRAIL_VERSION` |
| `bedrockVideoS3Uri`         | S3 folder Bedrock writes videos to  | -                                 |
| `vertexCredentials`         | Service account key: a file path or its JSON text | `process.env.GOOGLE_APPLICATION_CREDENTIALS` |
| `vertexAccessToken`         | Google access token, instead of a key file | -                          |
| `vertexProject`             | Google Cloud project                | `process.env.GOOGLE_CLOUD_PROJECT` |
| `vertexLocation`            | Location for Vertex models          | `process.env.GOOGLE_CLOUD_LOCATION` (`global`) |
| `vertexRegion`              | Region for Vertex models that need one (see [Vertex AI](/providers/vertex.html)) | See the guide |
| `mediaRetry`                | Retries for image, video, music and speech requests (see [Video and Music](/core-features/video-and-music.html)) | See the guide |
| `mediaConcurrency`          | How many media requests run at once | See the guide                     |
| `fileSecurity`              | Rules for the files and URLs chats may load ([see Security](/advanced/security.html)) | Safe defaults |
| `envFallback`               | Read settings that aren't passed in code from the environment | `true`  |
| `provider`                  | Active provider name (Zero-Config)  | `process.env.NODELLM_PROVIDER`    |
| `debug`                     | Verbose request/response logging    | `process.env.NODELLM_DEBUG === "true"` |
| `defaultChatModel`          | Default model for `.chat()`         | Provider default                  |
| `defaultTranscriptionModel` | Default model for `.transcribe()`   | Provider default                  |
| `defaultModerationModel`    | Default model for `.moderate()`     | Provider default                  |
| `defaultEmbeddingModel`     | Default model for `.embed()`        | Provider default                  |
| `defaultJudgmentModel`      | Default model for `.judge()`        | `jev-latest`                      |
| `middlewares`               | [Middlewares](/core-features/middlewares) for every request | -         |
| `maxToolCalls`              | Max rounds of tool calls per ask (`ToolCallLimitError` beyond) | `5`    |
| `maxRetries`                | Max retries for provider errors (exponential backoff + jitter, honors `Retry-After`) | `2` |
| `requestTimeout`            | Request timeout in milliseconds     | `30000` (30s)                     |
| `maxTokens`                 | Max output tokens per request       | `4096`                            |
| `toolExecution`             | Tool execution mode (`auto`/`confirm`/`dry-run`) | `auto`               |
| `toolConcurrency`           | Run independent tool calls in the same turn concurrently; a number caps how many run at once ([see Tools guide](/core-features/tools.html#concurrent-tool-execution)) | `false` |
| `contextBudget`             | Shares of the context window tool results may take: `{ perResult, perRequest }` ([see Tools guide](/core-features/tools.html#context-budgets-v1220)) | off |
| `retry`                     | Older form of `maxRetries`: total attempts, and the first delay | `{ attempts: 3, delayMs: 1500 }` |

---

## Inspecting Configuration

You can read the settings of an instance at any time. Don't log its API keys.

```typescript
console.log(NodeLLM.config.requestTimeout); // 30000
```

---

## Error Handling

Attempting to use an unconfigured provider will raise a clear error:

```typescript
// If API key is not set
const llm = createLLM({ provider: "openai" });
// Error: openaiApiKey is not set in config or OPENAI_API_KEY environment variable
```

### Snapshotting & Instance Initialization

When you create an LLM instance (including the default `NodeLLM` export), it **snapshots** all relevant environment variables.

In the global `NodeLLM` instance, this initialization is **lazy**. It only snapshots `process.env` the first time you access a property or method (like `.chat()`). This makes it safe to use with `dotenv/config` or similar libraries in ESM, even if they are imported after the core library.

```typescript
// ✅ Safe in NodeLLM v1.6.0+: Initialized on first call
import { NodeLLM } from "@node-llm/core";
import "dotenv/config";

const chat = NodeLLM.chat(); // Snapshots environment NOW
```

---

## Best Practices

### Use Dotenv for Local Development

```typescript
import "dotenv/config";
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "openai" });
```

### Configure Once at Startup

```typescript
// app.ts
const llm = createLLM({
  openaiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY
});
```

### Keys for Many Customers (`envFallback`)

By default, a key or setting not passed in code is read from the environment, such as `OPENAI_API_KEY`. An app that calls providers with each customer's own key should turn that off, so a customer without a key gets an error instead of quietly using the server's key:

```ts
const llm = createLLM({
  provider: "openai",
  openaiApiKey: customer.openaiKey,
  envFallback: false
});
```

With `envFallback: false`, keys, base URLs and the provider come only from what is passed in. Nothing changes unless you set it.

### Scoped Configuration (Isolation)

`NodeLLM` is a **frozen, immutable instance**. It cannot be mutated at runtime. This design ensures that configurations do not leak between parallel requests, making it safe for multi-tenant applications.

Use `createLLM()` or `.withProvider()` to create an **isolated context**.

#### Isolated Provider State

Run multiple providers in parallel safely without any side effects:

```ts
const [gpt, claude] = await Promise.all([
  NodeLLM.withProvider("openai").chat("gpt-6.2-sol").ask(prompt),
  NodeLLM.withProvider("anthropic").chat("claude-sonnet-5-6").ask(prompt)
]);
```

#### Scoped Credentials

You can also pass a second argument to `withProvider` to override configuration keys (like API keys) for that specific instance only. This is useful for multi-tenant applications.

```ts
const userA = NodeLLM.withProvider("openai", {
  openaiApiKey: "USER_A_KEY"
});

const userB = NodeLLM.withProvider("openai", {
  openaiApiKey: "USER_B_KEY"
});

// These calls use different API keys simultaneously
const [resA, resB] = await Promise.all([
  userA.chat().ask("Hello from A"),
  userB.chat().ask("Hello from B")
]);
```

This ensures each parallel call uses the correct provider and credentials without interfering with others.
