import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { AuthenticationError, UnsupportedFeatureError } from "../../../../src/errors/index.js";
import { GLOBAL, KEY, REGIONAL, bodyOf, callsTo, json, mockGoogle } from "./helpers.js";

const ROOT = "projects/shop-project/locations";
const vertex = () =>
  createLLM({
    provider: "vertex",
    envFallback: false,
    vertexCredentials: JSON.stringify(KEY),
    maxRetries: 0
  });
const weather = {
  type: "function" as const,
  function: { name: "weather", description: "Weather", parameters: { type: "object" } },
  handler: async () => "sunny"
};
const sse = (events: unknown[], end = "") =>
  new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + end);
const calls = (mock: ReturnType<typeof mockGoogle>) => callsTo(mock, "aiplatform");

afterEach(() => vi.unstubAllGlobals());

describe("Gemini on Vertex AI", () => {
  const answer = {
    candidates: [{ content: { parts: [{ text: "Hello" }] }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100, totalTokenCount: 1100 }
  };

  it("answers with the default model, signed in, and prices it as Gemini", async () => {
    const mock = mockGoogle(() => json(answer));
    const reply = await vertex().chat().system("Be kind").ask("Hi");
    const [call] = calls(mock);
    expect(call![0]).toBe(
      `${GLOBAL}/v1beta1/${ROOT}/global/publishers/google/models/gemini-3.8-flash:generateContent`
    );
    expect((call![1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer ya29.token"
    });
    expect(bodyOf(call!).systemInstruction).toEqual({ parts: [{ text: "Be kind" }] });
    expect(reply.content).toBe("Hello");
    expect(reply.usage.cost).toBeGreaterThan(0);
  });

  it("streams, runs tools, and takes a location for the request", async () => {
    const mock = mockGoogle(() =>
      calls(mock).length === 1
        ? sse([
            {
              candidates: [
                { content: { parts: [{ functionCall: { name: "weather", args: {} } }] } }
              ]
            }
          ])
        : sse([answer])
    );
    const chat = vertex().chat("gemini-3.8-flash").withTool(weather).withParams({ location: "eu" });
    let text = "";
    for await (const chunk of chat.stream("Weather?")) text += chunk.content;
    expect(text).toBe("Hello");
    expect(calls(mock)).toHaveLength(2);
    expect(calls(mock)[1]![0]).toMatch(
      /^https:\/\/aiplatform\.eu\.rep\.googleapis\.com\/.*:streamGenerateContent\?alt=sse$/
    );
    expect(bodyOf(calls(mock)[1]!).location).toBeUndefined();
  });

  it("searches the web, leaving out sites, which the Gemini API can't", async () => {
    const mock = mockGoogle(() => json(answer));
    await vertex()
      .chat("gemini-3.8-flash")
      .withWebSearch({ blockedDomains: ["spam.example"] })
      .ask("News?");
    expect(bodyOf(calls(mock)[0]!).tools).toEqual([
      { googleSearch: { excludeDomains: ["spam.example"] } }
    ]);
  });

  it("counts tokens", async () => {
    const mock = mockGoogle(() => json({ totalTokens: 7 }));
    expect(await vertex().chat("gemini-3.8-flash").countTokens("Hi")).toMatchObject({
      input_tokens: 7
    });
    expect(calls(mock)[0]![0]).toMatch(/gemini-3\.8-flash:countTokens$/);
    expect(bodyOf(calls(mock)[0]!)).toHaveProperty("contents");
  });

  it("signs in again once when the token is refused", async () => {
    const mock = mockGoogle(() =>
      calls(mock).length === 1 ? json({ error: { message: "expired" } }, 401) : json(answer)
    );
    expect((await vertex().chat("gemini-3.8-flash").ask("Hi")).content).toBe("Hello");
    expect(callsTo(mock, "oauth2")).toHaveLength(2);

    mockGoogle(() => json({ error: { message: "no access" } }, 403));
    const refused = vertex().chat("gemini-3.8-flash").ask("Hi");
    await expect(refused).rejects.toBeInstanceOf(AuthenticationError);
    await expect(refused).rejects.toMatchObject({ provider: "vertex" });
  });
});

describe("Claude on Vertex AI", () => {
  const answer = {
    content: [{ type: "text", text: "Hello" }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1000, output_tokens: 100 }
  };

  it("names the model in the address and the version in the body", async () => {
    const mock = mockGoogle(() => json(answer));
    const reply = await vertex().chat("claude-haiku-4-5@20251001").withTool(weather).ask("Hi");
    const [call] = calls(mock);
    expect(call![0]).toBe(
      `${GLOBAL}/v1/${ROOT}/global/publishers/anthropic/models/claude-haiku-4-5@20251001:rawPredict`
    );
    const body = bodyOf(call!);
    expect(body.anthropic_version).toBe("vertex-2023-10-16");
    expect(body).not.toHaveProperty("model");
    expect(body.tools).toHaveLength(1);
    expect((call![1] as RequestInit).headers).not.toHaveProperty("x-api-key");
    expect(reply.content).toBe("Hello");
    expect(reply.usage.cost).toBeGreaterThan(0);
  });

  it("takes Anthropic's own spelling of a dated id", async () => {
    const mock = mockGoogle(() => json(answer));
    await vertex().chat("claude-haiku-4-5-20251001").ask("Hi");
    expect(calls(mock)[0]![0]).toContain("/claude-haiku-4-5@20251001:rawPredict");
  });

  it("streams", async () => {
    const mock = mockGoogle(() =>
      sse([
        { type: "message_start", message: { usage: { input_tokens: 5, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } }
      ])
    );
    let text = "";
    for await (const chunk of vertex().chat("claude-sonnet-5").stream("Hi")) text += chunk.content;
    expect(text).toBe("Hello");
    expect(calls(mock)[0]![0]).toMatch(/claude-sonnet-5:streamRawPredict$/);
    expect(bodyOf(calls(mock)[0]!).stream).toBe(true);
  });

  it("counts tokens", async () => {
    const mock = mockGoogle(() => json({ input_tokens: 9 }));
    expect(await vertex().chat("claude-sonnet-5").countTokens("Hi")).toMatchObject({
      input_tokens: 9
    });
    expect(calls(mock)[0]![0]).toMatch(/anthropic\/models\/count-tokens:rawPredict$/);
    expect(bodyOf(calls(mock)[0]!)).toMatchObject({
      model: "claude-sonnet-5",
      anthropic_version: "vertex-2023-10-16"
    });
  });

  it("names Vertex AI in errors", async () => {
    mockGoogle(() => json({ error: { type: "rate_limit_error", message: "slow down" } }, 429));
    await expect(vertex().chat("claude-sonnet-5").ask("Hi")).rejects.toMatchObject({
      provider: "vertex",
      message: "slow down"
    });
  });
});

describe("other publishers on Vertex AI", () => {
  const answer = {
    choices: [{ message: { content: "Hello" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
  };
  const chunks = () =>
    sse(
      [{ choices: [{ delta: { content: "Hel" } }] }, { choices: [{ delta: { content: "lo" } }] }],
      "data: [DONE]\n\n"
    );

  it("calls Mistral's models in a region", async () => {
    const mock = mockGoogle((url) => (url.includes("stream") ? chunks() : json(answer)));
    const llm = vertex();
    expect((await llm.chat("mistral-medium-3").ask("Hi")).content).toBe("Hello");
    let text = "";
    for await (const chunk of llm.chat("mistral-medium-3").stream("Hi")) text += chunk.content;
    expect(text).toBe("Hello");
    const base = `${REGIONAL}/v1/${ROOT}/us-central1/publishers/mistralai/models/mistral-medium-3`;
    expect(calls(mock).map(([url]) => url)).toEqual([
      `${base}:rawPredict`,
      `${base}:streamRawPredict`
    ]);
  });

  it("calls partner models through Chat Completions", async () => {
    const mock = mockGoogle((_url, init) =>
      JSON.parse(String(init.body)).stream ? chunks() : json(answer)
    );
    const model = "meta/llama-4-maverick-17b-128e-instruct-maas";
    const llm = vertex();
    const chat = llm.chat(model).withTool(weather).withParams({ location: "us-east5" });
    expect((await chat.ask("Hi")).content).toBe("Hello");
    let text = "";
    for await (const chunk of llm.chat(model).stream("Hi")) text += chunk.content;
    expect(text).toBe("Hello");
    expect(calls(mock)[0]![0]).toBe(
      `https://us-east5-aiplatform.googleapis.com/v1beta1/${ROOT}/us-east5/endpoints/openapi/chat/completions`
    );
    expect(bodyOf(calls(mock)[0]!)).toMatchObject({ model });
    expect(bodyOf(calls(mock)[0]!)).not.toHaveProperty("location");
    expect(calls(mock)[1]![0]).toContain(`${GLOBAL}/v1beta1/${ROOT}/global/endpoints/openapi`);
  });

  it.each(["mistral-medium-3", "meta/llama-4-maverick-17b-128e-instruct-maas"])(
    "signs in again once when the token is refused, with %s",
    async (model) => {
      const expired = () => json({ error: { message: "expired" } }, 401);
      let mock = mockGoogle(() => (calls(mock).length === 1 ? expired() : json(answer)));
      expect((await vertex().chat(model).ask("Hi")).content).toBe("Hello");
      expect(callsTo(mock, "oauth2")).toHaveLength(2);

      mock = mockGoogle(() => (calls(mock).length === 1 ? expired() : chunks()));
      let text = "";
      for await (const chunk of vertex().chat(model).stream("Hi")) text += chunk.content;
      expect(text).toBe("Hello");
      expect(callsTo(mock, "oauth2")).toHaveLength(2);

      // Refused again, or refused for another reason: the error reaches the caller.
      mock = mockGoogle(expired);
      await expect(vertex().chat(model).ask("Hi")).rejects.toBeInstanceOf(AuthenticationError);
      expect(calls(mock)).toHaveLength(2);
      mock = mockGoogle(() => json({ error: { message: "no access" } }, 403));
      await expect(vertex().chat(model).ask("Hi")).rejects.toBeInstanceOf(AuthenticationError);
      expect(calls(mock)).toHaveLength(1);
    }
  );

  it("says what these models can't do", async () => {
    const mock = mockGoogle(() => json(answer));
    const chat = vertex().chat("mistral-medium-3");
    await expect(chat.countTokens("Hi")).rejects.toBeInstanceOf(UnsupportedFeatureError);
    await expect(chat.withWebSearch().ask("Hi")).rejects.toBeInstanceOf(UnsupportedFeatureError);
    expect(calls(mock)).toHaveLength(0);
  });
});
