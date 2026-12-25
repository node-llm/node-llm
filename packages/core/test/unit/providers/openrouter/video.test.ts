import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { MediaJobError } from "../../../../src/media/MediaJob.js";
import { ConfigurationError } from "../../../../src/errors/index.js";
import { OpenRouterProvider } from "../../../../src/providers/openrouter/OpenRouterProvider.js";

const BASE = "https://openrouter.ai/api/v1";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function mockOpenRouter(final: Record<string, unknown>, pending = 1) {
  let checks = 0;
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    if (url === `${BASE}/videos` && init.method === "POST") {
      return json({ id: "vid_1", polling_url: `${BASE}/videos/vid_1`, status: "pending" }, 202);
    }
    if (url === `${BASE}/videos/vid_1`) {
      checks++;
      return json(
        checks <= pending ? { id: "vid_1", status: "in_progress" } : { id: "vid_1", ...final }
      );
    }
    if (url === `${BASE}/videos/vid_1/content?index=0`) {
      return new Response(Buffer.from("mp4 bytes"), { headers: { "Content-Type": "video/mp4" } });
    }
    return json({ error: { message: `unexpected ${url}` } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function llm() {
  return createLLM({
    provider: "openrouter",
    openrouterApiKey: "sk-or-test",
    mediaRetry: { delayMs: 1, maxDelayMs: 1 }
  });
}

describe("OpenRouter video", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a job with frame images, checks it and downloads the video", async () => {
    const fetchMock = mockOpenRouter({
      status: "completed",
      generation_id: "gen-1",
      usage: { cost: 0.8, is_byok: false }
    });

    const video = await llm().generateVideo("Mascot waves", {
      model: "google/veo-3.1-fast",
      image: "data:image/png;base64,Rmlyc3Q=",
      lastFrame: "data:image/png;base64,TGFzdA==",
      durationSeconds: 4,
      aspectRatio: "9:16",
      resolution: "720p",
      pollIntervalMs: 1
    });

    expect((await video.toBuffer()).toString()).toBe("mp4 bytes");
    expect(video.id).toBe("vid_1");
    expect(video.mimeType).toBe("video/mp4");
    expect(video.usage).toEqual({
      provider: "openrouter",
      model: "google/veo-3.1-fast",
      count: 1,
      seconds: 4,
      cost: 0.8
    });

    const [, init] = fetchMock.mock.calls[0]!;
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer sk-or-test" });
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({
      model: "google/veo-3.1-fast",
      prompt: "Mascot waves",
      duration: 4,
      resolution: "720p",
      aspect_ratio: "9:16",
      generate_audio: false,
      frame_images: [
        {
          type: "image_url",
          image_url: { url: "data:image/png;base64,Rmlyc3Q=" },
          frame_type: "first_frame"
        },
        {
          type: "image_url",
          image_url: { url: "data:image/png;base64,TGFzdA==" },
          frame_type: "last_frame"
        }
      ]
    });
  });

  for (const status of ["failed", "cancelled", "expired"]) {
    it(`throws MediaJobError when the job is ${status}`, async () => {
      mockOpenRouter({ status, error: "content policy" });
      const error = await llm()
        .generateVideo("Mascot", { model: "google/veo-3.1-fast", pollIntervalMs: 1 })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(MediaJobError);
      expect(error).toMatchObject({ providerCode: status, jobId: "vid_1" });
    });
  }

  it("retries a rate-limited start", async () => {
    let starts = 0;
    const base = mockOpenRouter({ status: "completed" }, 0);
    const inner = base.getMockImplementation()!;
    base.mockImplementation(async (input, init = {}) => {
      if (String(input) === `${BASE}/videos` && init.method === "POST" && ++starts === 1) {
        return json({ error: { message: "Rate limit exceeded" } }, 429);
      }
      return inner(input, init);
    });

    await llm().generateVideo("Mascot", { model: "google/veo-3.1-fast", pollIntervalMs: 1 });
    expect(starts).toBe(2);
  });

  it("needs a model", async () => {
    mockOpenRouter({ status: "completed" });
    await expect(llm().generateVideo("Mascot")).rejects.toBeInstanceOf(ConfigurationError);
  });

  it("lists video models with their prices", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          data: [
            {
              id: "google/veo-3.1-fast",
              supported_frame_images: ["first_frame", "last_frame"],
              supported_aspect_ratios: ["16:9", "9:16"],
              pricing_skus: { duration_seconds_without_audio: "0.08" }
            }
          ]
        })
      )
    );
    const models = await new OpenRouterProvider({ apiKey: "sk-or-test" }).listVideoModels();
    expect(models[0]).toMatchObject({
      id: "google/veo-3.1-fast",
      pricing_skus: { duration_seconds_without_audio: "0.08" }
    });
  });
});
