---
layout: default
title: Parallel Execution
parent: Advanced
nav_order: 10
description: Learn how to safely run multiple LLM providers concurrently using NodeLLM’s scoped context system to avoid global state race conditions.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.6.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## The Problem

In previous versions, `NodeLLM` was a mutable singleton. Calling `NodeLLM.configure()` concurrently could lead to race conditions where one request would overwrite the configuration of another.

---

## The Solution

As of v1.6.0, `NodeLLM` is a **frozen, immutable instance**. It cannot be mutated at runtime. For parallel execution with different providers or configurations, you use **context branching** via `.withProvider()` or create independent instances via `createLLM()`.

---

## How To Use It

### Simple Parallel Calls

Use `.withProvider()`. It creates a separate instance for that call.

```javascript
import { NodeLLM } from "@node-llm/core";

const [score1, score2, score3] = await Promise.all([
  NodeLLM.withProvider("openai").chat("gpt-6.2-sol").ask(prompt),
  NodeLLM.withProvider("anthropic").chat("claude-sonnet-5-6").ask(prompt),
  NodeLLM.withProvider("gemini").chat("gemini-flash-latest").ask(prompt)
]);
```

---

## Benefits

✅ **One Shared Instance**: Import `NodeLLM` anywhere; there is nothing to construct.  
✅ **Race Condition Solved**: Each `.withProvider()` call creates an isolated context.  
✅ **Short Syntax**: `.withProvider().chat().ask()` fits on one line.  
✅ **Automatic Key Sharing**: Scoped instances inherit the global API keys by default.

---

## Example

Check out the [Parallel Scoring Example](https://github.com/node-llm/node-llm/blob/main/examples/scripts/openai/core/parallel-scoring.mjs) for a working demonstration.
