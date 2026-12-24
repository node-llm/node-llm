import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { MediaJobError, MediaTimeoutError } from "../../../../src/media/MediaJob.js";
import { APIError, ModelCapabilityError } from "../../../../src/errors/index.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const PNG = "data:image/png;base64,Rmlyc3Q=";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function mockFetch(...answers: Array<() => Response>) {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init: RequestInit = {}) =>
    (answers.length > 1 ? answers.shift()! : answers[0]!)()
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
const llm = (extra = {}) =>
  createLLM({
    provider: "gemini",
    geminiApiKey: "test-key",
    mediaRetry: { delayMs: 1, maxDelayMs: 1 },
    ...extra
  });

const picture = () =>
  json({
    candidates: [
      {
        content: {
          parts: [
            { thought: true, inlineData: { mimeType: "image/png", data: "ZHJhZnQ=" } },
            { text: "A mango" },
            { inlineData: { mimeType: "image/jpeg", data: "ZmluYWw=" } }
          ]
        },
        finishReason: "STOP"
      }
    ],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1120, thoughtsTokenCount: 80 }
  });

describe("Gemini API media", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("draws with Nano Banana by default, skipping thought pictures", async () => {
    const fetchMock = mockFetch(picture);
    const image = await llm().paint("A mango", {
      images: [PNG],
      aspectRatio: "1:1",
      imageSize: "2K"
    });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/models/gemini-nano-banana-3:generateContent`);
    expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual({
      contents: [
        {
          role: "user",
          parts: [{ text: "A mango" }, { inlineData: { mimeType: "image/png", data: "Rmlyc3Q=" } }]
        }
      ],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "1:1", imageSize: "2K" }
      }
    });
    expect(image.data).toBe("ZmluYWw=");
    expect(image.mimeType).toBe("image/jpeg");
    expect(image.usage).toMatchObject({
      provider: "gemini",
      images: 1,
      input_tokens: 10,
      output_tokens: 1200
    });
  });

  it("still sends Imagen models to predict", async () => {
    const fetchMock = mockFetch(() =>
      json({ predictions: [{ bytesBase64Encoded: "aW1n", mimeType: "image/png" }] })
    );
    const image = await llm().paint("A mango", { model: "imagen-4.0-generate-001" });
    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/models/imagen-4.0-generate-001:predict`);
    expect(image.data).toBe("aW1n");
  });

  it("reports why there is no picture", async () => {
    mockFetch(() => json({ candidates: [{ finishReason: "IMAGE_SAFETY" }] }));
    const error = await llm()
      .paint("x")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIError);
    expect((error as Error).message).toContain("IMAGE_SAFETY");
  });

  it("makes an Omni video in the background and checks it until done", async () => {
    const fetchMock = mockFetch(
      () => json({ id: "v1_abc", status: "in_progress" }),
      () => json({ id: "v1_abc", status: "in_progress" }),
      () =>
        json({
          id: "v1_abc",
          status: "completed",
          steps: [
            { type: "user_input", content: [{ type: "text", text: "x" }] },
            {
              type: "model_output",
              content: [{ type: "video", mime_type: "video/mp4", data: "bXA0" }]
            }
          ],
          usage: { total_input_tokens: 5, total_output_tokens: 34752 }
        })
    );
    const video = await llm().generateVideo("Pan across the stall", {
      image: PNG,
      lastFrame: PNG,
      durationSeconds: 6,
      aspectRatio: "16:9",
      resolution: "720p",
      pollIntervalMs: 1
    });

    expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      `POST ${BASE}/interactions`,
      `GET ${BASE}/interactions/v1_abc`,
      `GET ${BASE}/interactions/v1_abc`
    ]);
    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual({
      model: "gemini-omni-1.2-flash",
      background: true,
      input: [
        { type: "text", text: "Pan across the stall" },
        { type: "image", data: "Rmlyc3Q=", mime_type: "image/png" },
        { type: "image", data: "Rmlyc3Q=", mime_type: "image/png" }
      ],
      response_format: { type: "video", aspect_ratio: "16:9", resolution: "720p", duration: "6s" }
    });
    expect(video.data).toBe("bXA0");
    expect(video.id).toBe("v1_abc");
    expect(video.usage).toMatchObject({ provider: "gemini", seconds: 6, output_tokens: 34752 });
  });

  it("turns a failed interaction, which Google answers with 200, into MediaJobError", async () => {
    mockFetch(() =>
      json({ id: "v1_abc", status: "failed", errors: [{ code: "safety", message: "Blocked" }] })
    );
    const error = await llm()
      .generateVideo("x")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaJobError);
    expect(error).toMatchObject({ provider: "gemini", providerCode: "safety", jobId: "v1_abc" });
    expect((error as Error).message).toContain("Blocked");
  });

  it("gives up at requestTimeout and names the job", async () => {
    mockFetch(() => json({ id: "v1_slow", status: "in_progress" }));
    const error = await llm()
      .generateVideo("x", { requestTimeout: 30, pollIntervalMs: 5 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaTimeoutError);
    expect(error).toMatchObject({ provider: "gemini", jobId: "v1_slow" });
  });

  it("refuses a model that makes no video before sending anything", async () => {
    const fetchMock = mockFetch(() => json({}));
    await expect(llm().generateVideo("x", { model: "gemini-2.5-pro" })).rejects.toBeInstanceOf(
      ModelCapabilityError
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("makes a track with Lyria", async () => {
    const fetchMock = mockFetch(() =>
      json({
        candidates: [
          {
            content: {
              parts: [{ text: "Verse" }, { inlineData: { mimeType: "audio/mpeg", data: "bXAz" } }]
            }
          }
        ]
      })
    );
    const music = await llm().generateMusic("A 60-second jingle", {
      providerOptions: { responseFormat: { audio: { mimeType: "AUDIO_WAV" } } }
    });
    expect(fetchMock.mock.calls[0]![0]).toBe(`${BASE}/models/lyria-4:generateContent`);
    expect(bodyOf(fetchMock.mock.calls[0]!).generationConfig).toEqual({
      responseFormat: { audio: { mimeType: "AUDIO_WAV" } }
    });
    expect(music.data).toBe("bXAz");
    expect(music.mimeType).toBe("audio/mpeg");
    expect(music.metadata).toMatchObject({ text: ["Verse"] });
    expect(music.usage).toMatchObject({ provider: "gemini", model: "lyria-4", count: 1 });
  });

  it("reports a blocked music prompt, which Google answers with 200", async () => {
    mockFetch(() => json({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } }));
    await expect(llm().generateMusic("x")).rejects.toThrow("PROHIBITED_CONTENT");
  });
});
