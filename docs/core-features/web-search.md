---
layout: default
title: Web Search
nav_order: 5
parent: Core Features
description: Let the model search the web with the provider's own search, and get citations and sources back in one shape.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.29.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Basic Usage

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "anthropic" });

const answer = await llm
  .chat("claude-sonnet-5")
  .withWebSearch()
  .ask("What changed in the latest Node.js release?");

console.log(answer.content);

for (const { title, url } of answer.webSources ?? []) {
  console.log(title, url);
}
```

The provider runs the searches; there is no tool to write and no search key to set up. The model decides whether to search, so an answer may have no sources.

`withWebSearch()` applies to every later question on the chat. `withWebSearch(false)` turns it off. It can also be set as `webSearch: {}` in the chat's options, or as `static webSearch = {}` on an [agent](agents.md).

---

## Citations

`answer.citations` links parts of the answer to the pages that support them:

```ts
for (const citation of answer.citations ?? []) {
  citation.url;        // "https://nodejs.org/en/blog/..."
  citation.title;      // "Node.js blog"
  citation.text;       // the part of the answer it supports
  citation.startIndex; // where that part starts in answer.content
  citation.endIndex;   // where it ends
  citation.citedText;  // the passage quoted from the page
}
```

Positions are JavaScript string indexes, so `answer.content.slice(startIndex, endIndex)` is the cited text on every provider. A provider may leave any field out; only Anthropic and OpenRouter quote the page.

`answer.webSources` lists each page once. Anthropic, OpenAI, Azure, Gemini and Mistral list the pages they found, cited or not. The others list only the pages the answer cites.

{: .note }
> Providers ask you to show citations as visible, clickable links. Google also asks you to show its search suggestions, an HTML snippet in `answer.metadata.searchSuggestions`.

---

## Streaming

Citations arrive in chunks beside the text:

```ts
for await (const chunk of chat.stream("What is new in Node.js?")) {
  process.stdout.write(chunk.content ?? "");
  for (const { url } of chunk.citations ?? []) console.log("\nCited:", url);
}
```

A citation's positions count from the start of the reply, not of the chunk. A page can appear in the `webSources` of more than one chunk.

---

## Options

```ts
chat.withWebSearch({
  allowedDomains: ["nodejs.org", "github.com"],
  maxUses: 3,
  userLocation: { country: "IN", timezone: "Asia/Kolkata" }
});
```

| Option | Use |
| :----- | :-- |
| `allowedDomains` | Search only these sites |
| `blockedDomains` | Never use these sites |
| `maxUses` | The most searches one request may run |
| `userLocation` | `city`, `region`, `country` and `timezone`, for local results |
| `providerOptions` | Fields for the provider's own search tool, sent as they are |

A site filter the provider can't apply throws `ConfigurationError`, because unfiltered results would look filtered. An unsupported `maxUses` or `userLocation` is left out, with a warning in the log.

---

## Providers

| Provider | Models | Site filters | `maxUses` | `userLocation` |
| :------- | :----- | :----------: | :-------: | :------------: |
| [Anthropic](../providers/anthropic.md) | Claude 3.5 and later | ✅ | ✅ | ✅ |
| [OpenAI](../providers/openai.md) | GPT-4o, GPT-4.1, GPT-5 and later, o3, o4 | ✅ | ✅ | ✅ |
| [Azure](../providers/azure.md) | The same OpenAI models, by deployment | ✅ | ✅ | ✅ |
| [xAI](../providers/xai.md) | Grok 4 and later | ✅ | ❌ | ✅ |
| [OpenRouter](../providers/openrouter.md) | Every chat model | ✅ | ✅ | ✅ |
| [Gemini](../providers/gemini.md) | Gemini 2.0 Flash, 2.5 and later | ❌ | ❌ | ❌ |
| [Google Vertex AI](../providers/vertex.md) (v1.30.0+) | Gemini | `blockedDomains` only | ❌ | ❌ |
| [Google Vertex AI](../providers/vertex.md) (v1.30.0+) | Claude | ✅ | ✅ | ✅ |
| [Mistral](../providers/mistral.md) | Models that take tools | ❌ | ❌ | ❌ |
| [DeepSeek](../providers/deepseek.md) | `deepseek-v4-pro` | ✅ | ✅ | ✅ |
| [DeepSeek](../providers/deepseek.md) | `deepseek-flash` | ❌ | ❌ | ❌ |
| [Bedrock](../providers/bedrock.md) | Amazon Nova 2 | ❌ | ❌ | ❌ |

Ollama and other models throw `UnsupportedFeatureError` before any request is sent. For a model NodeLLM doesn't know yet, set `assumeModelExists: true`.

With a [fallback](chat.md), a fallback model that can't search answers without searching.

---

## Web Search and Tools

Web search works beside your own tools, and the model may use both in one answer. Gemini combines them from Gemini 3 on; older Gemini models throw `ConfigurationError`.

NodeLLM sends Anthropic's and Gemini's search results back with the tool calls that followed them, as both ask. A conversation loaded from storage keeps its text and tool calls, not the raw search results.

---

## Usage and Cost

`answer.usage.web_search_requests` counts the searches, where the provider reports them. Providers charge for searches on top of tokens. `usage.cost` covers tokens only, except on providers that report their own cost.

---

## Saving and Testing

`@node-llm/orm` 0.14.0 chats have `withWebSearch()` too. Citations and sources are saved in the message's `contentRaw`, so no migration is needed.

`@node-llm/testing` 0.9.0 mocks them:

```ts
mocker.chat(/node/i).respond({
  content: "Node 26 is out.",
  citations: [{ url: "https://nodejs.org/en", text: "Node 26", startIndex: 0, endIndex: 7 }],
  webSources: [{ url: "https://nodejs.org/en" }]
});
```
