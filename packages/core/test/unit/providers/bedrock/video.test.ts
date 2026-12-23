import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { ConfigurationError, ModelCapabilityError } from "../../../../src/errors/index.js";
import { MediaJobError } from "../../../../src/media/MediaJob.js";

const BASE = "https://bedrock-runtime.us-west-2.amazonaws.com";
const ARN = "arn:aws:bedrock:us-west-2:123456789012:async-invoke/abc123";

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

const llm = (extra = {}) =>
  createLLM({
    provider: "bedrock",
    bedrockRegion: "us-west-2",
    bedrockAccessKeyId: "AKIDEXAMPLE",
    bedrockSecretAccessKey: "secret",
    bedrockVideoS3Uri: "s3://shop-videos/out",
    mediaRetry: { delayMs: 1, maxDelayMs: 1 },
    ...extra
  });
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
const completed = () =>
  json({
    invocationArn: ARN,
    status: "Completed",
    outputDataConfig: { s3OutputDataConfig: { s3Uri: "s3://shop-videos/out/abc123" } }
  });

describe("Bedrock video", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts a Ray2 job, checks it by its encoded ARN, and returns its S3 address", async () => {
    const fetchMock = mockFetch(
      () => json({ invocationArn: ARN }),
      () => json({ invocationArn: ARN, status: "InProgress" }),
      completed
    );
    const video = await llm().generateVideo("Pan across the stall", {
      image: "data:image/png;base64,Rmlyc3Q=",
      durationSeconds: 9,
      aspectRatio: "16:9",
      resolution: "720p",
      pollIntervalMs: 1
    });

    const status = `${BASE}/async-invoke/${encodeURIComponent(ARN)}`;
    expect(fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`)).toEqual([
      `POST ${BASE}/async-invoke`,
      `GET ${status}`,
      `GET ${status}`
    ]);
    expect(bodyOf(fetchMock.mock.calls[0]!)).toEqual({
      modelId: "luma.ray-v2:0",
      clientRequestToken: expect.any(String),
      modelInput: {
        prompt: "Pan across the stall",
        duration: "9s",
        aspect_ratio: "16:9",
        resolution: "720p",
        keyframes: {
          frame0: {
            type: "image",
            source: { type: "base64", media_type: "image/png", data: "Rmlyc3Q=" }
          }
        }
      },
      outputDataConfig: { s3OutputDataConfig: { s3Uri: "s3://shop-videos/out" } }
    });
    for (const [, init] of fetchMock.mock.calls) {
      expect((init!.headers as Record<string, string>).authorization).toContain("AWS4-HMAC-SHA256");
    }
    expect(video.url).toBe("s3://shop-videos/out/abc123");
    expect(video.id).toBe(ARN);
    expect(video.usage).toMatchObject({ provider: "bedrock", count: 1, seconds: 9 });
  });

  it("retries a throttled start with the same token, so no second job starts", async () => {
    const fetchMock = mockFetch(
      () => json({ message: "Too many requests" }, 429),
      () => json({ invocationArn: ARN }),
      completed
    );
    await llm().generateVideo("x", { pollIntervalMs: 1 });
    const [first, second] = fetchMock.mock.calls;
    expect(bodyOf(second!).clientRequestToken).toBe(bodyOf(first!).clientRequestToken);
  });

  it("reports a failed job", async () => {
    mockFetch(
      () => json({ invocationArn: ARN }),
      () => json({ invocationArn: ARN, status: "Failed", failureMessage: "No access to bucket" })
    );
    const error = await llm()
      .generateVideo("x")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MediaJobError);
    expect(error).toMatchObject({ jobId: ARN, providerCode: "Failed" });
    expect((error as Error).message).toContain("No access to bucket");
  });

  it("needs an S3 address and a video model before sending anything", async () => {
    const fetchMock = mockFetch(completed);
    await expect(llm({ bedrockVideoS3Uri: undefined }).generateVideo("x")).rejects.toBeInstanceOf(
      ConfigurationError
    );
    await expect(
      llm().generateVideo("x", { model: "amazon.nova-reel-v1:1" })
    ).rejects.toBeInstanceOf(ModelCapabilityError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
