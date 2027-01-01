import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { AuthenticationError, ConfigurationError } from "../../../../src/errors/index.js";
import { VertexProvider } from "../../../../src/providers/vertex/VertexProvider.js";
import { GLOBAL, TOKEN_URL, callsTo, json, mockGoogle } from "./helpers.js";

const MODEL = "gemini-nano-banana-3";
const URL_ = `${GLOBAL}/v1/projects/my-project/locations/global/publishers/google/models/${MODEL}:generateContent`;
const picture = {
  candidates: [
    {
      content: { parts: [{ inlineData: { mimeType: "image/png", data: "UGljdHVyZQ==" } }] },
      finishReason: "STOP"
    }
  ]
};

function llm() {
  return createLLM({
    provider: "vertex",
    vertexApiKey: "AQ.bound-key",
    vertexProject: "my-project",
    mediaRetry: { delayMs: 1, maxDelayMs: 1 }
  });
}

describe("Vertex AI with an API key", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends the key in x-goog-api-key to the project's URL, without signing in", async () => {
    const fetchMock = mockGoogle((url) => (url === URL_ ? json(picture) : undefined));

    const image = await llm().paint("A necklace on silk", { model: MODEL });

    expect(image.data).toBe("UGljdHVyZQ==");
    const [call] = callsTo(fetchMock, ":generateContent");
    const headers = (call![1] as RequestInit).headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe("AQ.bound-key");
    expect(headers.Authorization).toBeUndefined();
    expect(callsTo(fetchMock, TOKEN_URL)).toHaveLength(0);
  });

  it("does not send a refused key a second time", async () => {
    const fetchMock = mockGoogle(() => json({ error: { message: "API key not valid" } }, 401));

    await expect(llm().paint("A necklace", { model: MODEL })).rejects.toBeInstanceOf(
      AuthenticationError
    );
    expect(callsTo(fetchMock, ":generateContent")).toHaveLength(1);
  });

  it("needs a project and a key", () => {
    expect(() => new VertexProvider({ credentials: { apiKey: "k" } })).toThrow(ConfigurationError);
    expect(
      () => new VertexProvider({ credentials: { apiKey: "" }, project: "my-project" })
    ).toThrow(ConfigurationError);
  });

  it("says so for a model that needs an access token", async () => {
    mockGoogle(() => undefined);
    await expect(llm().chat("mistralai/mistral-small-2503").ask("hi")).rejects.toThrow(
      /needs an access token/
    );
  });
});
