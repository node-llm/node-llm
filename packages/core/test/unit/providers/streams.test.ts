import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Chat } from "../../../src/chat/Chat.js";
import { defineTool } from "../../../src/chat/Tool.js";
import {
  APIError,
  BadRequestError,
  CostLimitError,
  RateLimitError,
  ServerError,
  ServiceUnavailableError
} from "../../../src/errors/index.js";
import { AnthropicProvider } from "../../../src/providers/anthropic/AnthropicProvider.js";
import { BedrockProvider } from "../../../src/providers/bedrock/BedrockProvider.js";
import { DeepSeekProvider } from "../../../src/providers/deepseek/DeepSeekProvider.js";
import { GeminiProvider } from "../../../src/providers/gemini/GeminiProvider.js";
import { MistralProvider } from "../../../src/providers/mistral/MistralProvider.js";
import { OllamaProvider } from "../../../src/providers/ollama/OllamaProvider.js";
import { OpenAIProvider } from "../../../src/providers/openai/OpenAIProvider.js";
import { OpenRouterProvider } from "../../../src/providers/openrouter/OpenRouterProvider.js";
import { ChatChunk, Provider } from "../../../src/providers/Provider.js";
import { XAIProvider } from "../../../src/providers/xai/XAIProvider.js";

const encoder = new TextEncoder();

function body(parts: Uint8Array[]): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const part of parts) controller.enqueue(part);
        controller.close();
      }
    })
  );
}

const event = (data: unknown) =>
  `data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`;
const sse = (...events: unknown[]) => body([encoder.encode(events.map(event).join(""))]);
const raw = (text: string) => body([encoder.encode(text)]);

function stub(...responses: Response[]) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => responses.shift()!);
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

async function collect(provider: Provider, model: string) {
  const chunks: ChatChunk[] = [];
  const request = { model, messages: [{ role: "user" as const, content: "Hi" }] };
  for await (const chunk of provider.stream!(request)) chunks.push(chunk);
  return {
    chunks,
    text: chunks.map((c) => c.content).join(""),
    thinking: chunks.map((c) => c.thinking?.text ?? "").join(""),
    signature: chunks.find((c) => c.thinking?.signature)?.thinking?.signature,
    // A chat keeps the tool calls of the last chunk that has any.
    calls: chunks
      .filter((c) => c.tool_calls)
      .at(-1)
      ?.tool_calls?.map((c) => [c.id, c.function.name, c.function.arguments]),
    finish: chunks.filter((c) => c.finish_reason).at(-1)?.finish_reason,
    usage: chunks.filter((c) => c.usage).at(-1)?.usage
  };
}

afterEach(() => vi.unstubAllGlobals());

const apiKey = "k";
const delta = (delta: object, more: object = {}) => ({ choices: [{ index: 0, delta, ...more }] });
const callDelta = (id: string, args: string, more: object = {}) => ({
  id,
  function: { name: "look", arguments: args },
  ...more
});

const chatCompletions: Array<[string, () => Provider, string]> = [
  ["OpenAI", () => new OpenAIProvider({ apiKey }), "gpt-4o"],
  ["OpenRouter", () => new OpenRouterProvider({ apiKey }), "openai/gpt-4o"],
  ["Ollama", () => new OllamaProvider(), "llama3"],
  ["DeepSeek", () => new DeepSeekProvider({ apiKey }), "deepseek-chat"],
  ["xAI", () => new XAIProvider({ apiKey }), "grok-4"],
  ["Mistral", () => new MistralProvider({ apiKey }), "mistral-large-latest"]
];

