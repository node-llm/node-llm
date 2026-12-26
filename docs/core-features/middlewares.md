---
layout: default
title: Middlewares
parent: Core Features
nav_order: 13
permalink: /core-features/middlewares
description: Intercept and modify LLM requests and responses with production-grade middlewares.
---

# Middlewares
{: .no_toc }

NodeLLM's middleware system allows you to intercept, monitor, and modify LLM interactions at the infrastructure level. This is essential for building production-grade systems that require observability, auditing, cost tracking, and safety.

1. TOC
{:toc}

---

## Why Middlewares?

In a production environment, you rarely want to call an LLM directly without additional logic. Middlewares allow you to separate these cross-cutting concerns from your business logic:

- **Observability**: Log requests, responses, and errors to external systems.
- **Cost Tracking**: Calculate and record the token usage and cost of every request.
- **Security & Compliance**: Redact PII (Personally Identifiable Information) before it is sent to the LLM.
- **Auditing**: Maintain a permanent audit trail of all AI interactions.
- **Performance**: Track latency and success rates across different models.
- **Quality**: Check each response, and ask the model again when it falls short.

---

## Basic Usage

Middlewares are passed when creating a chat instance. You can pass a single middleware or an array of middlewares.

```typescript
import { NodeLLM, Middleware, ChatResponseString } from "@node-llm/core";

const myMiddleware: Middleware = {
  name: "MyMiddleware",
  onRequest: async (context) => {
    console.log(`[Request] Sending to ${context.model}`);
  },
  onResponse: async (context, result) => {
    // result is NodeLLMResponse (union of Chat, Image, Transcription, etc.)
    if (result instanceof ChatResponseString) {
      console.log(`[Response] Received ${result.usage.total_tokens} tokens`);
    }
  }
};

const chat = NodeLLM.chat("gpt-6.2-sol", {
  middlewares: [myMiddleware]
});

await chat.ask("Hello world");
```

---

## The Middleware Interface (v1.10.0+)

A middleware has a unique name and any of these hooks. They cover the whole life of a request, including tool calls.

```typescript
interface Middleware {
  name: string;
  onRequest?: (context: MiddlewareContext) => Promise<void>;
  onResponse?: (context: MiddlewareContext, result: NodeLLMResponse) => Promise<RequestDirective>;
  onError?: (context: MiddlewareContext, error: Error) => Promise<RequestDirective>;

  // Tool calls
  onToolCallStart?: (context: MiddlewareContext, tool: ToolCall) => Promise<void>;
  onToolCallEnd?: (context: MiddlewareContext, tool: ToolCall, result: unknown) => Promise<void | { content: string }>;
  onToolResult?: (context: MiddlewareContext, tool: ToolCall, content: string, info: { isError: boolean }) => Promise<void | { content: string }>;
  onToolCallError?: (context: MiddlewareContext, tool: ToolCall, error: Error) => Promise<ToolErrorDirective>;

  // A message added with chat.queue() (v1.31.0+)
  onQueuedMessage?: (context: MiddlewareContext, message: Message) => Promise<void>;

  // Model fallbacks (v1.21.0+)
  onFallback?: (context: MiddlewareContext, event: FallbackEvent) => Promise<void>;
}
```

> **Note**: `onResponse` runs for every kind of request, so its result is a `NodeLLMResponse` union. Check it with `instanceof ChatResponseString` before you read chat properties such as `usage` or `content`.

### MiddlewareContext

One `context` object lasts for the whole request:

- `requestId`: A unique UUID for tracing the request.
- `provider`: The provider name (e.g., "openai", "anthropic").
- `model`: The model identifier.
- `messages`: The conversation history (mutable in `onRequest`).
- `options`: The `ChatOptions` for the request (mutable in `onRequest`).
- `state`: A record for sharing data between hooks (e.g., storing a start time).
- `metadata`: Custom metadata passed to the request.
- **For other operations**: `input` (embeddings), `imageOptions`, `videoOptions`, `musicOptions`, `speechOptions`, `transcriptionOptions`, `moderationOptions` and `judgmentOptions`.

---

## Common Use Cases

### 1. PII Redaction (Security)
Redact sensitive information before it reaches the provider.

```typescript
const piiMiddleware: Middleware = {
  name: "PIIRedactor",
  onRequest: async (context) => {
    // messages is set for chat requests only
    for (const msg of context.messages ?? []) {
      if (typeof msg.content === "string") {
        msg.content = msg.content.replace(/\b\d{4}-\d{4}-\d{4}-\d{4}\b/g, "[REDACTED_CC]");
      }
    }
  }
};
```

