---
layout: default
title: Error Handling
parent: Advanced
nav_order: 3
description: Build resilient AI applications with NodeLLM's descriptive error hierarchy and unified error reporting across all providers.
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
NodeLLM provides a descriptive exception hierarchy to help you handle failures gracefully. All errors inherit from the base `LLMError` class.

## Error Hierarchy

All errors raised by NodeLLM inherit from `LLMError`. Specific errors map to HTTP status codes or library-specific issues:

```
LLMError                        # Base error class
├── APIError                    # Base for all provider API issues
│   ├── BadRequestError         # 400: Invalid request parameters
│   │   └── ContextWindowExceededError # 400: Prompt/output exceeds token limits
│   ├── UnauthorizedError       # 401: Invalid or missing API key
│   ├── PaymentRequiredError    # 402: Billing issues
│   ├── ForbiddenError          # 403: Permission denied
│   ├── RateLimitError          # 429: Rate limit exceeded
│   │   └── InsufficientQuotaError     # 429: Out of credits or monthly quota
│   ├── ServerError             # 500+: Provider server error
│   │   └── ServiceUnavailableError  # 502/503/529: Overloaded
│   └── AuthenticationError     # 401/403 (deprecated, use specific classes)
├── NetworkError                # Provider unreachable: connection failed, refused or reset (has `host`, `cause`)
├── ConfigurationError          # Missing API key or invalid config
├── NotFoundError               # Model or provider not found
│   └── InvalidModelError       # 404: Requested model ID is unknown
├── CapabilityError             # Model doesn't support feature (e.g. vision)
├── ToolError                   # Tool execution failed (has `fatal` property)
├── ToolCallLimitError          # Model still calling tools after `maxToolCalls` rounds (has `limit`, `usage`)
├── ProviderNotConfiguredError  # No provider set
├── UnsupportedFeatureError     # Provider doesn't support feature
└── ModelCapabilityError        # Model doesn't support capability
```

---

## Basic Error Handling

Catch the base `LLMError` for generic handling:

```typescript
import { LLMError, ConfigurationError } from "@node-llm/core";

try {
  const response = await chat.ask("Hello");
} catch (error) {
  if (error instanceof ConfigurationError) {
    console.error("Check your API key configuration");
  } else if (error instanceof LLMError) {
    console.error("AI error:", error.message);
  } else {
    throw error;
  }
}
```

---

## Handling Specific Errors

For granular control, catch specific error classes:

```typescript
import {
  UnauthorizedError,
  PaymentRequiredError,
  ForbiddenError,
  RateLimitError,
  ServerError,
  CapabilityError
} from "@node-llm/core";

try {
  await chat.ask("Analyze this image", { files: ["image.png"] });
} catch (error) {
  if (error instanceof UnauthorizedError) {
    console.error("Invalid API key. Check your configuration.");
  } else if (error instanceof PaymentRequiredError) {
    console.error("Billing issue. Check your provider account.");
  } else if (error instanceof ForbiddenError) {
    console.error("Permission denied. Check API key scopes.");
  } else if (error instanceof RateLimitError) {
    console.warn("Rate limited. Waiting before retry...");
    await sleep(5000);
  } else if (error instanceof CapabilityError) {
    console.error("This model doesn't support images. Try gpt-5.");
  } else if (error instanceof ServerError) {
    console.error("Provider is having issues. Try again later.");
  } else {
    throw error;
  }
}
```

---

## Accessing Response Details

`APIError` instances contain details about the failed request:

```typescript
import { APIError } from "@node-llm/core";

try {
  await chat.ask("Something that fails");
} catch (error) {
  if (error instanceof APIError) {
    console.log(`Status: ${error.status}`);       // e.g. 429
    console.log(`Provider: ${error.provider}`);   // e.g. "openai"
    console.log(`Model: ${error.model}`);         // e.g. "gpt-5"
    console.log(`Body:`, error.body);             // Raw error response
  }
}
```

---

## Error Handling During Streaming

When streaming, errors can occur after some chunks have been received. NodeLLM will throw after the stream ends or is interrupted:

```typescript
let accumulated = "";

try {
  for await (const chunk of chat.stream("Tell me a long story")) {
    accumulated += chunk.content || "";
    process.stdout.write(chunk.content || "");
  }
} catch (error) {
  console.error("\nStream failed:", error.message);
  console.log("Partial content received:", accumulated);
}
```

Your loop will process chunks received before the error. Always handle partial content when streaming.

---

## Handling Errors Within Tools

When building tools, decide how errors should surface:

### Return Error to LLM (Recoverable)

If the LLM might fix the issue (e.g., bad parameters), return an error object:

```typescript
import { Tool, z } from "@node-llm/core";

class WeatherTool extends Tool<{ location: string }> {
  name = "get_weather";
  description = "Get the current weather for a city";
  schema = z.object({ location: z.string() });

  async execute({ location }: { location: string }) {
    if (!location) {
      return { error: "Location is required. Please provide a city name." };
    }
    // ... call API
  }
}
```

### Throw Error (Fatal)

If the error is unrecoverable, throw it to stop the agent loop:

