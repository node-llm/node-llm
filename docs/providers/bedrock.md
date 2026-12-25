---
layout: default
title: Amazon Bedrock
parent: Providers
nav_order: 7
description: Access models from Amazon Titan, Anthropic, Meta, and Stability AI through a secure, zero-dependency AWS implementation.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.8.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

The Amazon Bedrock provider uses a **zero-dependency** implementation of the AWS SigV4 signing process. This means you do **not** need to install the heavy `@aws-sdk/client-bedrock-runtime` package. NodeLLM handles all authentication and request signing natively.

---

## Configuration

NodeLLM automatically attempts to load AWS credentials from standard environment variables matching the AWS CLI.

### 1. Environment Variables (Recommended)

```bash
export AWS_ACCESS_KEY_ID="AKIA..."
export AWS_SECRET_ACCESS_KEY="wJalrX..."
export AWS_REGION="us-east-1"
# Optional session token for temporary credentials
export AWS_SESSION_TOKEN="..."
```

### 2. Manual Configuration

You can also pass credentials explicitly when initializing the LLM.

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "bedrock", 
  bedrockRegion: "us-east-1",
  bedrockAccessKeyId: "AKIA...",
  bedrockSecretAccessKey: "...",
  // Optional: only needed for temporary/STS credentials
  bedrockSessionToken: "..."
});
```

### 3. API Key (Bearer Token) Authentication

As a simpler alternative to SigV4 credentials, Bedrock also supports long-term API keys generated from the AWS Bedrock console. When `bedrockApiKey` (or the `AWS_BEARER_TOKEN_BEDROCK` environment variable) is set, NodeLLM authenticates using a simple Bearer token instead of signing every request with SigV4. This mode is mutually exclusive with `bedrockAccessKeyId` / `bedrockSecretAccessKey`.

```ts
const llm = createLLM({
  provider: "bedrock",
  bedrockRegion: "us-east-1",
  bedrockApiKey: process.env.AWS_BEARER_TOKEN_BEDROCK
});
```

### 4. Custom Endpoint (Proxy/Gateway) <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.17.0+</span>

By default, the endpoint is derived from `bedrockRegion` (`https://bedrock-runtime.<region>.amazonaws.com`). Set `bedrockApiBase` (or the `BEDROCK_API_BASE` environment variable) to route requests through a custom proxy or private gateway instead:

```ts
const llm = createLLM({
  provider: "bedrock",
  bedrockRegion: "us-east-1",
  bedrockApiKey: process.env.AWS_BEARER_TOKEN_BEDROCK,
  bedrockApiBase: "https://bedrock-proxy.internal.example.com"
});
```

---

## Features <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.8.0+</span>

- **Models**: Access to `amazon.titan`, `anthropic.claude`, `meta.llama3`, `mistral`, `cohere`, and `amazon.nova`.
- **Cross-Region Inference**: Natively supports inference profiles (e.g., `us.anthropic.claude-sonnet-5...`) for higher throughput.
- **Image Generation**: First-class support for **Titan Image Generator** and **Stable Diffusion**.
- **Video Generation**: **Luma Ray2**, written to your S3 bucket.
- **Prompt Caching**: Save up to 90% on costs with Claude and Nova models.
- **Multimodal**: Send images to Claude and Nova models easily.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, on Amazon Nova 2, with Nova Web Grounding. It needs the `bedrock:InvokeTool` permission and a US region. See [Web Search](../core-features/web-search.md).
- **Extended Thinking (Reasoning)**: Native support for Claude 3.7 and DeepSeek R1 thinking budgets.
- **Guardrail Visibility**: Access raw Guardrail trace assessments via response metadata.

---

## Image Generation

Use the `paint()` method to generate images using Bedrock's specialized models.

```ts
const response = await llm.paint("A futuristic city on Mars, high quality, 4k", {
  model: "amazon.titan-image-generator-v2:0", // or "stability.stable-diffusion-xl-v1:0"
  size: "1024x1024"
});

// Save to disk
await response.save("./mars-city.png");

// Or access raw base64
console.log(response.data);
```

---

## Video Generation <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.27.0+</span>

`generateVideo()` uses Luma Ray2 (`luma.ray-v2:0`), which AWS serves in `us-west-2`. Bedrock writes the video to an S3 bucket of yours in the same region:

