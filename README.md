<p align="left">
  <a href="https://nodellm.dev/">
    <img src="https://nodellm.dev/assets/images/logo.png" alt="NodeLLM logo" width="300" />
  </a>
</p>

# NodeLLM

**The Provider-Agnostic LLM Runtime for Node.js.**

**NodeLLM is a backend orchestration layer designed for building reliable, testable, and provider-agnostic AI systems.**

Integrating multiple LLM providers often means juggling different SDKs, API styles, and update cycles. NodeLLM gives you a single, unified API for 1,000+ models across multiple providers (OpenAI, Gemini, Anthropic, DeepSeek, OpenRouter, xAI, Ollama, etc.) that stays consistent even when providers change.

[![npm version](https://img.shields.io/npm/v/@node-llm/core.svg)](https://www.npmjs.com/org/node-llm)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)
[![GitHub stars](https://img.shields.io/github/stars/node-llm/node-llm?style=flat&logo=github)](https://github.com/node-llm/node-llm/stargazers)

```bash
npm install @node-llm/core
```

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "anthropic" }); // or "openai", "gemini", "ollama", ...
const chat = llm.chat("claude-sonnet-5-6");

const reply = await chat.ask("Explain event-driven architecture in two sentences.");
console.log(reply.content);

for await (const chunk of chat.stream("Now explain it to a five-year-old.")) {
  process.stdout.write(chunk.content);
}
```

Same code on **OpenAI, Anthropic, Gemini, DeepSeek, Bedrock, OpenRouter, xAI, Ollama, Mistral, Azure AI Foundry, fal.ai, Google Vertex AI, ElevenLabs and TypeSafe**: switch providers with config, not a rewrite. [Full provider list ↓](#-supported-providers)

**Start a new project:** `npx create-nodellm-app my-agent` · **Docs:** [nodellm.dev](https://nodellm.dev/docs/intro)

---

## 🛑 What NodeLLM is NOT

To understand NodeLLM, you must understand what it is **NOT**.

NodeLLM is **NOT**:

- ❌ **A thin wrapper** around vendor SDKs (like `openai` or `@anthropic-ai/sdk`)
- ❌ **A UI streaming library** (like Vercel AI SDK)
- ❌ **A prompt-only framework**

NodeLLM **IS**:

- ✅ **A Backend Runtime**: Designed for workers, cron jobs, agents, and API servers.
- ✅ **Provider Agnostic**: Switches providers via config, not code rewrites.
- ✅ **Contract Driven**: Tools and streaming work the same way on every provider.
- ✅ **Infrastructure First**: Built for telemetry, retries, model fallbacks and timeouts.

---

## 🏗️ Why NodeLLM?

### The "Infrastructure-First" Approach

Most AI SDKs optimize for "getting a response to the user fast" (Frontend/Edge). NodeLLM optimizes for **system reliability** (Backend).

While most AI SDKs (like Vercel AI SDK) are heavily optimized for **Frontend Streaming** (Next.js, React Server Components), NodeLLM is built for the **Backend**.

- **Reasoning Models**: One way to set the effort and read the thinking of models from OpenAI, Anthropic, Google and DeepSeek, with reasoning tokens counted.
- **Middlewares**: Intercept and modify requests/responses for auditing, cost tracking, and PII redaction.
- **ORM & Persistence**: Save entire conversation threads, tool calls, and latency metrics to your database automatically.
- **Deterministic Testing**: Record and replay LLM interactions with VCR-style testing.
- **Timeouts and Limits**: Every request has a timeout, and tool loops have limits on rounds and cost.

### Strategic Goals

- **Decoupling**: Isolate your business logic from the rapid churn of AI model versions.
- **Production Safety**: Timeouts, model fallbacks, redaction and audit logging.
- **Predictability**: A unified Mental Model for streaming, structured outputs, and vision.

---

## ⚡ The Architectural Path

```ts
import { NodeLLM } from "@node-llm/core";

// 1. Zero-Config (NodeLLM automatically reads NODELLM_PROVIDER and API keys)
const chat = NodeLLM.chat("gpt-6.2-sol");

// 2. Chat (High-level request/response)
const response = await chat.ask("Explain event-driven architecture");
console.log(response.content);

// 3. Streaming (Standard AsyncIterator)
for await (const chunk of chat.stream("Explain event-driven architecture")) {
  process.stdout.write(chunk.content);
}
```

### 🎯 Real-World Example: Brand Perception Checker

Built with NodeLLM - Multi-provider AI analysis, tool calling, and structured outputs working together.

**[View Example →](https://github.com/node-llm/node-llm/tree/main/examples/applications/brand-perception-checker)**

### 🤖 Flagship: HR Chatbot RAG

A production-grade Next.js application demonstrating **@node-llm/orm**, real-time streaming, and RAG architectures.

**[View Example →](https://github.com/node-llm/node-llm/tree/main/examples/applications/hr-chatbot-rag)**

---

## 🔧 Strategic Configuration

The default `NodeLLM` instance reads your environment on first use, so `dotenv` works whichever order you import it in. Use `createLLM()` to set things in code.

```ts
// Recommended for multi-provider pipelines
const llm = createLLM({
  openaiApiKey: process.env.OPENAI_API_KEY,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY,
  ollamaApiBase: process.env.OLLAMA_API_BASE
});
```

```ts
// Any OpenAI-compatible endpoint, such as a proxy or LocalAI
const llm = createLLM({
  provider: "openai",
  openaiApiKey: process.env.PROXY_API_KEY,
  openaiApiBase: "https://llm-proxy.example.com/v1"
});
```

**[Full Configuration Guide →](docs/getting_started/configuration.md)**

---

## 🔮 Capabilities

### 💬 Unified Chat

Stop rewriting code for every provider. `NodeLLM` normalizes inputs and outputs into a single, predictable mental model.

```ts
import { NodeLLM } from "@node-llm/core";

// Uses NODELLM_PROVIDER from environment and that provider's default model
const chat = NodeLLM.chat();
await chat.ask("Hello world");
```

### 👁️ Smart Vision & Files

Pass images, PDFs or audio files directly to **both `ask()` and `stream()`**, on [models that take them](https://nodellm.dev/core-features/multimodal). We handle the heavy lifting: fetching remote URLs, base64 encoding, and MIME type mapping.

```ts
await chat.ask("Analyze this interface", {
  files: ["./screenshot.png", "https://example.com/spec.pdf"]
});
```

### 🛠️ Auto-Executing Tools

Define tools once. `NodeLLM` manages the recursive execution loop for you, keeping your controller logic clean. **Works seamlessly with both regular chat and streaming!**

```ts
import { Tool, z } from "@node-llm/core";

// Class-based DSL
class WeatherTool extends Tool<{ location: string }> {
  name = "get_weather";
  description = "Get current weather";
  schema = z.object({ location: z.string() });

  async execute({ location }: { location: string }) {
    return `Sunny in ${location}`;
  }
}

// Now the model can use it automatically
await chat.withTool(WeatherTool).ask("What's the weather in Tokyo?");

// Lifecycle Hooks for Error & Flow Control
chat.onToolCallError((call, err) => "STOP");
```

**[Full Tool Calling Guide →](https://nodellm.dev/core-features/tools)**

### 🔌 Model Context Protocol (MCP)

Connect NodeLLM to hundreds of external data sources and tools using the industry-standard MCP. Share tools, resources, and prompt templates across different servers dynamically.

```ts
import { MCP } from "@node-llm/mcp";

// Connect to any MCP server (GitHub, Postgres, Slack, etc.)
const mcp = await MCP.connect({
  command: "npx",
  args: ["-y", "@modelcontextprotocol/server-github"]
});

// Discover and register tools automatically
const tools = await mcp.discoverTools();
const chat = llm.chat().withTools(tools);

await chat.ask("Create a release for v1.0 on GitHub");
```

**[Full MCP Guide →](docs/mcp.md)**

### 🔍 Comprehensive Debug Logging

Enable detailed logging for all API requests and responses across every feature and provider:

```ts
// Set environment variable
process.env.NODELLM_DEBUG = "true";

// Now see detailed logs for every API call:
// [NodeLLM] [OpenAI] Request: POST https://api.openai.com/v1/chat/completions
// { "model": "gpt-6.2-sol", "messages": [...] }
// [NodeLLM] [OpenAI] Response: 200 OK
// { "id": "chatcmpl-123", ... }
```

Keys and tokens are masked in these logs. Prompts and answers are not.

### ✨ Structured Output

Get type-safe, validated JSON back using **Zod** schemas.

```ts
import { z } from "@node-llm/core";
const Product = z.object({ name: z.string(), price: z.number() });

const res = await NodeLLM.chat().withSchema(Product).ask("Generate a gadget");
console.log(res.data.name); // typed from the schema
```

### 🧵 Long Conversations

Summarize older messages before a chat outgrows its model, and steer it while it works.

```ts
const chat = NodeLLM.chat().withCompaction({ atTokens: 100_000 });

const working = chat.ask("Research our three competitors");
chat.queue("Leave out Acme"); // joins after the next round of tools
await working;
```

[Long conversations guide](https://nodellm.dev/core-features/long-conversations)

### 🔎 Web Search with Citations

```ts
const answer = await NodeLLM.chat().withWebSearch().ask("What is new in Node.js?");
console.log(answer.webSources); // [{ url, title }, ...]
```

### 🎨 Image Generation

```ts
await NodeLLM.paint("A cyberpunk city in rain");
```

### 🎤 Audio Transcription

```ts
await NodeLLM.transcribe("meeting-recording.wav");
```

### 🔊 Text to Speech

```ts
const speech = await NodeLLM.withProvider("elevenlabs").speak("Good morning", {
  timestamps: "word"
});
await speech.save("morning.mp3");
```

### 💾 Persistence Layer

Automatically track chat history, tool executions, and API metrics with **@node-llm/orm**.

```ts
import { createChat } from "@node-llm/orm/prisma";

// Chat state is automatically saved to your database (Postgres/MySQL/SQLite)
const chat = await createChat(prisma, llm, { model: "gpt-6.2-sol" });

await chat.ask("Hello");
// -> Saves User Message
// -> Saves Assistant Response
// -> Tracks Token Usage & Cost
// -> Logs Tool Calls & Results
```

### ⚡ Scoped Parallelism

Run multiple providers in parallel safely without global configuration side effects using isolated contexts.

```ts
const [gpt, claude] = await Promise.all([
  // Each call gets its own isolated context
  NodeLLM.withProvider("openai").chat("gpt-6.2-sol").ask(prompt),
  NodeLLM.withProvider("anthropic").chat("claude-sonnet-5-6").ask(prompt)
]);
```

### 🧠 Deep Reasoning

Set how hard a model thinks, and read its thinking when the provider returns it (Claude, Gemini and DeepSeek do; OpenAI returns only a token count).

```ts
const res = await NodeLLM.withProvider("anthropic")
  .chat("claude-sonnet-5-6")
  .withThinking({ effort: "high", display: "summarized" })
  .ask("Solve this logical puzzle");
console.log(res.thinking?.text);
```

### 🔒 Agentic Zero Trust

- **Redaction**: API keys are masked in logs and errors, and `PIIMaskMiddleware` masks personal data.
- **Safe files and URLs**: secret files, cloud metadata addresses and oversized downloads are refused.
- **Approval**: sensitive tools can wait for a person to say yes.
- **Guardrails**: Amazon Bedrock Guardrails can be attached to every request.
- **Auditing**: prompts, answers and tool calls are saved with `@node-llm/orm`.

[Security guide](https://nodellm.dev/advanced/security)

---

## 🚀 Why use this over official SDKs?

| Feature               | NodeLLM                       | Official SDKs            | Architectural Impact      |
| :-------------------- | :---------------------------- | :----------------------- | :------------------------ |
| **Provider Logic**    | Transparently Handled         | Exposed to your code     | **Low Coupling**          |
| **Streaming**         | Standard `AsyncIterator`      | Vendor-specific Events   | **Predictable Data Flow** |
| **Streaming + Tools** | Automated Execution           | Manual implementation    | **Seamless UX**           |
| **Tool Loops**        | Automated Recursion           | Manual implementation    | **Reduced Boilerplate**   |
| **Files/Vision**      | Intelligent Path/URL handling | Base64/Buffer management | **Cleaner Service Layer** |
| **Configuration**     | One place for every provider  | One client per vendor    | **Easier Lifecycle Mgmt** |

---

## 🌱 Built with NodeLLM

<a href="https://qadet.nodellm.dev"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/images/showcase/qadet-dark.svg"><img src="docs/assets/images/showcase/qadet-light.svg" alt="Qadet" height="32"></picture></a>
&nbsp;&nbsp;
<a href="https://shopcast.in"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/images/showcase/shopcast-dark.png"><img src="docs/assets/images/showcase/shopcast-light.png" alt="Shopcast" height="32"></picture></a>
&nbsp;&nbsp;
<a href="https://github.com/nanofuzz/nanofuzz"><img src="docs/assets/images/showcase/nanofuzz-logo.png" alt="NaNofuzz" height="32"></a>

- **[Qadet](https://qadet.nodellm.dev)**: an AI QA tester that turns user stories into tests, runs them in a real Chrome, and replays them as regression tests without calling a model. Built by the NodeLLM team on `@node-llm/core` and `@node-llm/orm`.
- **[Shopcast](https://shopcast.in)**: daily WhatsApp Status videos for jewellery shops in Kerala, showing the day's gold rate voiced in Malayalam. Built by the NodeLLM team; every AI call in its video renderer goes through `@node-llm/core` on Anthropic, with structured output and image input: clip names, clip analysis, look tags, English–Malayalam translation and video ideas.
- **[NaNofuzz](https://github.com/nanofuzz/nanofuzz)**: open-source test suite generator for TypeScript, Python, Rust, Go and Java that runs in VS Code and on the command line, with fuzz, example and property-based testing; uses `@node-llm/core` for its AI test generation across providers.
- **[pwndoc](https://github.com/pwndoc/pwndoc)**: open-source pentest reporting platform; uses `@node-llm/core` in its backend.

Using NodeLLM in your project? Open a pull request to add it here.

---

## 📋 Supported Providers

| Provider                                                                                                                                                                                                             | Supported Features                                                                                                                                                            |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openai.svg" height="18"> **OpenAI**                                                                                                    | Chat, **Streaming + Tools**, Vision, Audio, Images, Transcription, Speech, Embeddings, Moderation, Web Search, **Reasoning**                                                  |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/gemini-color.svg" height="18"> **Gemini**                                                                                              | Chat, **Streaming + Tools**, Vision, PDF, Audio, Video, Image/Video/Music/Speech Gen, Transcription, Embeddings, Web Search, **Reasoning**                                    |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/anthropic-text.svg" height="12"> **Anthropic**                                                                                         | Chat, **Streaming + Tools**, Vision, PDF, Structured Output, Prompt Caching, Web Search, **Reasoning**                                                                        |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/deepseek-color.svg" height="18"> **DeepSeek**                                                                                          | Chat, **Streaming + Tools**, Vision, Web Search, **Reasoning**                                                                                                                |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/aws.svg" height="18"> **AWS Bedrock**                                                                                                  | **Nova, Titan, Claude, Llama, Mistral**, Streaming, Tools, Vision, Image/Video Gen, Embeddings, Web Search, Guardrails                                                        |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openrouter.svg" height="18"> **OpenRouter**                                                                                            | **Aggregator**, Chat, Streaming, Tools, Vision, Video/Speech Gen, Embeddings, Web Search, **Reasoning**                                                                       |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai.svg" height="18"> <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai-text.svg" height="12"> **xAI** | Chat, Streaming, Tools, Vision, Images, Video/Speech Gen, Web Search, **Reasoning**                                                                                           |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/ollama.svg" height="18"> **Ollama**                                                                                                    | **Local Inference**, Chat, Streaming, Tools, Vision, Embeddings, Speech                                                                                                       |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/mistral-color.svg" height="18"> **Mistral**                                                                                            | Chat, Streaming, Tools, Vision, Embeddings, Transcription, Speech, Moderation, Web Search, **Reasoning**                                                                      |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/azureai-color.svg" height="18"> **Azure AI Foundry**                                                                                   | **Every model a resource deploys** (OpenAI, Llama, DeepSeek, Mistral, Grok, Phi), Chat, Streaming, Tools, Vision, Images, Embeddings, Web Search, **Reasoning**               |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/fal-color.svg" height="18"> **fal.ai**                                                                                                 | **Image Generation** (FLUX and any fal image model), **Transcription** (ElevenLabs Scribe, Whisper), **Speech** (ElevenLabs)                                                  |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/vertexai-color.svg" height="18"> **Google Vertex AI**                                                                                  | **Chat** (Gemini, Claude, Mistral, Llama), **Images** (Nano Banana, Imagen), **Video** (Veo, Gemini Omni), **Music** (Lyria), **Speech** (Gemini TTS), billed to Google Cloud |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/elevenlabs.svg" height="18"> **ElevenLabs**                                                                                            | **Text to Speech**, with word and character timestamps                                                                                                                        |
| <img src="docs/assets/images/providers/typesafe.svg" height="18"> **TypeSafe**                                                                                                                                       | **Judgments**: typed probability, choice and score answers (Jev)                                                                                                              |

---

## 📚 Documentation & Installation

```bash
npm install @node-llm/core
```

**[View Full Documentation ↗](https://nodellm.dev/)**

### 🍿 Try the Live Demo

Want to see it in action? Run this in your terminal:

```bash
git clone https://github.com/node-llm/node-llm.git
cd node-llm
npm install
npm run demo
```

---

## 🤝 Contributing

We welcome contributions! Please see our **[Contributing Guide](CONTRIBUTING.md)** for more details on how to get started.

---

## 🫶 Credits

Heavily inspired by the elegant design of [RubyLLM](https://rubyllm.com/).

---

## 📄 License

MIT © [NodeLLM contributors]
