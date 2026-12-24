import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { PricingRegistry } from "../../../../src/models/PricingRegistry.js";
import { APIError, BadRequestError } from "../../../../src/errors/index.js";
import { GLOBAL, KEY, REGIONAL, bodyOf, callsTo, json, mockGoogle } from "./helpers.js";

const NANO_URL = `${GLOBAL}/v1/projects/shop-project/locations/global/publishers/google/models/gemini-nano-banana-3:generateContent`;

function llm(extra: Record<string, unknown> = {}) {
  return createLLM({
    provider: "vertex",
    vertexCredentials: JSON.stringify(KEY),
    mediaRetry: { delayMs: 1, maxDelayMs: 1 },
    ...extra
  });
}

const reply = {
  candidates: [
    {
      content: {
        parts: [
          { thought: true, inlineData: { mimeType: "image/png", data: "VGhvdWdodA==" } },
          { text: "Here is the mascot." },
          { inlineData: { mimeType: "image/png", data: "UGljdHVyZQ==" } }
        ]
      },
      finishReason: "STOP"
    }
  ],
  usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 1290 }
};

describe("Vertex AI pictures (Nano Banana)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    PricingRegistry.reset();
  });

  it("sends the prompt, reference pictures and imageConfig, and returns the first non-thought picture", async () => {
    const fetchMock = mockGoogle((url) => (url === NANO_URL ? json(reply) : undefined));

    const image = await llm().paint("Mascot holding a rice packet", {
      model: "gemini-nano-banana-3",
      images: ["data:image/jpeg;base64,TWFzY290"],
      aspectRatio: "9:16",
      imageSize: "1K"
    });

    expect(image.data).toBe("UGljdHVyZQ==");
    expect(image.mimeType).toBe("image/png");
    expect(image.revisedPrompt).toBe("Here is the mascot.");

    const [call] = callsTo(fetchMock, ":generateContent");
    expect((call![1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer ya29.token" });
    expect(bodyOf(call!)).toEqual({
      contents: [
        {
          role: "user",
          parts: [
            { text: "Mascot holding a rice packet" },
            { inlineData: { mimeType: "image/jpeg", data: "TWFzY290" } }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "9:16", imageSize: "1K" }
      }
    });
  });

  it("reports usage, with a cost when the model has a price", async () => {
    mockGoogle(() => json(reply));
    PricingRegistry.register("vertex", "gemini-nano-banana-3", { media: { per_image: 0.034 } });

    const image = await llm().paint("Mascot", { model: "gemini-nano-banana-3" });

    expect(image.usage).toEqual({
      provider: "vertex",
      model: "gemini-nano-banana-3",
      images: 1,
      input_tokens: 300,
      output_tokens: 1290,
      cost: 0.034
    });
  });

  it("is the default image model", async () => {
    const fetchMock = mockGoogle(() => json(reply));
    await llm().paint("Mascot");
    expect(callsTo(fetchMock, "gemini-nano-banana-3:generateContent")).toHaveLength(1);
  });

  it("throws when the reply has no picture, with the reason", async () => {
    mockGoogle(() => json({ candidates: [], promptFeedback: { blockReason: "SAFETY" } }));
    await expect(llm().paint("Mascot")).rejects.toThrow(/SAFETY/);
    await expect(llm().paint("Mascot")).rejects.toBeInstanceOf(APIError);
  });

  it("retries rate limits and server errors, but not a bad request", async () => {
    let calls = 0;
    const fetchMock = mockGoogle((url) => {
      if (!url.includes(":generateContent")) return undefined;
      calls++;
      if (calls === 1) return json({ error: { code: 429, message: "Resource exhausted" } }, 429);
      if (calls === 2) return json({ error: { message: "Internal" } }, 503);
      return json(reply);
    });
    await expect(llm().paint("Mascot")).resolves.toBeDefined();
    expect(callsTo(fetchMock, ":generateContent")).toHaveLength(3);

    mockGoogle(() => json({ error: { message: "Unsupported aspect ratio" } }, 400));
    await expect(llm().paint("Mascot")).rejects.toBeInstanceOf(BadRequestError);
  });

  it("signs in again once when a token is refused", async () => {
    let calls = 0;
    const fetchMock = mockGoogle(() => {
      calls++;
      return calls === 1 ? json({ error: { message: "expired" } }, 401) : json(reply);
    });
    await expect(llm().paint("Mascot")).resolves.toBeDefined();
    expect(callsTo(fetchMock, "oauth2.googleapis.com")).toHaveLength(2);
  });

  it("calls Imagen with predict in the region", async () => {
    const fetchMock = mockGoogle((url) =>
      url.startsWith(`${REGIONAL}/v1/projects/shop-project/locations/us-central1/`)
        ? json({ predictions: [{ bytesBase64Encoded: "SW1n", mimeType: "image/png" }] })
        : undefined
    );
    const image = await llm().paint("Shop front", { model: "imagen-4.0-generate-001" });
    expect(image.data).toBe("SW1n");
    expect(callsTo(fetchMock, "imagen-4.0-generate-001:predict")).toHaveLength(1);
  });

  it("uses the configured project and location", async () => {
    const fetchMock = mockGoogle(() => json(reply));
    await llm({ vertexProject: "other-project", vertexLocation: "europe-west4" }).paint("Mascot");
    expect(String(fetchMock.mock.calls.at(-1)![0])).toBe(
      "https://europe-west4-aiplatform.googleapis.com/v1/projects/other-project/locations/europe-west4/publishers/google/models/gemini-nano-banana-3:generateContent"
    );
  });
});
