import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { PricingRegistry } from "../../../../src/models/PricingRegistry.js";
import { MediaJobError, MediaTimeoutError } from "../../../../src/media/MediaJob.js";
import { GeneratedVideo } from "../../../../src/media/GeneratedMedia.js";
import { GLOBAL, KEY, REGIONAL, bodyOf, callsTo, json, mockGoogle } from "./helpers.js";

const VEO = `${REGIONAL}/v1/projects/shop-project/locations/us-central1/publishers/google/models/veo-3.1-lite-generate-001`;
const OP =
  "projects/shop-project/locations/us-central1/publishers/google/models/veo-3.1-lite-generate-001/operations/op-1";
const INTERACTIONS = `${GLOBAL}/v1beta1/projects/shop-project/locations/global/interactions`;
const FRAME = "data:image/png;base64,RnJhbWU=";

function llm() {
  return createLLM({
    provider: "vertex",
    vertexCredentials: JSON.stringify(KEY),
    mediaRetry: { delayMs: 1, maxDelayMs: 1 }
  });
}

function mockVeo(done: Record<string, unknown>, pending = 1) {
  let checks = 0;
  return mockGoogle((url) => {
    if (url === `${VEO}:predictLongRunning`) return json({ name: OP });
    if (url === `${VEO}:fetchPredictOperation`) {
      checks++;
      return json(checks <= pending ? { name: OP } : { name: OP, done: true, ...done });
    }
    return undefined;
  });
}

describe("Vertex AI video: Veo", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    PricingRegistry.reset();
  });

  it("starts a job with the first frame, checks it until done and returns the bytes", async () => {
    const fetchMock = mockVeo({
      response: { videos: [{ bytesBase64Encoded: "VmlkZW8=", mimeType: "video/mp4" }] }
    });
    PricingRegistry.register("vertex", "veo-3.1-lite-generate-001", {
      media: { per_second: 0.03 }
    });

    const video = await llm().generateVideo("Mascot waves the rice packet", {
      image: FRAME,
      aspectRatio: "9:16",
      durationSeconds: 4,
      resolution: "720p",
      pollIntervalMs: 1
    });

    expect(video).toBeInstanceOf(GeneratedVideo);
    expect((await video.toBuffer()).toString()).toBe("Video");
    expect(video.id).toBe(OP);
    expect(video.usage).toEqual({
      provider: "vertex",
      model: "veo-3.1-lite-generate-001",
      count: 1,
      seconds: 4,
      cost: 0.12
    });

    expect(bodyOf(callsTo(fetchMock, ":predictLongRunning")[0]!)).toEqual({
      instances: [
        {
          prompt: "Mascot waves the rice packet",
          image: { bytesBase64Encoded: "RnJhbWU=", mimeType: "image/png" }
        }
      ],
      parameters: {
        aspectRatio: "9:16",
        durationSeconds: 4,
        generateAudio: false,
        resolution: "720p",
        sampleCount: 1
      }
    });
    const polls = callsTo(fetchMock, ":fetchPredictOperation");
    expect(polls).toHaveLength(2);
    expect(bodyOf(polls[0]!)).toEqual({ operationName: OP });
  });

  it("throws MediaJobError with the operation's error", async () => {
    mockVeo({ error: { code: 3, message: "Image is not supported for this model" } });
    const error = await llm()
      .generateVideo("Mascot", { image: FRAME, pollIntervalMs: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaJobError);
    expect(error).toMatchObject({ providerCode: 3, jobId: OP, provider: "vertex" });
    expect((error as Error).message).toContain("Image is not supported");
  });

  it("throws MediaJobError when safety filters removed the video", async () => {
    mockVeo({ response: { raiMediaFilteredCount: 1, raiMediaFilteredReasons: ["Celebrity"] } });
    await expect(llm().generateVideo("Mascot", { pollIntervalMs: 1 })).rejects.toThrow(/Celebrity/);
  });

  it("throws MediaTimeoutError with the operation name when the job runs too long", async () => {
    mockVeo({}, Infinity);
    const error = await llm()
      .generateVideo("Mascot", { pollIntervalMs: 5, requestTimeout: 30 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaTimeoutError);
    expect((error as MediaTimeoutError).jobId).toBe(OP);
  });

  it("stops when the signal aborts", async () => {
    mockVeo({}, Infinity);
    const controller = new AbortController();
    const pending = llm().generateVideo("Mascot", {
      pollIntervalMs: 1000,
      signal: controller.signal
    });
    setTimeout(() => controller.abort(new Error("stopped")), 20);
    await expect(pending).rejects.toThrow("stopped");
  });

  it("refuses a model that is not a video model", async () => {
    mockGoogle(() => undefined);
    await expect(llm().generateVideo("Mascot", { model: "lyria-002" })).rejects.toThrow(
      /video generation/
    );
  });
});

describe("Vertex AI video: Gemini Omni", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a background interaction and checks it until completed", async () => {
    let checks = 0;
    const fetchMock = mockGoogle((url, init) => {
      if (url === INTERACTIONS && init.method === "POST") {
        return json({ id: "int-1", status: "in_progress" });
      }
      if (url === `${INTERACTIONS}/int-1` && init.method === "GET") {
        checks++;
        if (checks === 1) return json({ id: "int-1", status: "in_progress" });
        return json({
          id: "int-1",
          status: "completed",
          usage: { total_output_tokens: 5000 },
          steps: [
            { type: "thought" },
            {
              type: "model_output",
              content: [{ type: "video", mime_type: "video/mp4", data: "T21uaQ==" }]
            }
          ]
        });
      }
      return undefined;
    });

    const video = await llm().generateVideo("Mascot dances", {
      model: "gemini-omni-1.2-flash",
      image: FRAME,
      aspectRatio: "9:16",
      durationSeconds: 6,
      resolution: "720p",
      pollIntervalMs: 1
    });

    expect(video.data).toBe("T21uaQ==");
    expect(video.id).toBe("int-1");
    expect(video.usage).toMatchObject({
      model: "gemini-omni-1.2-flash",
      seconds: 6,
      output_tokens: 5000
    });
    expect(bodyOf(callsTo(fetchMock, "/interactions")[0]!)).toEqual({
      model: "gemini-omni-1.2-flash",
      background: true,
      input: [
        { type: "text", text: "Mascot dances" },
        { type: "image", data: "RnJhbWU=", mime_type: "image/png" }
      ],
      response_format: [
        {
          type: "video",
          delivery: "inline",
          aspect_ratio: "9:16",
          resolution: "720p",
          duration: "6s"
        }
      ],
      generation_config: { video_config: { task: "image_to_video" } }
    });
  });

  it("throws MediaJobError when the interaction fails", async () => {
    mockGoogle((url) =>
      url === INTERACTIONS
        ? json({ id: "int-2", status: "failed", error: { code: 3, message: "duration too long" } })
        : undefined
    );
    await expect(
      llm().generateVideo("Mascot", { model: "gemini-omni-1.2-flash", pollIntervalMs: 1 })
    ).rejects.toBeInstanceOf(MediaJobError);
  });
});
