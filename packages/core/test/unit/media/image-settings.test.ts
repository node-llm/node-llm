import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM, type LLMConfig } from "../../../src/llm.js";
import { RateLimitError } from "../../../src/errors/index.js";

// Keeps the base-URL check from looking names up on the network.
vi.mock("dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.215.14", family: 4 }])
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const IMAGE = { data: [{ url: "https://img.example/1.png" }] };
type Case = [name: string, config: LLMConfig, model: string, answer: unknown];
const CASES: Case[] = [
  ["openai", { provider: "openai", openaiApiKey: "k" }, "gpt-image-1", IMAGE],
  ["xai", { provider: "xai", xaiApiKey: "k" }, "grok-imagine-image", IMAGE],
  [
    "gemini",
    { provider: "gemini", geminiApiKey: "k" },
    "gemini-nano-banana-3",
    { candidates: [{ content: { parts: [{ inlineData: { data: "aW1n" } }] } }] }
  ],
  [
    "bedrock",
    { provider: "bedrock", bedrockRegion: "us-east-1", bedrockApiKey: "k" },
    "amazon.titan-image-generator-v2:0",
    { images: ["aW1n"] }
  ]
];

describe.each(CASES)("paint() settings on %s", (name, config, model, answer) => {
  afterEach(() => vi.unstubAllGlobals());

  const limited = () => {
    let calls = 0;
    const fetchMock = vi.fn(async () =>
      calls++ ? json(answer) : json({ error: { message: "slow down" }, message: "slow down" }, 429)
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };

  it("does not retry unless mediaRetry is set", async () => {
    const fetchMock = limited();
    await expect(createLLM(config).paint("x", { model })).rejects.toBeInstanceOf(RateLimitError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a rate limit when mediaRetry is set, and reports usage", async () => {
    const fetchMock = limited();
    const llm = createLLM({ ...config, mediaRetry: { delayMs: 1, maxDelayMs: 1 } });
    const image = await llm.paint("x", { model });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(image.usage).toMatchObject({ provider: name, model, images: 1 });
  });

  it("runs pictures one at a time with mediaConcurrency 1", async () => {
    let running = 0;
    let most = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        return json(answer);
      })
    );
    const llm = createLLM({ ...config, mediaConcurrency: 1 });
    await Promise.all([1, 2, 3].map(() => llm.paint("x", { model })));
    expect(most).toBe(1);
  });
});

describe("image usage from the provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("has OpenAI's tokens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ ...IMAGE, usage: { input_tokens: 12, output_tokens: 1056 } }))
    );
    const llm = createLLM({ provider: "openai", openaiApiKey: "k" });
    const image = await llm.paint("x", { model: "gpt-image-1" });
    expect(image.usage).toMatchObject({ input_tokens: 12, output_tokens: 1056 });
  });

  it("has xAI's cost", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ ...IMAGE, usage: { cost_in_usd_ticks: 200_000_000 } }))
    );
    const llm = createLLM({ provider: "xai", xaiApiKey: "k" });
    const image = await llm.paint("x");
    expect(image.usage).toMatchObject({ model: "grok-imagine-image", cost: 0.02 });
  });
});
