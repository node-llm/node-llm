---
layout: default
title: Introduction
nav_order: 1
permalink: /docs/intro
---

<p align="left">
  <img src="/assets/images/logo.png" alt="NodeLLM" width="260" />
</p>

# One API for every LLM provider

[![npm version](https://badge.fury.io/js/@node-llm%2Fcore.svg)](https://www.npmjs.com/package/@node-llm/core)
[![GitHub Repository](https://img.shields.io/badge/GitHub-node--llm-blue?logo=github)](https://github.com/node-llm/node-llm)
[![CI](https://github.com/node-llm/node-llm/actions/workflows/cicd.yml/badge.svg)](https://github.com/node-llm/node-llm/actions/workflows/cicd.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

**NodeLLM is the backend runtime for building reliable, testable, provider-agnostic AI systems in Node.js.** Fourteen providers, one predictable API — with normalized streaming, automatic tool loops, deterministic testing, and first-class observability built in.

```bash
npm install @node-llm/core
```

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "anthropic" });
const chat = llm.chat("claude-sonnet-5-6");

// Same code works for OpenAI, Gemini, Bedrock, Ollama, and more —
// switch providers with config, not a rewrite.
const response = await chat.ask("Explain event-driven architecture");
console.log(response.content);

// Streaming is a standard AsyncIterator on every provider
for await (const chunk of chat.stream("Now explain it to a five-year-old")) {
  process.stdout.write(chunk.content);
}
```

<p class="fs-4 text-grey-dk-000 mb-3">Unified support for</p>
<div class="provider-icons">
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openai.svg" alt="OpenAI">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openai-text.svg" alt="">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/anthropic-text.svg" alt="Anthropic">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/gemini-color.svg" alt="Gemini">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/gemini-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/deepseek-color.svg" alt="DeepSeek">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/deepseek-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openrouter.svg" alt="OpenRouter">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openrouter-text.svg" alt="">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/ollama.svg" alt="Ollama">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/ollama-text.svg" alt="">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/bedrock-color.svg" alt="Bedrock">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/bedrock-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai.svg" alt="xAI">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/mistral-color.svg" alt="Mistral">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/mistral-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/azureai-color.svg" alt="Azure AI Foundry">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/azureai-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/vertexai-color.svg" alt="Google Vertex AI">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/vertexai-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/fal-color.svg" alt="fal.ai">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/fal-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/elevenlabs.svg" alt="ElevenLabs">
    <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/elevenlabs-text.svg" alt="" class="logo-small">
  </div>
  <div class="provider-logo">
    <img src="/assets/images/providers/typesafe.svg" alt="TypeSafe">
    <span class="logo-wordmark">TypeSafe</span>
  </div>
</div>

[Quick Start](/getting-started/quick-start){: .btn .btn-primary .mr-2 }
[View on GitHub](https://github.com/node-llm/node-llm){: .btn }

---

## Why NodeLLM?

Most AI SDKs optimize for getting a response to the user fast (frontend/edge). NodeLLM optimizes for **system reliability** — it's built for API servers, workers, cron jobs, and agents, where the hard problems are infrastructure problems:

- **Decoupling** — isolate business logic from the rapid churn of model versions. Switch providers via config, not code rewrites.
- **Production safety** — timeouts, retries, model fallbacks, spending limits, redaction, and audit logging.
- **Determinism** — record/replay your AI interactions with VCR cassettes; unit-test agents with a fluent mocker.
- **One mental model** — streaming, tool loops, structured output, and vision work the same way on every provider.

| Feature            | NodeLLM                       | Official SDKs               | Impact                    |
| :----------------- | :---------------------------- | :-------------------------- | :------------------------ |
| **Provider Logic** | Transparently handled         | Exposed to your code        | **Low coupling**          |
| **Streaming**      | Standard `AsyncIterator`      | Vendor-specific events      | **Predictable data flow** |
| **Tool Loops**     | Automated recursion           | Manual implementation       | **Less boilerplate**      |
| **Files/Vision**   | Intelligent path/URL handling | Base64/Buffer management    | **Cleaner service layer** |
| **Configuration**  | One place for every provider  | One client per vendor       | **Easier lifecycle mgmt** |

NodeLLM is **not** a thin wrapper around vendor SDKs, a UI streaming library like Vercel AI SDK, or a prompt-engineering framework. It sits between your app and the providers, and owns the messy middle:

```text
                Your App
                   ↓
NodeLLM (Unified API + State + Security)
                   ↓
 OpenAI | Anthropic | Gemini | Bedrock | xAI | Ollama | ...
```

---

## What you can build with it

### Auto-executing tools

Define a tool once with the class-based DSL; NodeLLM runs the recursive execution loop for you — no manual "check for tool_calls, execute, re-send" plumbing.

```ts
import { Tool, z } from "@node-llm/core";

class WeatherTool extends Tool<{ loc: string }> {
  name = "get_weather";
  description = "Get current weather";
  schema = z.object({ loc: z.string() });

  async execute({ loc }: { loc: string }) {
    return `Sunny in ${loc}`;
  }
}

await chat.withTool(WeatherTool).ask("Weather in Tokyo?");
```

### Model Context Protocol (MCP)

Connect to external data sources and tools over the industry-standard [MCP](/mcp.html). Discover tools, resources, and prompt templates from any server dynamically.

```ts
import { MCP } from "@node-llm/mcp";

const mcp = (await MCP.connect({
  command: "npx",
  args: ["-y", "@modelcontextprotocol/server-github"]
})).onLog(e => console.log(e.message));

const tools = await mcp.discoverTools();
await chat.withTools(tools).ask("List my repos");
```

### Extended thinking

Set how hard a model thinks, and read its thinking when the provider returns it. See [Reasoning](/core-features/reasoning.html).

```ts
const res = await chat
  .withThinking({ effort: "high", display: "summarized" })
  .ask("Solve this logical puzzle");

console.log(res.thinking?.text);
```

### Persistence with your database

Track chat history, tool executions, and API metrics automatically with [@node-llm/orm](/orm/prisma) — Postgres, MySQL, or SQLite via Prisma, including extended-thinking persistence.

```ts
import { createChat } from "@node-llm/orm/prisma";

const chat = await createChat(prisma, llm, { model: "claude-sonnet-5-6" });
await chat.withEffort("high").ask("Develop a strategy");
```

### Deterministic testing

No more flaky, expensive AI tests. Record real interactions once with **VCR cassettes**, replay them forever; mock tool-calling flows with the **fluent mocker** — powered by [@node-llm/testing](/core-features/testing).

```ts
import { withVCR, Mocker } from "@node-llm/testing";

// Integration tests: record once, replay deterministically
it("quotes the price", withVCR("pricing_flow", async () => {
  const res = await chat.ask("How much?");
  expect(res.content).toContain("$20/mo");
}));

// Unit tests: no network at all
const mock = new Mocker()
  .chat("Next step?")
  .callsTool("getCurrentUser", { id: 1 }, "Login User");
```

### Multi-provider parallelism

Run providers side by side with isolated contexts — no global-config side effects.

```ts
const [gpt, claude] = await Promise.all([
  NodeLLM.withProvider("openai").chat("gpt-6.2-sol").ask(prompt),
  NodeLLM.withProvider("anthropic").chat("claude-sonnet-5-6").ask(prompt)
]);
```

### Images, video, speech, and more

The same `llm` handle covers [image generation](/core-features/image-generation.html), [video and music](/core-features/video-and-music.html), [text to speech](/core-features/text-to-speech.html), [embeddings](/core-features/embeddings.html), [transcription](/core-features/audio-transcription.html), [moderation](/core-features/moderation.html), and [structured output](/core-features/structured_output.html). Chats can [search the web](/core-features/web-search.html) with citations, and [summarize older messages](/core-features/long-conversations.html) before they outgrow the model — see the full [Core Features](/core-features) section.

### Security & compliance

Plug custom security, PII detection, and compliance logic into asynchronous [`beforeRequest` and `afterResponse` hooks](/advanced/security) — enforce policy at the framework level, not per call site.

---

## Built with NodeLLM

<div class="showcase-grid">
  <a class="showcase-card" href="https://qadet.nodellm.dev">
    <img src="/assets/images/showcase/qadet-light.svg" alt="Qadet" />
    <p>An AI QA tester: turns user stories into tests, runs them in a real Chrome, and replays them as regression tests without calling a model. Built by the NodeLLM team on <code>@node-llm/core</code> and <code>@node-llm/orm</code>.</p>
  </a>
  <a class="showcase-card" href="https://shopcast.in">
    <img src="/assets/images/showcase/shopcast-light.png" alt="Shopcast" />
    <p>Daily WhatsApp Status videos for jewellery shops in Kerala, showing the day's gold rate voiced in Malayalam. Built by the NodeLLM team; every AI call in its video renderer goes through <code>@node-llm/core</code> on Anthropic, with structured output and image input: clip names, clip analysis, look tags, English–Malayalam translation and video ideas.</p>
  </a>
  <a class="showcase-card" href="https://github.com/nanofuzz/nanofuzz">
    <img src="/assets/images/showcase/nanofuzz-logo.png" alt="NaNofuzz" style="height: 44px" />
    <p><strong>NaNofuzz</strong>: Open-source test suite generator for TypeScript, Python, Rust, Go and Java that runs in VS Code and on the command line, with fuzz, example and property-based testing. Uses <code>@node-llm/core</code> for its AI test generation across providers.</p>
  </a>
  <a class="showcase-card" href="https://github.com/pwndoc/pwndoc">
    <img src="/assets/images/showcase/pwndoc-logo.png" alt="pwndoc" style="height: 44px" />
    <p>Open-source pentest reporting platform with 2.9k GitHub stars. Uses <code>@node-llm/core</code> in its backend.</p>
  </a>
</div>

Using NodeLLM in your project? [Open a pull request](https://github.com/node-llm/node-llm/edit/main/README.md) to add it.

## Supported providers

| Provider                                                                                                                             | Supported Features                                                                             |
| :------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------- |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openai.svg" height="18"> **OpenAI**            | Chat, Streaming, Tools, Vision, Audio, Images, Transcription, Speech, Embeddings, Moderation, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/anthropic-text.svg" height="12"> **Anthropic** | Chat, Streaming, Tools, Vision, PDF, Structured Output, Extended Thinking, Prompt Caching, Web Search |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/gemini-color.svg" height="18"> **Gemini**      | Chat, Streaming, Tools, Vision, PDF, Audio, Video, Image/Video/Music/Speech Gen, Transcription, Embeddings, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/deepseek-color.svg" height="18"> **DeepSeek**  | Chat, Streaming, Tools, Vision, Web Search, Extended Thinking |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/bedrock-color.svg" height="18"> **Bedrock**    | Chat, Streaming, Tools, Vision, Image/Video Gen, Embeddings, Prompt Caching, Web Search, Guardrails |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openrouter.svg" height="18"> **OpenRouter**    | Aggregator: Chat, Streaming, Tools, Vision, Video/Speech Gen, Embeddings, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai.svg" height="18"> **xAI**                  | Chat, Streaming, Tools, Vision, Images, Video/Speech Gen, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/ollama.svg" height="18"> **Ollama**            | Local Inference: Chat, Streaming, Tools, Vision, Embeddings, Speech |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/mistral-color.svg" height="18"> **Mistral**    | Chat, Streaming, Tools, Vision, Embeddings, Transcription, Speech, Moderation, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/azureai-color.svg" height="18"> **Azure AI Foundry** | Every model a resource deploys: Chat, Streaming, Tools, Vision, Images, Embeddings, Web Search, Reasoning |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/vertexai-color.svg" height="18"> **Google Vertex AI** | Chat (Gemini, Claude, Mistral, Llama), Images, Video, Music and Speech, billed to Google Cloud |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/fal-color.svg" height="18"> **fal.ai** | Image Generation, Transcription, Speech |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/elevenlabs.svg" height="18"> **ElevenLabs** | Text to Speech, with word and character timestamps |
| <img src="/assets/images/providers/typesafe.svg" height="18"> **TypeSafe** | Judgments: typed probability, choice and score answers (Jev) |

The [model registry](/available-models) tracks current model IDs, capabilities, and pricing across all providers — kept in sync automatically.

---

## Next steps

- [Quick Start](/getting-started/quick-start) — chat, images, and embeddings in 5 minutes
- [Configuration](/getting-started/configuration) — API keys, defaults, and per-request overrides
- [Tool Calling](/core-features/tools) — give your AI the ability to execute code
- [Testing](/core-features/testing) — reliable, zero-cost integration tests
- [Examples](/examples.html) — complete, runnable scripts for every feature

---

## Contributing & credits

We welcome contributions — see the [Contributing Guide](https://github.com/node-llm/node-llm/blob/main/CONTRIBUTING.md) to get started.

NodeLLM is heavily inspired by the elegant design of [RubyLLM](https://rubyllm.com/). 🫶
