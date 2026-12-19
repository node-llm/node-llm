import { ChatStream } from "../../../src/chat/ChatStream.js";
import { FakeStreamingProvider } from "../../fake-streaming-provider.js";
import { expect, it, vi } from "vitest";

it("streams tokens and stores final assistant message", async () => {
  const handler = new ChatStream(new FakeStreamingProvider(), "test");
  const stream = handler.create("Hi");

  let result = "";

  for await (const chunk of stream) {
    result += chunk.content;
  }

  expect(result).toBe("Hello world");
  expect(String(handler.history.at(-1)?.content)).toBe("Hello world");
});

it("links the caller's signal to the provider request", async () => {
  const caller = new AbortController();
  let seen: AbortSignal | undefined;
  const provider = new FakeStreamingProvider();
  provider.stream = async function* (request: { signal?: AbortSignal }) {
    seen = request.signal;
    yield { content: "Hello " };
    caller.abort();
    yield { content: "world" };
  } as never;

  const handler = new ChatStream(provider, "test");
  for await (const _ of handler.create("Hi", { signal: caller.signal })) {
    // consume
  }

  expect(seen?.aborted).toBe(true);
});

it("stops an already aborted stream before any request is sent", async () => {
  const caller = new AbortController();
  caller.abort();
  let seen: AbortSignal | undefined;
  const provider = new FakeStreamingProvider();
  provider.stream = async function* (request: { signal?: AbortSignal }) {
    seen = request.signal;
    yield { content: "Hello" };
  } as never;

  const handler = new ChatStream(provider, "test");
  for await (const _ of handler.create("Hi", { signal: caller.signal })) {
    // consume
  }

  expect(seen?.aborted).toBe(true);
});

it("runs no tools after the caller aborts mid-turn", async () => {
  const caller = new AbortController();
  const execute = vi.fn().mockResolvedValue("ok");
  let calls = 0;
  const provider = new FakeStreamingProvider();
  provider.stream = async function* () {
    calls++;
    yield {
      content: "",
      tool_calls: [{ id: "t1", type: "function", function: { name: "lookup", arguments: "{}" } }]
    };
    caller.abort();
  } as never;

  const handler = new ChatStream(provider, "test", {
    tools: [
      {
        type: "function",
        function: {
          name: "lookup",
          description: "x",
          parameters: { type: "object", properties: {} }
        },
        handler: execute
      }
    ]
  } as never);
  for await (const _ of handler.create("Hi", { signal: caller.signal })) {
    // consume
  }

  expect(execute).not.toHaveBeenCalled();
  expect(calls).toBe(1);
});
