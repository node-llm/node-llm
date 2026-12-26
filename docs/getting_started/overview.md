---
layout: default
title: Overview
nav_order: 1
parent: Getting Started
permalink: /getting-started/overview
description: High-level overview of NodeLLM components, design principles, and how the framework works.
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

`NodeLLM` gives you one interface to many Large Language Model (LLM) providers. The same code works for a simple chat bot or an agent with tools, and the differences between providers stay out of your app.

---

## Core Components

Understanding these components will help you use the framework effectively.

### Chat

The primary interface for conversational AI. `NodeLLM.chat()` creates a stateful object that manages conversation history.

```ts
const chat = llm.chat("gpt-6.2-sol");
```

### Providers

Adapters that translate the unified `NodeLLM` format into provider-specific API calls (OpenAI, Anthropic, Gemini). You rarely use them directly: set `provider` (or `NODELLM_PROVIDER`), and NodeLLM picks the right one.

### Tools

Functions that the AI can execute. You define the schema and the handler, and `NodeLLM` manages the execution loop automatically.

### Configuration

API keys and defaults for an instance.

```ts
const llm = createLLM({
  openaiApiKey: process.env.OPENAI_API_KEY,
  provider: "openai"
});
```

---

## Design Principles

### Unified Interface

Every provider works differently. `NodeLLM` normalizes inputs (messages, images) and outputs (content, usage stats) so your code doesn't change when you switch models.

### Streaming First

AI responses are slow. `NodeLLM` is built around `AsyncIterator` to make streaming text to the user as easy as a `for await` loop.

### Progressive Disclosure

Start simple with `NodeLLM.chat().ask("Hello")`. As your needs grow, you can access advanced features like raw API responses, custom headers, and token usage tracking without breaking your initial code.

---

## Configuration Patterns

NodeLLM supports two primary styles of configuration to match your preferred architectural pattern.

### 1. Fluent Builder API
Ideal for step-by-step configuration and readable "action" chains.

```ts
const chat = NodeLLM.chat("claude-sonnet-5-6")
  .withInstructions("You are a logic expert")
  .withThinking({ effort: "high" });

await chat.ask("Solve this puzzle");
```

### 2. Direct Configuration Object (Stateless)
Ideal for integrations that pass configuration dynamically or from a centralized settings object.

**Enhanced in v1.7.0**
{: .label .label-green }

```ts
// All options can be passed together at initialization
const chat = NodeLLM.chat("gpt-6.2-sol", {
  systemPrompt: "You are a helpful assistant",
  maxTokens: 500,
  thinking: { effort: "high" },
  headers: { "X-Tenant-ID": "123" }
});

// Or per-request for granular override
await chat.ask("Hello", {
  maxTokens: 200,
  maxToolCalls: 5
});
```

---

## How It Works

1.  **Normalization**: Your inputs (text, images, files) are converted into a standardized format.
2.  **Configuration**: The library uses the provider and model you specify (e.g., `gpt-6.2-sol` with OpenAI).
3.  **Execution**: The request is sent. If tools are called, the library executes them and feeds the result back to the model.
4.  **Response**: The final response is normalized into a consistent object.
