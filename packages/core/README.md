# @node-llm/core

<p align="left">
  <a href="https://nodellm.dev/">
    <img src="https://nodellm.dev/assets/images/logo.png" alt="NodeLLM logo" width="300" />
  </a>
</p>

[![npm version](https://img.shields.io/npm/v/@node-llm/core.svg)](https://www.npmjs.com/package/@node-llm/core)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

**One API for every LLM provider, for Node.js backends.**

`@node-llm/core` provides a single, unified API for interacting with 1,000+ models across all major providers. Streaming, tools and structured output work the same way on each, so you can switch providers without a rewrite.

---

## 🚀 Key Features

- **Unified API**: One interface for OpenAI, Anthropic, Gemini, Vertex AI, Bedrock, Azure, Mistral, xAI, DeepSeek, OpenRouter, Ollama and more.
- **Automated Tool Loops**: NodeLLM runs your tools and sends the results back until the model answers.
- **Streaming + Tools**: Tools run during a stream too.
- **Structured Output**: Answers checked against your Zod schema (`.withSchema()`).
- **Web Search**: Answers with citations (`.withWebSearch()`).
- **Long Conversations**: Older messages summarized before a chat outgrows its model (`.withCompaction()`).
- **Multimodal**: Images, PDFs, audio and video in; images, video, music and speech out.
- **Safe Limits**: Timeouts, token limits, spending limits and a cap on tool loops.

---

## 📋 Supported Providers

| Provider                                                                                                                            | Supported Features                                                                                                                                              |
| :---------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openai.svg" height="18"> **OpenAI**                   | Chat, Streaming, Tools, Vision, Audio, Images, Transcription, Speech, Embeddings, Moderation, Web Search, **Reasoning**                                         |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/anthropic-text.svg" height="12"> **Anthropic**        | Chat, Streaming, Tools, Vision, PDF, Structured Output, Prompt Caching, Web Search, **Extended Thinking**                                                       |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/gemini-color.svg" height="18"> **Gemini**             | Chat, Streaming, Tools, Vision, PDF, Audio, Video, Image/Video/Music/Speech Gen, Transcription, Embeddings, Web Search, **Reasoning**                           |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/deepseek-color.svg" height="18"> **DeepSeek**         | Chat, Streaming, Tools, Vision, Web Search, **Extended Thinking**                                                                                               |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/bedrock-color.svg" height="18"> **Bedrock**           | Chat, Streaming, Tools, Vision, Image/Video Gen, Embeddings, Web Search, Guardrails, **Prompt Caching**                                                         |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/openrouter.svg" height="18"> **OpenRouter**           | 300+ models, Chat, Streaming, Tools, Vision, Video/Speech Gen, Embeddings, Web Search, **Reasoning**                                                            |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/xai.svg" height="18"> **xAI**                         | Chat, Streaming, Tools, Vision, Images, Video/Speech Gen, Web Search, **Reasoning**                                                                             |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/ollama.svg" height="18"> **Ollama**                   | **Local Inference**, Chat, Streaming, Tools, Vision, Embeddings, Speech                                                                                         |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/mistral-color.svg" height="18"> **Mistral**           | Chat, Streaming, Tools, Vision, Embeddings, Transcription, Speech, Moderation, Web Search, **Reasoning**                                                        |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/azureai-color.svg" height="18"> **Azure AI Foundry**  | **Every model a resource deploys** (OpenAI, Llama, DeepSeek, Mistral, Grok, Phi), Chat, Streaming, Tools, Vision, Embeddings, Images, Web Search, **Reasoning** |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/vertexai-color.svg" height="18"> **Google Vertex AI** | Chat (Gemini, Claude, Mistral, partner models), Streaming, Tools, Vision, Image/Video/Music/Speech Gen, **Web Search**                                          |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/fal-color.svg" height="18"> **fal.ai**                | Image Generation, Transcription, Speech                                                                                                                         |
| <img src="https://cdn.jsdelivr.net/npm/@lobehub/icons-static-svg@1.95.1/icons/elevenlabs.svg" height="18"> **ElevenLabs**           | Text to Speech, with word and character timestamps                                                                                                              |
| <img src="https://nodellm.dev/assets/images/providers/typesafe.svg" height="18"> **TypeSafe**                                       | **Judgments**: typed probability, choice and score answers (Jev)                                                                                                |

---

## ⚡ Quick Start

### Installation

```bash
npm install @node-llm/core
```

### Basic Chat & Streaming

NodeLLM automatically reads your API keys from environment variables (e.g., `OPENAI_API_KEY`).

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "openai" });

