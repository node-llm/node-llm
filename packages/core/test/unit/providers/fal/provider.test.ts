import { describe, it, expect, vi, afterEach } from "vitest";
import { FalProvider } from "../../../../src/providers/fal/FalProvider.js";
import { FalCapabilities } from "../../../../src/providers/fal/Capabilities.js";
import { createLLM } from "../../../../src/llm.js";
import { UnsupportedFeatureError, ModelCapabilityError } from "../../../../src/errors/index.js";
import { mockFalQueue } from "./helpers.js";

describe("FalProvider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("has fal's defaults", () => {
    const provider = new FalProvider({ apiKey: "k" });
    expect(provider.id).toBe("fal");
    expect(provider.apiBase()).toBe("https://queue.fal.run");
    expect(provider.headers().Authorization).toBe("Key k");
    expect(provider.defaultModel("image")).toBe("fal-ai/flux-pro/v1.1");
    expect(provider.defaultModel("transcription")).toBe(
      "fal-ai/elevenlabs/speech-to-text/scribe-v2"
    );
  });

  it("refuses chat clearly", async () => {
    const provider = new FalProvider({ apiKey: "k" });
    await expect(provider.chat({ model: "fal-ai/flux/dev", messages: [] })).rejects.toThrow(
      UnsupportedFeatureError
    );
    await expect(provider.chat({ model: "x", messages: [] })).rejects.toThrow(
      "fal does not support chat"
    );
  });

  it("tells image and transcription models apart", () => {
    for (const id of [
      "fal-ai/elevenlabs/speech-to-text/scribe-v2",
      "fal-ai/elevenlabs/speech-to-text",
      "fal-ai/whisper",
      "fal-ai/wizper"
    ]) {
      expect(FalCapabilities.supportsTranscription(id)).toBe(true);
      expect(FalCapabilities.supportsImageGeneration(id)).toBe(false);
    }
    for (const id of ["fal-ai/flux-pro/v1.1", "fal-ai/recraft-v3", "fal-ai/flux/schnell"]) {
      expect(FalCapabilities.supportsImageGeneration(id)).toBe(true);
      expect(FalCapabilities.supportsTranscription(id)).toBe(false);
    }
    const caps = new FalProvider({ apiKey: "k" }).capabilities;
    expect(caps.supportsTools("fal-ai/flux-pro/v1.1")).toBe(false);
    expect(caps.supportsEmbeddings("fal-ai/flux-pro/v1.1")).toBe(false);
  });

  it("is registered as 'fal' and reads falApiKey", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/flux-pro",
      model: "fal-ai/flux-pro/v1.1",
      result: { images: [{ url: "https://fal.media/1.jpg" }], seed: 1 }
    });
    const llm = createLLM({ provider: "fal", falApiKey: "from-config" });

    const image = await llm.paint("a ring");

    expect(String(image)).toBe("https://fal.media/1.jpg");
    expect(image.metadata?.request_id).toBe("req-123");
    const headers = fetchMock.mock.calls[0]![1]!.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Key from-config");
  });

  it("returns the request id on transcriptions through NodeLLM", async () => {
    mockFalQueue({
      app: "fal-ai/elevenlabs",
      model: "fal-ai/elevenlabs/speech-to-text/scribe-v2",
      result: { text: "hello", words: [{ text: "hello", start: 0, end: 0.5, type: "word" }] }
    });
    const llm = createLLM({ provider: "fal", falApiKey: "k" });

    const transcript = await llm.transcribe("https://example.com/a.mp3");

    expect(transcript.text).toBe("hello");
    expect(transcript.words).toEqual([{ word: "hello", start: 0, end: 0.5 }]);
    expect(transcript.metadata?.request_id).toBe("req-123");
    expect(transcript.meta.metadata).toMatchObject({ request_id: "req-123" });
  });

  it("refuses a transcription model for paint", async () => {
    const llm = createLLM({ provider: "fal", falApiKey: "k" });
    await expect(llm.paint("x", { model: "fal-ai/whisper" })).rejects.toThrow(ModelCapabilityError);
  });

  it("reads FAL_KEY and fails clearly without a key", () => {
    const saved = process.env.FAL_KEY;
    try {
      process.env.FAL_KEY = "env-key";
      expect(createLLM({ provider: "fal" }).provider?.id).toBe("fal");
      delete process.env.FAL_KEY;
      expect(() => createLLM({ provider: "fal", envFallback: false })).toThrow(/falApiKey|FAL_KEY/);
    } finally {
      if (saved === undefined) delete process.env.FAL_KEY;
      else process.env.FAL_KEY = saved;
    }
  });
});
