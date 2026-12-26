---
layout: default
title: Models & Registry
parent: Core Features
nav_order: 6
description: Programmatically discover available models, their capabilities, and real-time costs using our built-in registry powered by models.dev.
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

`NodeLLM` has a built-in registry of more than 1,200 models, with data from **models.dev**. Use it to look up what a model can do and what it costs.

---

## Inspecting a Model

You can look up any supported model to check its context window, costs, and features.

```ts
import { NodeLLM } from "@node-llm/core";

const model = NodeLLM.models.find("gpt-6.2-sol");

if (model) {
  console.log(`Provider: ${model.provider}`);
  console.log(`Context Window: ${model.context_window} tokens`);

  const price = model.pricing?.text_tokens?.standard; // not every model has a known price
  console.log(`Input Price: $${price?.input_per_million}/1M`);
  console.log(`Output Price: $${price?.output_per_million}/1M`);
}
```

---

## Discovery by Capability <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v0.8.0+</span>

You can filter the registry to find models that match your requirements.

### Finding Vision Models

```ts
const visionModels = NodeLLM.models.all().filter((m) => m.capabilities.includes("vision"));

console.log(`Found ${visionModels.length} vision-capable models.`);
visionModels.forEach((m) => console.log(m.id));
```

### Finding Tool-Use Models

```ts
const toolModels = NodeLLM.models.all().filter((m) => m.capabilities.includes("tools"));
```

### Finding Audio Models

```ts
const audioModels = NodeLLM.models.all().filter((m) => m.modalities?.input?.includes("audio"));
```

A model the provider no longer lists stays in the registry, so that old usage can still be priced. Its `metadata.delisted` holds the date it was gone. Leave those out when you offer models to choose from:

```ts
const current = NodeLLM.models.all().filter((m) => !m.metadata?.delisted);
```

---

## Supported Providers

The registry includes models from:

- **OpenAI** (GPT, GPT Image)
- **Anthropic** (Claude Opus, Sonnet, Haiku, Fable)
- **Google Gemini** (Gemini Pro, Flash) and **Google Vertex AI**
- **DeepSeek** (`deepseek-flash`, `deepseek-v4-pro`)
- **Amazon Bedrock** (Nova, Titan, Claude and others)
- **OpenRouter** (300+ models)
- **xAI** (Grok)
- **Mistral** (Mistral, Ministral, Codestral, Voxtral)
- **Azure AI Foundry** (GPT, Llama, DeepSeek, Mistral, Grok, Phi and others)

Ollama's models are the ones you have pulled; `llm.listModels()` lists them. See [Available Models](/models/available_models) for the whole registry.

---

## Usage & Cost Tracking

Every `ChatResponseString` returned from `chat.ask()` carries a `.usage` object plus convenience getters, so you can log spend without querying the registry yourself.

```ts
const response = await chat.ask("Summarize this document");

console.log(response.input_tokens); // Prompt tokens
console.log(response.output_tokens); // Completion tokens
console.log(response.cached_tokens); // Tokens served from a provider cache
console.log(response.usage.cache_creation_tokens); // Tokens written to a new prompt cache (Anthropic)

console.log(response.cost); // Total cost in USD
console.log(response.input_cost); // Cost attributable to input tokens
console.log(response.output_cost); // Cost attributable to output tokens
```

### Manual Cost Calculation

You can also calculate cost for a raw usage object (e.g., persisted usage loaded from your database) using `ModelRegistry.calculateCost()`:

```ts
import { ModelRegistry } from "@node-llm/core";

const priced = ModelRegistry.calculateCost(
  { input_tokens: 1000, output_tokens: 500, total_tokens: 1500, cached_tokens: 200 },
  "gpt-6.2-sol",
  "openai"
);

console.log(priced.cost); // Computed total cost in USD
```

---

## Custom Models & Endpoints

Sometimes you need to use models not in the registry, such as fine-tunes, **Local Models** (Ollama/LM Studio), or brand new releases.

### Using `assumeModelExists`

This flag tells `NodeLLM` to bypass the registry check.

**Important**: You MUST specify the `provider` when using this flag, as the system cannot infer it from the ID.

```ts
const chat = NodeLLM.withProvider("openai").chat("my-custom-deployment", {
  assumeModelExists: true
});

// Note: Capability checks are bypassed (assumed true) for custom models.
await chat.ask("Hello");
```

### Custom Endpoints

To use an OpenAI-compatible service or a proxy, set the base URL. Azure has [its own provider](/providers/azure.html).

```ts
const llm = createLLM({
  provider: "openai",
  openaiApiBase: "https://llm-proxy.example.com/v1",
  openaiApiKey: process.env.PROXY_API_KEY
});

const chat = llm.chat("gpt-6.2-sol");
```