The built-in [`PIIMaskMiddleware`](#1-piimaskmiddleware) covers more formats, and tool results too.

### 2. Cost & Performance Tracking
Record how long each request took and what it cost.

```typescript
const perfMiddleware: Middleware = {
  name: "PerformanceTracker",
  onRequest: async (context) => {
    context.state.startTime = Date.now();
  },
  onResponse: async (context, result) => {
    const latency = Date.now() - (context.state.startTime as number);
    
    if (result instanceof ChatResponseString) {
      // cost is in US dollars, and undefined for a model without a known price
      await db.metrics.create({ model: context.model, latency, cost: result.usage.cost });
    }
  }
};
```

---

### Watching Fallbacks and Tool Search

- **`onFallback`** runs when a chat request failed and is about to go to a fallback model (see [Model Fallbacks](/advanced/error-handling)). It gets the same `context` as the rest of the request and an event with `error`, `from`, `to` and `attempt`. The response that follows reports the model and provider that answered.
- **Tool search** needs no hook of its own. Loading deferred tools is a call to the `tool_search` tool, so `onToolCallStart` and `onToolCallEnd` see it like any other tool. The result is JSON whose `loaded` field lists the tools it loaded.

```typescript
const fallbackLogger: Middleware = {
  name: "FallbackLogger",
  onFallback: async (context, { from, to, error }) => {
    console.warn(`[${context.requestId}] ${from.model} failed (${(error as Error).message}), trying ${to.model}`);
  }
};
```

---

## Middleware Execution Order (v1.10.0+)

Middlewares are executed as a **stack** (Onion model). This ensures that outer middlewares (like loggers) can correctly wrap and observe the transformations made by inner middlewares (like security maskers).

- **onRequest**: Executed in order (first to last).
- **onToolCallStart**: Executed in order (first to last).
- **onToolCallEnd**: Executed in **REVERSE** order (last to first).
- **onToolCallError**: Executed in **REVERSE** order (last to first).
- **onResponse**: Executed in **REVERSE** order (last to first).
- **onError**: Executed in **REVERSE** order (last to first).

### Example Lifecycle
If you have two middlewares: `[Logger, Security]`, the execution order for a successful tool-calling request is:
1. `Logger.onRequest`
2. `Security.onRequest`
3. `Logger.onToolCallStart`
4. `Security.onToolCallStart`
5. ... Tool Execution ...
6. `Security.onToolCallEnd`
7. `Logger.onToolCallEnd`
8. `Security.onResponse`
9. `Logger.onResponse`

---

## Lifecycle Directives (RETRY | REPLACE | STOP) <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.15.0+</span>

`onResponse` and `onError` can also return a `RequestDirective` to control what happens next:

```typescript
type RequestDirective =
  | { action: "RETRY"; message: string }   // Push `message` to history and ask the model again
  | { action: "REPLACE"; response: NodeLLMResponse } // Swap in a different response entirely
  | "CONTINUE" // Proceed normally (equivalent to returning nothing)
  | "STOP"     // Abort the request and throw
  | void;
```

This is what powers the [Schema Self-Correction Middleware](/core-features/structured_output): when the response fails schema validation, its `onResponse` hook returns `{ action: "RETRY", message: "..." }` with the Zod error, which appends that message to the conversation and re-asks the model — all without your application code needing a manual retry loop.

`RETRY` directives are bounded by the `maxCorrections` limit (default `5`). If a middleware keeps returning `RETRY` past that limit, the request throws instead of looping — a safety net against a misbehaving middleware retrying (and billing) indefinitely. Raise or lower it for a chat with `llm.chat(model, { maxCorrections })`.

```typescript
const validatingMiddleware: Middleware = {
  name: "Validator",
  onResponse: async (context, result) => {
    if (result instanceof ChatResponseString && !result.isValid) {
      return {
        action: "RETRY",
        message: `Your last response was invalid: ${result.validationError?.message}. Please try again.`
      };
    }
    // Returning nothing (or "CONTINUE") proceeds normally.
  }
};
```

When multiple middlewares are registered, the **first non-void directive wins** (subsequent middlewares in the reverse-order chain still run, but their directive is ignored once one has already been captured).

`onToolCallError` uses a similar (smaller) directive type, `ToolErrorDirective`, covered in the [Tool Calling docs](/core-features/tools).

---

## Standard Middleware Library <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.10.0+</span>

NodeLLM comes with these middlewares.

### 1. PIIMaskMiddleware
Automatically redacts emails, phone numbers (US-style and international with a `+` country code), card numbers, US social security numbers and IBANs: in the conversation before it is sent to the LLM, and in each tool result before the model sees it. With `redactOutput: true`, it also masks the answer `ask()` returns; streamed text is sent as it arrives, so it isn't masked.

```typescript
import { NodeLLM, PIIMaskMiddleware } from "@node-llm/core";

const chat = NodeLLM.chat("gpt-6.2-sol", {
  middlewares: [new PIIMaskMiddleware({ mask: "[SECRET]", redactOutput: true })]
});
```

It matches patterns, so it catches common formats, not names, addresses or data in images and files. Treat it as a safety net, not a guarantee. JSON tool results are masked in their string values only, so numbers such as timestamps stay intact. With `redactOutput`, the masked answer is also what the chat's history keeps; `onEndMessage` handlers run before middlewares and see the answer as the model gave it. With `@node-llm/orm`, a chat or agent session that uses `PIIMaskMiddleware` also saves masked text.

A middleware's `onToolResult(ctx, toolCall, content, { isError })` may return `{ content }` to change any tool result the model is sent, a tool's error included, as this one does. `onToolCallEnd` may too, for successful calls.

`onQueuedMessage(ctx, message)` sees a message added with [`chat.queue()`](long-conversations.md#adding-messages-while-it-works) before it joins a running ask, and may change it in place.

### 2. CostGuardMiddleware
Monitors accumulated cost during a session (especially useful for multi-turn tool calling loops) and throws an error if a defined budget is exceeded.

```typescript
import { NodeLLM, CostGuardMiddleware } from "@node-llm/core";

const chat = NodeLLM.chat("gpt-6.2-sol", {
  middlewares: [
    new CostGuardMiddleware({ 
      maxCost: 0.05, // $0.05 budget
      onLimitExceeded: (ctx, cost) => console.log(`Budget blown for ${ctx.requestId}`)
    })
  ]
});
```

### 3. UsageLoggerMiddleware
Standardizes telemetry by logging token usage, request IDs, and calculated costs for every successful interaction.

```typescript
import { NodeLLM, UsageLoggerMiddleware } from "@node-llm/core";

const chat = NodeLLM.chat("gpt-6.2-sol", {
  middlewares: [new UsageLoggerMiddleware({ prefix: "MY-APP" })]
});
```

### 4. OpenTelemetry <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.20.0+</span>
Sends a trace span for every model call and tool call to your OpenTelemetry setup (Jaeger, Honeycomb, Datadog, Grafana Tempo and so on). Pass the `@opentelemetry/api` module your app already uses; NodeLLM does not add it as a dependency.

```typescript
import * as otel from "@opentelemetry/api";
import { createLLM, OpenTelemetry } from "@node-llm/core";

const llm = createLLM({ provider: "openai", middlewares: [OpenTelemetry(otel)] });
```

- **One span per call:** `chat <model>`, `embeddings <model>`, `generate_image <model>` and so on. A chat span covers the whole `ask()` or `stream()`, including its tool loop.
- **Tool spans:** `execute_tool <name>`, as children of the chat span.
- **Attributes:** the GenAI semantic conventions, such as `gen_ai.provider.name`, `gen_ai.request.model`, `gen_ai.response.model`, `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens`. Errors set the span status and `error.type`.
- **Fallbacks:** when a chat falls back to another model, the span gets a `node_llm.fallback` event with the models and providers involved, and `gen_ai.provider.name` names the provider that answered.
- **Privacy:** spans never include prompts, responses or tool arguments.

Spans go nowhere until your app registers an OpenTelemetry SDK and exporter.

---

## Global Middlewares <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.10.0+</span>

You can also register middlewares at the global level when creating the LLM instance. These will be applied to **every** chat, embedding, or image generation call made from that instance.

```typescript
import { createLLM, UsageLoggerMiddleware } from "@node-llm/core";

const llm = createLLM({
  provider: "openai",
  middlewares: [new UsageLoggerMiddleware()]
});

// This chat will automatically use the global UsageLoggerMiddleware
const chat = llm.chat("gpt-6.2-sol");
```

---

## Integration with @node-llm/orm

When using the ORM, you can pass middlewares directly to the `createChat` call. They will be applied to the underlying chat instance but will NOT be persisted to the database.

```typescript
import { createChat } from "@node-llm/orm/prisma";

const chat = await createChat(prisma, llm, {
  model: "gpt-6.2-sol",
  middlewares: [new UsageLoggerMiddleware()]
});
```
