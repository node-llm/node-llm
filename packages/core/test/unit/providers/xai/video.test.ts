import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { MediaJobError } from "../../../../src/media/MediaJob.js";

const BASE = "https://api.x.ai/v1";
const LINK = "https://vidgen.x.ai/abc/video.mp4";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function mockXAI(final: Record<string, unknown>, file = () => new Response(Buffer.from("mp4"))) {
  let checks = 0;
  const fetchMock = vi.fn(async (input: string | URL | Request, _init: RequestInit = {}) => {
    const url = String(input);
    if (url === `${BASE}/videos/generations`) return json({ request_id: "req_1" });
    if (url === `${BASE}/videos/req_1`) {
      return checks++ ? json(final) : json({ status: "pending", progress: 10 }, 202);
    }
    if (url === LINK) return file();
    return json({ error: { message: `unexpected ${url}` } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const DONE = {
  status: "done",
  video: { url: LINK, duration: 8, respect_moderation: true },
  usage: { cost_in_usd_ticks: 4_000_000_000 }
};
const llm = () =>
  createLLM({
    provider: "xai",
    xaiApiKey: "xai-test",
    mediaRetry: { attempts: 2, delayMs: 1, maxDelayMs: 1 }
  });
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));

describe("xAI video", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a job, checks it, and downloads the video without the API key", async () => {
    const fetchMock = mockXAI(DONE);
    const video = await llm().generateVideo("Mascot waves", {
      image: "data:image/png;base64,Rmlyc3Q=",
      lastFrame: "https://example.com/last.png",
      durationSeconds: 8,
      aspectRatio: "9:16",
      resolution: "720p",
      pollIntervalMs: 1
    });

    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual({
      model: "grok-imagine-video-1.5",
      prompt: "Mascot waves",
      image: { url: "data:image/png;base64,Rmlyc3Q=" },
      last_frame: { url: "https://example.com/last.png" },
      duration: 8,
      aspect_ratio: "9:16",
      resolution: "720p",
      generate_audio: false
    });
    const download = fetchMock.mock.calls.find(([url]) => url === LINK)!;
    expect(JSON.stringify(download[1]?.headers ?? {})).not.toContain("xai-test");
    expect((await video.toBuffer()).toString()).toBe("mp4");
    expect(video.usage).toEqual({
      provider: "xai",
      model: "grok-imagine-video-1.5",
      count: 1,
      seconds: 8,
      cost: 0.4
    });
  });

  it("leaves generate_audio out for models that do not document it", async () => {
    const fetchMock = mockXAI(DONE);
    await llm().generateVideo("x", { model: "grok-imagine-video", pollIntervalMs: 1 });
    expect(bodyOf(fetchMock.mock.calls[0]!)).not.toHaveProperty("generate_audio");
  });

  it("returns the link when a finished, charged video cannot be downloaded", async () => {
    mockXAI(DONE, () => new Response("gone", { status: 404 }));
    const video = await llm().generateVideo("x", { pollIntervalMs: 1 });
    expect(video.data).toBeUndefined();
    expect(video.url).toBe(LINK);
  });

  it.each([
    [
      { status: "failed", error: { code: "invalid_argument", message: "Bad prompt" } },
      "invalid_argument",
      "Bad prompt"
    ],
    [
      { status: "done", video: { url: "", respect_moderation: false } },
      "filtered",
      "held back by moderation"
    ]
  ])("reports a job that made no video: %j", async (final, code, message) => {
    mockXAI(final);
    const error = await llm()
      .generateVideo("x", { pollIntervalMs: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaJobError);
    expect(error).toMatchObject({ provider: "xai", jobId: "req_1", providerCode: code });
    expect((error as Error).message).toContain(message);
  });
});
