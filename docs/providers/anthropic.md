---
layout: default
title: Anthropic
parent: Providers
nav_order: 3
description: Use Claude models, with images, PDFs, tools, web search and extended thinking.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.0.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

The Anthropic provider gives access to the Claude family of models, known for high-quality reasoning and coding capabilities.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "anthropic", 
  anthropicApiKey: process.env.ANTHROPIC_API_KEY // Optional if set in env 
});
```

### Custom Endpoint

To route requests through a proxy or Anthropic-compatible gateway, override the base URL via `anthropicApiBase` (or the `ANTHROPIC_API_BASE` environment variable):

```ts
const llm = createLLM({
  provider: "anthropic",
  anthropicApiBase: "https://my-proxy.example.com/v1"
});
```

---

## Specific Parameters

Pass Anthropic's own parameters with `withParams()`, and headers with `withRequestOptions()`.

```ts
const chat = llm
  .chat("claude-sonnet-5-6")
  .withParams({ metadata: { user_id: "user-123" } })
  .withRequestOptions({ headers: { "anthropic-beta": "name-of-the-beta" } });
```

---

## Features

- **Models**: `claude-fable-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`.
- **Vision**: Analyzes images.
- **PDF Support**: Can read and analyze PDF documents natively.
- **Tools**: Fully supported.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, with Claude's web search tool. See [Web Search](../core-features/web-search.md).
- **Reasoning**: `withThinking({ effort: "high" })`. Newer Claude models take an effort, not a token budget; see [Reasoning](../core-features/reasoning.md).

---

## PDF Support

Anthropic supports sending PDF files as base64 encoded blocks, which `NodeLLM` handles automatically.

```ts
await chat.ask("Summarize this document", {
  files: ["./report.pdf"]
});
```

---

## Getting an API Key

Sign up and get your API key at [platform.claude.com](https://platform.claude.com).
