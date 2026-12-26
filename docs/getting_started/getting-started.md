---
layout: default
title: Quick Start
nav_order: 2
parent: Getting Started
permalink: /getting-started/quick-start
description: A 5-minute guide to get started with NodeLLM. Install, configure, and run your first chat, image generation, and embedding scripts.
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

Start building AI apps in Node.js in 5 minutes. Chat, generate images, and create embeddings with one unified API.

---

## Installation

```bash
npm install @node-llm/core
# or
pnpm add @node-llm/core
```

---

## Configuration

Put your provider and its API key in the environment, for example in a `.env` file:

```env
NODELLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
```

The ready-made `NodeLLM` instance reads them on first use:

```ts
import "dotenv/config";
import { NodeLLM } from "@node-llm/core";

const llm = NodeLLM;
```

For production apps, or to use several providers at once, create your own instance:

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "openai" });
```

See [Configuration](/getting-started/configuration) for every setting.

---

## Quick Start Examples

### Chat

```ts
const chat = llm.chat(); // Uses default model
const response = await chat.ask("Explain quantum computing in 5 words.");
console.log(response.content);
// => "Computing using quantum mechanical phenomena."
```

### Generate Images

```ts
const image = await llm.paint("A cyberpunk city with neon rain");
await image.save("./city.png");
```

### Create Embeddings

```ts
const embedding = await llm.embed("Semantic search is powerful.");
console.log(`Vector dimensions: ${embedding.dimensions}`);
```

### Streaming

Real-time responses are essential for good UX.

```ts
for await (const chunk of chat.stream("Write a poem")) {
  process.stdout.write(chunk.content || "");
}
```

---

## Next Steps

- [Chat Features](/core-features/chat.html): Learn about history, system prompts, and more.
- [Multimodal](/core-features/multimodal.html): Send images, audio, and documents.
- [Tool Calling](/core-features/tools.html): Let the model call your code.
- [Deterministic Testing](/core-features/testing): Set up reliable tests that don't call a model.