// 1. Standard Request
const res = await llm.chat("gpt-6.2-sol").ask("What is the speed of light?");
console.log(res.content);

// 2. Real-time Streaming
for await (const chunk of llm.chat().stream("Tell me a long story")) {
  process.stdout.write(chunk.content || "");
}
```

### Structured Output (Zod)

Stop parsing markdown. Get typed objects directly.

```ts
import { z } from "zod"; // Zod 4; Zod 3 schemas work too

const PlayerSchema = z.object({
  name: z.string(),
  powerLevel: z.number(),
  abilities: z.array(z.string())
});

const chat = llm.chat("gpt-6-luna").withSchema(PlayerSchema);
const response = await chat.ask("Generate a random RPG character");

console.log(response.data.name); // typed from the schema
```

---

## 🛡️ Limits

Four limits apply to every request, and you can change each one:

```ts
const llm = createLLM({
  provider: "openai",
  requestTimeout: 60_000, // give up after 60 seconds (default 30)
  maxTokens: 4096, // longest answer (default)
  maxRetries: 3, // tries after a failed request (default 2)
  maxToolCalls: 5 // rounds of tool calls per ask (default)
});
```

---

## 🔌 Middleware System

Middlewares see and change every request and response, for auditing, security and observability.

```ts
import { createLLM, PIIMaskMiddleware, UsageLoggerMiddleware } from "@node-llm/core";

const llm = createLLM({
  provider: "openai",
  middlewares: [
    new PIIMaskMiddleware(), // Redact emails/phone numbers automatically
    new UsageLoggerMiddleware() // Log structured token usage & costs
  ]
});

// All chats created from this instance inherit these middlewares
const chat = llm.chat("gpt-6.2-sol");
```

### Tool Failures

A middleware can decide what happens when a tool fails.

```ts
import type { Middleware } from "@node-llm/core";

const safetyMiddleware: Middleware = {
  name: "Audit",
  onToolCallError: async (ctx, tool, error) => {
    if (tool.function.name === "delete_user") return "STOP"; // end the ask with the error
    return "RETRY"; // run the tool once more
  }
};
```

---

## 🤖 Agent Class

Define reusable, class-configured agents with a declarative DSL:

```ts
import { Agent, Tool, z } from "@node-llm/core";

class LookupOrderTool extends Tool<{ orderId: string }> {
  name = "lookup_order";
  description = "Look up an order by ID";
  schema = z.object({ orderId: z.string() });

  async execute({ orderId }: { orderId: string }) {
    return { status: "shipped", eta: "Tomorrow" };
  }
}

class SupportAgent extends Agent {
  static model = "gpt-6.2-sol";
  static instructions = "You are a helpful support agent.";
  static tools = [LookupOrderTool];
}

// Use anywhere in your app
const agent = new SupportAgent();
const response = await agent.ask("Where is order #123?");
console.log(response.content);
```

### ToolHalt - Early Loop Termination

Stop the agentic loop early when a definitive answer is found:

```ts
class FinalAnswerTool extends Tool<{ answer: string }> {
  name = "final_answer";
  description = "Return the final answer to the user";
  schema = z.object({ answer: z.string() });

  async execute({ answer }: { answer: string }) {
    return this.halt(answer); // Stops the loop, returns this result
  }
}
```

---

## 💾 Ecosystem

Looking for persistence? Use **[@node-llm/orm](https://www.npmjs.com/package/@node-llm/orm)**.

- Automatically saves chat history to PostgreSQL/MySQL/SQLite via Prisma.
- Tracks tool execution results and API metrics (latency, cost, tokens).

---

## 📚 Full Documentation

Visit **[nodellm.dev](https://nodellm.dev/)** for:

- [Deep Dive into Tool Calling](https://nodellm.dev/core-features/tools)
- [Multi-modal Vision & Audio Guide](https://nodellm.dev/core-features/multimodal)
- [Custom Provider Plugin System](https://nodellm.dev/advanced/custom-providers)

---

## License

MIT © [NodeLLM Contributors]