describe.each(chatCompletions)("%s streams", (_name, make, model) => {
  it("keep the tool calls when the stream ends without [DONE]", async () => {
    stub(sse(delta({ tool_calls: [callDelta("a", '{"x":1}', { index: 0 })] })));
    expect((await collect(make(), model)).calls).toEqual([["a", "look", '{"x":1}']]);
  });

  it("keep a last event that has no blank line after it", async () => {
    stub(
      raw(`${event(delta({ content: "Hel" }))}data: ${JSON.stringify(delta({ content: "lo" }))}`)
    );
    expect((await collect(make(), model)).text).toBe("Hello");
  });

  it("read events with no space after `data:`", async () => {
    stub(raw(`data:${JSON.stringify(delta({ content: "Hello" }))}\n\ndata:[DONE]\n\n`));
    expect((await collect(make(), model)).text).toBe("Hello");
  });

  it("read a last chunk with the tool calls, the finish reason and the usage", async () => {
    stub(
      sse(
        {
          ...delta(
            { content: "", tool_calls: [callDelta("a", '{"x":1}', { index: 0 })] },
            { finish_reason: "tool_calls" }
          ),
          usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 }
        },
        "[DONE]"
      )
    );
    const answer = await collect(make(), model);
    expect(answer.calls).toEqual([["a", "look", '{"x":1}']]);
    expect(answer.finish).toBe("tool_calls");
    expect(answer.usage).toMatchObject({ input_tokens: 3, output_tokens: 4, total_tokens: 7 });
  });

  it("tell apart calls numbered alike, or not at all", async () => {
    for (const more of [{ index: 0 }, {}]) {
      stub(
        sse(
          delta({ tool_calls: [callDelta("a", '{"x":1}', more)] }),
          delta({ tool_calls: [callDelta("b", '{"x":2}', more)] })
        )
      );
      expect((await collect(make(), model)).calls).toEqual([
        ["a", "look", '{"x":1}'],
        ["b", "look", '{"x":2}']
      ]);
    }
  });

  it("join arguments sent in pieces, and give a call without any an empty object", async () => {
    stub(
      sse(
        delta({ tool_calls: [callDelta("a", '{"x"', { index: 0 })] }),
        delta({ tool_calls: [{ index: 0, function: { arguments: ":1}" } }] }),
        delta({ tool_calls: [callDelta("b", "", { index: 1 })] })
      )
    );
    expect((await collect(make(), model)).calls).toEqual([
      ["a", "look", '{"x":1}'],
      ["b", "look", "{}"]
    ]);
  });

  it("report an error in the stream as the error the request would have had", async () => {
    stub(sse({ error: { message: "Slow down", code: 429 } }));
    const limited = await collect(make(), model).catch((e) => e);
    expect(limited).toBeInstanceOf(RateLimitError);
    expect(limited.message).toContain("Slow down");

    stub(sse({ error: { message: "It broke", type: "server_error" } }));
    await expect(collect(make(), model)).rejects.toThrow(ServerError);

    stub(sse({ error: { message: "Something odd" } }));
    const unknown = await collect(make(), model).catch((e) => e);
    expect(unknown).toBeInstanceOf(APIError);
    expect(unknown.message).toBe("Something odd");
  });
});

describe("thinking in streams", () => {
  it.each([
    ["OpenRouter", () => new OpenRouterProvider({ apiKey }), "deepseek/deepseek-r1", "reasoning"],
    ["Ollama", () => new OllamaProvider(), "qwen3", "reasoning"],
    ["xAI", () => new XAIProvider({ apiKey }), "grok-3-mini", "reasoning_content"],
    ["DeepSeek", () => new DeepSeekProvider({ apiKey }), "deepseek-reasoner", "reasoning_content"]
  ] as Array<[string, () => Provider, string, string]>)("%s", async (_n, make, model, field) => {
    stub(sse(delta({ [field]: "Hmm. " }), delta({ content: "Yes" }), "[DONE]"));
    expect(await collect(make(), model)).toMatchObject({ text: "Yes", thinking: "Hmm. " });
  });

  it("Mistral sends it as parts of the content", async () => {
    stub(
      sse(
        delta({ content: [{ type: "thinking", thinking: [{ type: "text", text: "Hmm. " }] }] }),
        delta({ content: [{ type: "text", text: "Yes" }] }),
        "[DONE]"
      )
    );
    const answer = await collect(new MistralProvider({ apiKey }), "magistral-medium-latest");
    expect(answer).toMatchObject({ text: "Yes", thinking: "Hmm. " });
  });

  it("each chunk reaches the reader once", async () => {
    stub(sse(delta({ reasoning_content: "Hmm. ", content: "Yes" }), "[DONE]"));
    const chat = new Chat(new DeepSeekProvider({ apiKey }), "deepseek-reasoner");
    const chunks: ChatChunk[] = [];
    for await (const chunk of chat.stream("Hi")) chunks.push(chunk);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ content: "Yes", reasoning: "Hmm. " });
  });
});

describe("OpenAI Responses streams", () => {
  it("report a rate limit as one", async () => {
    const provider = new OpenAIProvider({ apiKey });
    const request = {
      model: "gpt-5",
      messages: [{ role: "user" as const, content: "Hi" }],
      webSearch: {}
    };
    const read = async () => {
      for await (const _ of provider.stream(request));
    };
    stub(
      sse({
        type: "response.failed",
        response: { error: { code: "rate_limit_exceeded", message: "Slow down" } }
      })
    );
    await expect(read()).rejects.toThrow(RateLimitError);
    stub(sse({ type: "error", code: "server_error", message: "It broke" }));
    await expect(read()).rejects.toThrow(ServerError);
  });
});

