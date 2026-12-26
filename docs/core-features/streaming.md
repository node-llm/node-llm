---
layout: default
title: Stream Responses
nav_order: 2
parent: Core Features
description: Implement real-time user experiences with low-latency responses using standard AsyncIterators and seamless tool execution loops.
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

For real-time interactions, `NodeLLM` supports streaming responses via standard JavaScript `AsyncIterator`s. This allows you to display text to the user as it's being generated, reducing perceived latency.

---

## Basic Streaming

Use the `stream()` method on a chat instance to get an iterator.

```ts
const chat = NodeLLM.chat("gpt-6.2-sol");

process.stdout.write("Assistant: ");

for await (const chunk of chat.stream("Write a haiku about code.")) {
  // Most chunks contain content
  if (chunk.content) {
    process.stdout.write(chunk.content);
  }
}
// => Code flows like water
//    Logic builds a new world now
//    Bugs swim in the stream
```

---

## Understanding Chunks

Each chunk passed to your loop contains partial information about the response.

- `content`: The new text. Empty on chunks that carry something else.
- `thinking`: (Optional) New thinking text, in `thinking.text`, from models that return it.
- `tool_calls`: (Optional) The tools the model is calling.
- `usage`: (Optional) Token usage. Usually on the last chunk only.
- `finish_reason`: (Optional) Why the model stopped.
- `citations`, `webSources`: (Optional) What a [web search](web-search.md) answer cites and found.

```ts
for await (const chunk of chat.stream("Hello")) {
  console.log(chunk);
  // { content: "He" }
  // { content: "llo" }
  // { content: "", usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 } }
}
```

---

## Streaming with Tools <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.2.0+</span>
{: #streaming-with-tools }

When a model calls a tool during a stream, `NodeLLM`:

1. **Executes the tool** with the provided arguments
2. **Adds the result** to the conversation history
3. **Continues streaming** the model's final response

Your loop stays the same.

```ts
class WeatherTool extends Tool {
  name = "get_weather";
  description = "Get current weather";
  schema = z.object({
    location: z.string().describe("The city e.g. Paris")
  });

  async execute({ location }: { location: string }) {
    return { location, temp: 22, condition: "sunny" };
  }
}

const chat = NodeLLM.chat("gpt-6.2-sol").withTool(WeatherTool);

// Tool is automatically executed during streaming!
for await (const chunk of chat.stream("What's the weather in Paris?")) {
  process.stdout.write(chunk.content || "");
}
// Output: "The weather in Paris is currently 22°C and sunny."
```

### Tool Events in Streaming

You can also listen to tool execution events:

```ts
const chat = NodeLLM.chat("gpt-6.2-sol")
  .withTool(WeatherTool)
  .onToolCallStart((call) => {
    console.log(`\n[Tool Called: ${call.function.name}]`);
  })
  .onToolCallEnd((call, result) => {
    console.log(`[Tool Result: ${JSON.stringify(result)}]\n`);
  });

for await (const chunk of chat.stream("Weather in Tokyo?")) {
  process.stdout.write(chunk.content || "");
}
```

`onToolCall` and `onToolResult` are older names for these hooks. They still work.

**Supported Providers:** OpenAI, Anthropic, Gemini, Vertex AI, DeepSeek, Mistral, Bedrock, xAI, Ollama, OpenRouter, Azure AI Foundry

---

## Multimodal & Structured Streaming <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.2.0+</span>

`chat.stream()` takes the same options as `chat.ask()`.

### Multimodal Streaming

Pass images, audio, or documents just like you would with a standard request.

```ts
const chat = NodeLLM.chat("gpt-6.2-sol");

for await (const chunk of chat.stream("What's in this image?", {
  images: ["./analysis.png"]
})) {
  process.stdout.write(chunk.content || "");
}
```

### Structured Streaming (JSON)

With a schema, the text streams as JSON. The chunks are parts of one JSON document, so parse and check it once the stream has ended:

```ts
const personSchema = z.object({
  name: z.string(),
  hobbies: z.array(z.string())
});

let json = "";
for await (const chunk of chat.withSchema(personSchema).stream("Generate a person profile")) {
  json += chunk.content || "";
}

const person = personSchema.parse(JSON.parse(json));
```

---

## Error Handling

Stream interruptions (network failure, rate limits) will throw an error within the `for await` loop. Always wrap in a `try/catch` block.

```ts
try {
  for await (const chunk of chat.stream("Generate a long story...")) {
    process.stdout.write(chunk.content || "");
  }
} catch (error) {
  console.error("\n[Stream Error]", error instanceof Error ? error.message : error);
}
```

---

## Streaming from an Express route

Run `npm install express @node-llm/core` and set your provider and API key as described in [Configuration](/getting-started/configuration). Save this as `server.mjs` to stream Server-Sent Events (SSE):

```js
import express from "express";
import { NodeLLM } from "@node-llm/core";

const app = express();
app.use(express.json());
app.post("/chat", async (req, res) => {
  const message = req.body?.message;
  if (typeof message !== "string" || !message.trim()) {
    return res.status(400).json({ error: "Send a non-empty message" });
  }
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });
  const stream = NodeLLM.chat().stream(message);
  res.on("close", () => stream.abort());
  try {
    for await (const chunk of stream) {
      if (chunk.content) res.write(`data: ${JSON.stringify({ text: chunk.content })}\n\n`);
    }
    if (!res.destroyed) res.write("event: done\ndata: {}\n\n");
  } catch (error) {
    if (!res.destroyed) {
      res.write(`event: error\ndata: ${JSON.stringify({ error: String(error) })}\n\n`);
    }
  } finally {
    if (!res.destroyed) res.end();
  }
});
app.listen(3000);
```

Run `node server.mjs`, then try `curl -N -X POST localhost:3000/chat -H 'Content-Type: application/json' -d '{"message":"Hello"}'`. The response's `close` event calls `stream.abort()`, so generation stops when the client disconnects.

### Streaming from a Fastify route

Tested with Fastify 5.12.8. With Ollama running locally, run `ollama pull llama3.2:1b` and install
`fastify` and `@node-llm/core` in your app. Save the example as `server.mjs`
and run `node server.mjs`. Set `NODELLM_MODEL` to use another local model
you've pulled. Each SSE frame contains a JSON object, so generated line breaks
do not split the frame.

```js
import Fastify from "fastify";
import { createLLM } from "@node-llm/core";
const app = Fastify();
const llm = createLLM({ provider: "ollama" });

app.get("/chat", async (req, reply) => {
  const controller = new AbortController();
  const res = reply.hijack().raw;
  const stream = llm.chat(process.env.NODELLM_MODEL ?? "llama3.2:1b")
    .stream(req.query.q ?? "Say hello", { signal: controller.signal });
  res.once("close", () => {
    if (res.writableEnded) return;
    controller.abort();
    stream.abort();
  });
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" }).flushHeaders();
  try {
    for await (const chunk of stream) {
      if (controller.signal.aborted) break;
      if (chunk.content) res.write(`data: ${JSON.stringify({ text: chunk.content })}\n\n`);
    }
  } catch {
    if (!controller.signal.aborted) res.write('event: error\ndata: {"message":"Model stream failed"}\n\n');
  } finally {
    if (!res.destroyed) res.end();
  }
});
await app.listen({ host: "127.0.0.1", port: 3000 });
```

Try it with `curl -N 'http://127.0.0.1:3000/chat?q=Hello'`. Closing the
connection calls `stream.abort()` to cancel the model request.