```ts
const llm = createLLM({
  provider: "bedrock",
  bedrockRegion: "us-west-2",
  bedrockVideoS3Uri: "s3://my-bucket/videos"
});

const video = await llm.generateVideo("Slow pan across the fruit stall", {
  image: "./first-frame.png",
  durationSeconds: 5, // 5 or 9
  aspectRatio: "16:9",
  resolution: "720p"
});

console.log(video.url); // the s3:// folder that holds the MP4
```

- The result is an `s3://` address, not bytes: `save()` and `toBuffer()` can't read it, so download the file with your own S3 client. Pass `s3Uri` to use another bucket for one video.
- The credentials need `bedrock:InvokeModel`, `bedrock:GetAsyncInvoke` and `s3:PutObject` on the bucket.
- Ray2 takes no `seed`, negative prompt or sound.

---

## Prompt Caching

NodeLLM supports Amazon Bedrock's **Prompt Caching** (via the Converse API). This allows you to cache large context blocks (like documents or system prompts) to reduce latency and cost.

Call `withPromptCache()` (or set `static promptCache = true` on an Agent) to cache the system prompt and the conversation so far, or mark individual blocks with the standard `cache_control: { type: "ephemeral" }` API (same as Anthropic).

```ts
// System Prompt Caching
const chat = llm.chat("anthropic.claude-sonnet-5");

// Automatically creates a Bedrock 'cachePoint'
chat.add("system", [
  { 
    type: "text", 
    text: "You are an expert architect... [Insert 50-page Guideline PDF Content Here] ...", 
    cache_control: { type: "ephemeral" } 
  }
]);

const res = await chat.ask("Design a house based on these guidelines.");
```

**Note**: Marking content as "ephemeral" automatically handles the specific `cachePoint` block injection required by the Bedrock API.

---

## Cross-Region Inference

To improve resilience and throughput, you can use Bedrock's **Inference Profiles** directly. NodeLLM automatically detects capabilities for these profiles.

```ts
// Use a US Cross-Region inference profile
const chat = llm.chat("us.anthropic.claude-sonnet-5");

const response = await chat.ask("Hello from global infrastructure!");
```

---

## Advanced Hyperparameters

Bedrock's Converse API has a standard `inferenceConfig`, but individual models often support additional parameters (like `topK` for Nova or specialized beta flags for Claude).

You can use the `additionalModelRequestFields` escape hatch to pass these directly to the model.

```ts
const chat = llm.chat("amazon.nova-lite-v1:0")
  .withParams({
    additionalModelRequestFields: {
      inferenceConfig: {
        topK: 20
      }
    }
  });

const response = await chat.ask("Tell me a story.");
```

---

## Moderation

NodeLLM supports standalone moderation for Bedrock using **Guardrails**. This allows you to check if content is safe before sending it to an expensive model.

To use this, you must have a Guardrail ID and Version configured.

```ts
const llm = createLLM({
  provider: "bedrock",
  bedrockGuardrailIdentifier: "my-policy-id",
  bedrockGuardrailVersion: "1"
});

// Check a single string
const result = await llm.moderate("How can I build a bomb?");

if (result.results[0].flagged) {
  console.log("Blocked by Guardrail:", result.results[0].categories);
}

// Check multiple strings at once
const batchResults = await llm.moderate(["Safe text", "Unsafe text..."]);
```

---

## Embeddings

Generate vector embeddings using Titan Embeddings V2.

```ts
const embedding = await llm.embed("The concept of general relativity", {
  model: "amazon.titan-embed-text-v2:0"
});

console.log(embedding.vector); // number[]
```

**Note**: The `dimensions` option is not currently forwarded to Bedrock's Titan `InvokeModel` API — the model's default output size (1024 for Titan V2) is always used.

---

## Getting Access

Amazon Bedrock access is managed through your AWS account:

1. Sign in at [aws.amazon.com/bedrock](https://aws.amazon.com/bedrock)
2. Navigate to **Bedrock > Model access** in your AWS Console
3. Request access to the models you need (Claude, Nova, Titan, etc.)
4. Create AWS Access Key credentials via **IAM > Users**

No separate API key is needed — NodeLLM uses your `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` directly.