describe("Anthropic streams", () => {
  it("report an overload as one, so a fallback can answer", async () => {
    const overloaded = { type: "overloaded_error", message: "Overloaded" };
    stub(
      sse({ type: "error", error: overloaded }),
      sse(
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } }
      )
    );
    const provider = new AnthropicProvider({ apiKey });
    await expect(collect(provider, "claude-opus-5-6")).rejects.toThrow(ServiceUnavailableError);

    stub(
      sse({ type: "error", error: overloaded }),
      sse(
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hi" } }
      )
    );
    const chat = new Chat(provider, "claude-opus-5-6", { fallbacks: ["claude-sonnet-5-6"] });
    let text = "";
    for await (const chunk of chat.stream("Hi")) text += chunk.content;
    expect(text).toBe("Hi");
  });
});

describe("Gemini streams", () => {
  const provider = new GeminiProvider({ apiKey });
  const text = (value: string) => ({ candidates: [{ content: { parts: [{ text: value }] } }] });

  it("count thinking as output, once, although every chunk has the count so far", async () => {
    stub(
      sse(
        { ...text("Hel"), usageMetadata: { promptTokenCount: 10, totalTokenCount: 10 } },
        {
          ...text("lo"),
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            thoughtsTokenCount: 20,
            totalTokenCount: 35
          }
        }
      )
    );
    const answer = await collect(provider, "gemini-2.5-flash");
    expect(answer.text).toBe("Hello");
    expect(answer.chunks.filter((c) => c.usage)).toHaveLength(1);
    expect(answer.usage).toMatchObject({
      input_tokens: 10,
      output_tokens: 25,
      reasoning_tokens: 20,
      total_tokens: 35
    });
  });

  const look = defineTool({
    name: "look",
    description: "Looks",
    schema: z.object({}),
    execute: async () => "seen"
  });

  it("stop a chat at its cost limit", async () => {
    stub(
      sse(
        { ...text("Let me look"), usageMetadata: { promptTokenCount: 10, totalTokenCount: 10 } },
        {
          candidates: [{ content: { parts: [{ functionCall: { name: "look", args: {} } }] } }],
          usageMetadata: {
            promptTokenCount: 1_000_000,
            candidatesTokenCount: 5,
            totalTokenCount: 1_000_005
          }
        }
      )
    );
    const chat = new Chat(provider, "gemini-2.5-flash", { maxCost: 0.01 }).withTool(look);
    const error = await chat
      .stream("Hi")
      .toArray()
      .catch((e) => e);
    expect(error).toBeInstanceOf(CostLimitError);
    expect(error.usage).toMatchObject({ input_tokens: 1_000_000, output_tokens: 5 });
  });

  it("report an error in the stream", async () => {
    stub(sse({ error: { code: 503, message: "Overloaded", status: "UNAVAILABLE" } }));
    await expect(collect(provider, "gemini-2.5-flash")).rejects.toThrow(ServiceUnavailableError);
  });

  it("read events that are one line each", async () => {
    stub(raw(`data: ${JSON.stringify(text("Hel"))}\ndata: ${JSON.stringify(text("lo"))}`));
    expect((await collect(provider, "gemini-2.5-flash")).text).toBe("Hello");
  });
});

