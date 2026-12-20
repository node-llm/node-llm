import { describe, it, expect, vi, afterEach } from "vitest";
import { Chat } from "../../../src/chat/Chat.js";
import { FakeProvider } from "../../fake-provider.js";
import { ChatRequest } from "../../../src/providers/Provider.js";
import { ToolDefinition } from "../../../src/chat/Tool.js";
import { UnsupportedFeatureError } from "../../../src/errors/index.js";
import { AnthropicChat } from "../../../src/providers/anthropic/Chat.js";
import { GeminiChat } from "../../../src/providers/gemini/Chat.js";

const weather: ToolDefinition = {
  type: "function",
  function: {
    name: "weather",
    description: "Weather in a city",
    parameters: { type: "object", properties: { city: { type: "string" } } }
  },
  handler: async () => "sunny"
};

class CountingProvider extends FakeProvider {
  counted?: ChatRequest;
  async countTokens(request: ChatRequest) {
    this.counted = request;
    return { input_tokens: 42 };
  }
}

function stubFetch(json: unknown) {
  const fetch = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify(json), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe("chat.countTokens", () => {
  it("counts the instructions, history, tools and new message, and keeps the history as it was", async () => {
    const provider = new CountingProvider(["hello"]);
    const chat = new Chat(provider, "m", { tools: [weather] }).withInstructions("Be brief");
    await chat.ask("hi");
    const before = chat.history.length;

    const result = await chat.countTokens("What about Berlin?");

    expect(result).toEqual({ input_tokens: 42, model: "m", provider: "fake" });
    const roles = provider.counted!.messages.map((m) => m.role);
    expect(roles).toEqual(["system", "user", "assistant", "user"]);
    expect(provider.counted!.messages.at(-1)!.content).toBe("What about Berlin?");
    expect(provider.counted!.tools!.map((t) => t.function.name)).toEqual(["weather"]);
    expect(chat.history.length).toBe(before);
  });

  it("throws UnsupportedFeatureError on a provider that cannot count", async () => {
    const chat = new Chat(new FakeProvider(), "m");
    await expect(chat.countTokens("hi")).rejects.toBeInstanceOf(UnsupportedFeatureError);
  });
});

describe("provider token counting", () => {
  const request: ChatRequest = {
    model: "test-model",
    messages: [
      { role: "system", content: "Be brief" },
      { role: "user", content: "hi" }
    ],
    tools: [weather],
    temperature: 0.3,
    max_tokens: 100
  };

  it("Anthropic sends only the fields count_tokens takes", async () => {
    const fetch = stubFetch({ input_tokens: 17 });
    const result = await new AnthropicChat("https://api.test/v1", "key").countTokens(request);
    expect(result).toEqual({ input_tokens: 17 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.test/v1/messages/count_tokens");
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(["messages", "model", "system", "tools"]);
    expect(body.system).toBe("Be brief");
    expect(body.tools[0].name).toBe("weather");
  });

  it("Gemini sends a generateContentRequest to :countTokens", async () => {
    const fetch = stubFetch({ totalTokens: 23 });
    const result = await new GeminiChat("https://api.test/v1beta", "key").countTokens(request);
    expect(result).toEqual({ input_tokens: 23 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.test/v1beta/models/test-model:countTokens");
    const body = JSON.parse(String(init.body)).generateContentRequest;
    expect(body.model).toBe("models/test-model");
    expect(body.systemInstruction.parts[0].text).toBe("Be brief");
    expect(body.contents).toHaveLength(1);
    expect(body.tools[0].functionDeclarations[0].name).toBe("weather");
    expect(body).not.toHaveProperty("generationConfig");
  });
});
