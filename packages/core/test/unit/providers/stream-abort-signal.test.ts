import { describe, it, expect, vi, beforeEach, Mock } from "vitest";
import { ChatRequest, ChatChunk } from "../../../src/providers/Provider.js";
import { AnthropicStreaming } from "../../../src/providers/anthropic/Streaming.js";
import { BedrockStreaming } from "../../../src/providers/bedrock/Streaming.js";
import { DeepSeekStreaming } from "../../../src/providers/deepseek/Streaming.js";
import { GeminiStreaming } from "../../../src/providers/gemini/Streaming.js";
import { MistralStreaming } from "../../../src/providers/mistral/Streaming.js";
import { OpenAIStreaming } from "../../../src/providers/openai/Streaming.js";
import { XAIStreaming } from "../../../src/providers/xai/Streaming.js";

type StreamHandler = { execute(request: ChatRequest): AsyncGenerator<ChatChunk> };

const handlers: [string, StreamHandler, string][] = [
  ["Anthropic", new AnthropicStreaming("https://api.test", "key"), "claude-sonnet-4-5"],
  [
    "Bedrock",
    new BedrockStreaming({ region: "us-east-1", apiKey: "key" }),
    "amazon.nova-lite-v1:0"
  ],
  ["DeepSeek", new DeepSeekStreaming("https://api.test", "key"), "deepseek-chat"],
  ["Gemini", new GeminiStreaming("https://api.test", "key"), "gemini-2.5-flash"],
  ["Mistral", new MistralStreaming("https://api.test", "key"), "mistral-small-latest"],
  ["OpenAI", new OpenAIStreaming("https://api.test", "key"), "gpt-4o"],
  ["xAI", new XAIStreaming("https://api.test", "key"), "grok-4"]
];

// fetch hangs until its signal aborts, like a model that is still generating.
function hangingFetch() {
  return vi.fn(
    (_url: string, init: RequestInit) =>
      new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () =>
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
        );
      })
  );
}

describe("abort signal on streaming requests", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", hangingFetch());
  });

  it.each(handlers)(
    "%s aborts the in-flight fetch when the caller's signal aborts",
    async (_, handler, model) => {
      const caller = new AbortController();
      const stream = handler.execute({
        model,
        messages: [{ role: "user", content: "Hi" }],
        signal: caller.signal
      });
      const finished = (async () => {
        try {
          for await (const _ of stream) {
            // consume
          }
        } catch {
          // an abort may surface as an error; only that the stream ends matters
        }
        return "ended";
      })();

      await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
      const [, init] = (fetch as unknown as Mock).mock.calls[0] as [string, RequestInit];
      expect(init.signal?.aborted).toBe(false);
      expect(String(init.body)).not.toContain('"signal"');

      caller.abort();
      expect(init.signal?.aborted).toBe(true);
      await expect(finished).resolves.toBe("ended");
    }
  );
});