describe("Bedrock streams", () => {
  const provider = new BedrockProvider({ region: "us-east-1", apiKey });
  const model = "anthropic.claude-3-7-sonnet-20250219-v1:0";

  /** A message as AWS frames it: its name in the headers, its fields bare in the payload. */
  function frame(headers: Record<string, string>, payload: unknown): Uint8Array {
    const head = Object.entries(headers).flatMap(([name, value]) => [
      name.length,
      ...encoder.encode(name),
      7,
      value.length >> 8,
      value.length & 255,
      ...encoder.encode(value)
    ]);
    const data = encoder.encode(JSON.stringify(payload));
    const bytes = new Uint8Array(16 + head.length + data.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, bytes.length);
    view.setUint32(4, head.length);
    bytes.set(head, 12);
    bytes.set(data, 12 + head.length);
    return bytes;
  }
  const named = (name: string, payload: unknown) =>
    frame(
      { ":event-type": name, ":content-type": "application/json", ":message-type": "event" },
      payload
    );
  const toolCall = (index: number, id: string, input: string) => [
    named("contentBlockStart", {
      contentBlockIndex: index,
      start: { toolUse: { toolUseId: id, name: "look" } }
    }),
    named("contentBlockDelta", { contentBlockIndex: index, delta: { toolUse: { input } } }),
    named("contentBlockStop", { contentBlockIndex: index })
  ];
  const usage = { inputTokens: 3, outputTokens: 4, totalTokens: 7 };

  const events = [
    named("messageStart", { role: "assistant" }),
    named("contentBlockDelta", {
      contentBlockIndex: 0,
      delta: { reasoningContent: { text: "Hmm. " } }
    }),
    named("contentBlockDelta", {
      contentBlockIndex: 0,
      delta: { reasoningContent: { signature: "sig" } }
    }),
    named("contentBlockStop", { contentBlockIndex: 0 }),
    named("contentBlockDelta", { contentBlockIndex: 1, delta: { text: "Looking" } }),
    named("contentBlockStop", { contentBlockIndex: 1 }),
    ...toolCall(2, "a", '{"x":1}'),
    ...toolCall(3, "b", ""),
    named("messageStop", { stopReason: "tool_use" }),
    named("metadata", { usage, metrics: { latencyMs: 1 } })
  ];
  const expected = {
    text: "Looking",
    thinking: "Hmm. ",
    signature: "sig",
    calls: [
      ["a", "look", '{"x":1}'],
      ["b", "look", "{}"]
    ],
    finish: "tool_use",
    usage: { input_tokens: 3, output_tokens: 4, total_tokens: 7 }
  };

  it("read text, thinking, every tool call, the finish reason and the usage", async () => {
    stub(body(events));
    expect(await collect(provider, model)).toMatchObject(expected);
  });

  it("read messages split anywhere", async () => {
    const all = Buffer.concat(events);
    const parts: Uint8Array[] = [];
    for (let at = 0; at < all.length; at += 7) parts.push(new Uint8Array(all.subarray(at, at + 7)));
    stub(body(parts));
    expect(await collect(provider, model)).toMatchObject(expected);
  });

  it("preserve every delta when a batch ends partway through a larger frame", async () => {
    const delta = (text: string) => named("contentBlockDelta", { delta: { text } });
    const texts = ["早", "🙂".repeat(4096), ...Array.from({ length: 128 }, (_, n) => String(n))];
    const frames = texts.map(delta);
    const large = frames[1]!;
    const parts = [Buffer.concat([frames[0]!, large.subarray(0, 7)])];
    for (let at = 7; at < large.length - 1; at += 53) {
      parts.push(Buffer.from(large.subarray(at, Math.min(at + 53, large.length - 1))));
    }
    parts.push(Buffer.concat([large.subarray(-1), ...frames.slice(2)]));
    stub(body(parts));
    expect((await collect(provider, model)).chunks.map((chunk) => chunk.content)).toEqual(texts);
  });

  it("reject an invalid length after a valid frame in the same read", async () => {
    const invalid = new Uint8Array(12);
    new DataView(invalid.buffer).setUint32(0, 15); // Less than a frame, even without headers.
    stub(body([Buffer.concat([events[0]!, invalid])]));
    await expect(collect(provider, model)).rejects.toThrow("impossible lengths");
  });

  it("report an exception in the stream", async () => {
    const exception = (name: string) =>
      body([
        events[0]!,
        frame({ ":exception-type": name, ":message-type": "exception" }, { message: "Sorry" })
      ]);
    stub(exception("throttlingException"));
    await expect(collect(provider, model)).rejects.toThrow(RateLimitError);
    stub(exception("serviceUnavailableException"));
    await expect(collect(provider, model)).rejects.toThrow(ServiceUnavailableError);
    stub(exception("validationException"));
    await expect(collect(provider, model)).rejects.toThrow(BadRequestError);
    stub(exception("modelStreamErrorException"));
    await expect(collect(provider, model)).rejects.toThrow("Sorry");
  });

  it("end quietly when aborted, and stop the request when the reader leaves", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        signal = init.signal!;
        return body(events);
      })
    );
    const request = { model, messages: [{ role: "user" as const, content: "Hi" }] };
    for await (const _ of provider.stream(request)) break;
    expect(signal?.aborted).toBe(true);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("Aborted", "AbortError");
      })
    );
    expect((await collect(provider, model)).chunks).toEqual([]);
  });

  it("read thinking in a whole answer, and leave it out of later requests", async () => {
    const answer = {
      output: {
        message: {
          role: "assistant",
          content: [
            { reasoningContent: { reasoningText: { text: "Hmm. ", signature: "sig" } } },
            { text: "Yes" }
          ]
        }
      },
      stopReason: "end_turn",
      usage
    };
    const fetch = stub(Response.json(answer));
    const response = await provider.chat({
      model,
      messages: [
        { role: "user", content: "Hi" },
        { role: "assistant", content: "Hello", reasoning: "Hmm" },
        { role: "user", content: "So?" }
      ]
    });
    expect(response.thinking).toEqual({ text: "Hmm. ", signature: "sig" });
    expect(JSON.parse(String(fetch.mock.calls[0]![1].body)).messages[1].content).toEqual([
      { text: "Hello" }
    ]);
  });
});