```typescript
import { Tool, ToolError, z } from "@node-llm/core";

class DatabaseTool extends Tool<{ query: string }> {
  name = "database";
  description = "Run a read-only query";
  schema = z.object({ query: z.string() });

  async execute({ query }: { query: string }) {
    if (query.includes("DROP")) {
      throw new ToolError("Dangerous query blocked", "database", true);
    }
    // ...
  }
}
```

See [Tool Error Handling](../core-features/tools.html#error-handling--flow-control) for more patterns.

---

## Automatic Retries

NodeLLM automatically retries transient errors:

- **Retried**: `RateLimitError` (429), `ServerError` (500+, including its subclass `ServiceUnavailableError`) and `NetworkError` (the provider couldn't be reached, such as `fetch failed` with `ECONNRESET`)
- **Not retried**: `InsufficientQuotaError` (429 for an account out of credit: waiting won't help), `BadRequestError` (400), `ContextWindowExceededError`, `UnauthorizedError` (401), `ForbiddenError` (403), timeouts and cancellations

`NetworkError` names the `host` that couldn't be reached, and its `cause` is the error `fetch()` threw. Its message says why, such as `Could not reach api.anthropic.com: fetch failed (ECONNRESET)`.

> **Why not retry on Context Window Overflows?**
> A `ContextWindowExceededError` (400) is considered a client-side logic error. Retrying with the same payload would consistently fail. By identifying this specific error, developers can implement smarter recovery logic, such as trimming chat history or summarizing previous turns before retrying manually.

Configure retry behavior:

```typescript
const llm = createLLM({
  provider: "openai",
  maxRetries: 2  // Default: 2 (2 retries after the initial attempt)
});
```

---

## Model Fallbacks <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.20.0+</span>

Use `withFallbacks` to try other models when the chat's model keeps failing. A string is a model on the same provider. `{ model, provider }` switches provider.

```ts
const chat = llm
  .chat("gpt-5")
  .withFallbacks("gpt-5-mini", { model: "claude-haiku-4-5", provider: "anthropic" });

const reply = await chat.ask("Summarize this ticket");
console.log(reply.model, reply.provider); // the model that answered
```

- **When it falls back:** after the automatic retries, on a `RateLimitError` (including `InsufficientQuotaError`), a `ServerError` or a network failure. Bad requests, authentication errors and cancellations are thrown straight away.
- **Order:** fallbacks are tried in order. If every one fails, the last error is thrown.
- **Per request:** each request starts on the chat's own model again. In a tool loop, each step can fall back on its own.
- **Streaming:** a stream falls back only if it fails before its first chunk. After that, the error is thrown, since you have already shown part of an answer.
- **Settings (v1.21.0+):** a fallback model gets the chat's settings, minus any it doesn't take. Temperature, thinking, prompt caching, a forced tool choice and a predicted output are left out for a model that doesn't support them, so the fallback doesn't fail with a bad request.
- **Providers:** a fallback provider uses the same configuration (API keys, base URLs) as the `llm` instance the chat came from. A fallback whose provider is not configured is skipped.

To log or count fallbacks, use `onFallback`:

```ts
chat.onFallback(({ error, from, to, attempt }) => {
  logger.warn(`Fallback ${attempt}: ${from.model} -> ${to.provider}/${to.model}`, error);
});
```

Pick fallback models that support what the request needs, such as tools, vision or structured output.

## Dropping Unsupported Parameters <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.25.0+</span>

Some models reject a parameter others take, for example a reasoning model that only takes the default `temperature`. OpenAI's rejection now throws `UnsupportedParameterError`, with `parameter` naming what was rejected. It is a `BadRequestError`, with the same name, message and status as before, so existing error handling still matches.

Opt in, and the chat sends the request again without that parameter instead of failing:

```ts
const chat = NodeLLM.chat("o3")
  .withTemperature(0.2)
  .withDropUnsupported()
  .withFallbacks("gpt-4.1-mini");
```

- Each model, fallbacks included, drops parameters on its own, so `gpt-4.1-mini` above still gets the temperature.
- Up to five parameters are dropped per request, one per rejection.
- A parameter set with `withParams()` is dropped the same way.
- It works for `ask()` and `stream()`. Agents take `static dropUnsupported = true`.
- Other providers' rejections stay `BadRequestError` and fail as before.

```ts
import { UnsupportedParameterError } from "@node-llm/core";

try {
  await chat.ask("Hi");
} catch (error) {
  if (error instanceof UnsupportedParameterError) console.log(error.parameter); // "temperature"
}
```

---

## Debugging

Enable debug logging to see detailed request/response information:

```bash
export NODELLM_DEBUG=true
```

This logs API calls, headers, and responses (with sensitive data filtered).

---

## Best Practices

1. **Be Specific**: Catch specific error classes for tailored recovery logic.

2. **Log Context**: Include model, provider, and (safe) input data in logs.

3. **User Feedback**: Show friendly messages, not raw API errors.

4. **Fallbacks**: Consider trying a different model or returning cached data.

5. **Monitor**: Track error frequency in production to identify patterns.

---

## Next Steps

- [Tool Calling](../core-features/tools.html) — Build tools with proper error handling
- [Streaming](../core-features/streaming.html) — Handle streaming responses
- [Security](security.html) — Protect your application with rate limits and guards
