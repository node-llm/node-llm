---
layout: default
title: DeepSeek
parent: Providers
nav_order: 4
description: Use DeepSeek's chat models, with tools, images, web search and the text of their reasoning.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v0.8.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

The DeepSeek provider gives access to DeepSeek's models: `deepseek-flash`, which is fast and cheap, and `deepseek-v4-pro` for harder work.

---

## Configuration

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ 
  provider: "deepseek", 
  deepseekApiKey: process.env.DEEPSEEK_API_KEY // Optional if set in env 
});
```

### Custom Endpoint

To use a self-hosted or proxied DeepSeek-compatible endpoint, override the base URL via `deepseekApiBase` (or the `DEEPSEEK_API_BASE` environment variable):

```ts
const llm = createLLM({
  provider: "deepseek",
  deepseekApiBase: "https://my-proxy.example.com"
});
```

---

## Specific Parameters

You can pass DeepSeek-specific parameters using `.withParams()`.

```ts
const chat = llm.chat("deepseek-flash").withParams({
  presence_penalty: 0.5,
  frequency_penalty: 0.5,
  top_p: 0.9
});
```

---

## Features

- **Models**:
  - `deepseek-flash`: the default. Fast, and takes images.
  - `deepseek-v4-pro`: for complex reasoning and problem solving.
- **Tools**: Supported on both.
- **Vision**: Images, on `deepseek-flash`.
- **Web Search** (v1.29.0+): `chat.withWebSearch()`, on `deepseek-v4-pro` and `deepseek-flash`. See [Web Search](../core-features/web-search.md).
- **Reasoning**: The model's reasoning is in `response.thinking.text`.
- **Streaming**: Full streaming support for all models.
- **Structured Output**: `withSchema()`, through DeepSeek's JSON mode with your schema in the prompt.

---

## Retired names

DeepSeek has retired `deepseek-chat` and `deepseek-reasoner`. Use `deepseek-flash` and `deepseek-v4-pro` in their place.

---

## Getting an API Key

Sign up and get your API key at [platform.deepseek.com](https://platform.deepseek.com).
