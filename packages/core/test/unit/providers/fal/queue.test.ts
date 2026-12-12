import { describe, it, expect, vi, afterEach } from "vitest";
import { FalQueue, FalTimeoutError } from "../../../../src/providers/fal/Queue.js";
import {
  AuthenticationError,
  BadRequestError,
  ConfigurationError,
  RateLimitError,
  ServerError,
  APIError
} from "../../../../src/errors/index.js";
import { QUEUE, json, mockFalQueue } from "./helpers.js";

const fast = { pollIntervalMs: 1, maxPollIntervalMs: 2 };

describe("FalQueue", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("submits, polls until COMPLETED and fetches the result", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/flux-pro",
      model: "fal-ai/flux-pro/v1.1",
      pending: 2,
      result: { images: [{ url: "https://fal.media/a.jpg" }] }
    });
    const queue = new FalQueue(QUEUE, "fal-key", fast);

    const result = await queue.run("fal-ai/flux-pro/v1.1", { prompt: "x" }, { timeoutMs: 5000 });

    expect(result).toEqual({
      requestId: "req-123",
      data: { images: [{ url: "https://fal.media/a.jpg" }] },
      inferenceTime: 1.5
    });
    const calls = fetchMock.mock.calls.map(([url, init]) => `${init?.method} ${url}`);
    expect(calls).toEqual([
      `POST ${QUEUE}/fal-ai/flux-pro/v1.1`,
      `GET ${QUEUE}/fal-ai/flux-pro/requests/req-123/status`,
      `GET ${QUEUE}/fal-ai/flux-pro/requests/req-123/status`,
      `GET ${QUEUE}/fal-ai/flux-pro/requests/req-123/status`,
      `GET ${QUEUE}/fal-ai/flux-pro/requests/req-123`
    ]);
    for (const [, init] of fetchMock.mock.calls) {
      expect((init?.headers as Record<string, string>).Authorization).toBe("Key fal-key");
    }
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ prompt: "x" });
  });

  it("does not send the key to status URLs on another host", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      if (init.method === "POST") {
        return json({
          request_id: "r1",
          status_url: "https://evil.example.com/status",
          response_url: "https://evil.example.com/result",
          cancel_url: "https://evil.example.com/cancel"
        });
      }
      if (url.endsWith("/status")) return json({ status: "COMPLETED" });
      return json({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    await new FalQueue(QUEUE, "fal-key", fast).run("fal-ai/whisper", {});

    const urls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(urls).toEqual([
      `${QUEUE}/fal-ai/whisper`,
      `${QUEUE}/fal-ai/whisper/requests/r1/status`,
      `${QUEUE}/fal-ai/whisper/requests/r1`
    ]);
  });

  it("rejects model ids that are not fal ids", async () => {
    const queue = new FalQueue(QUEUE, "k", fast);
    await expect(queue.run("flux", {})).rejects.toThrow(ConfigurationError);
    await expect(queue.run("fal-ai/../admin", {})).rejects.toThrow(ConfigurationError);
    await expect(queue.run("https://x.y/z", {})).rejects.toThrow(ConfigurationError);
  });

  it("cancels the request and throws FalTimeoutError when time runs out", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/flux",
      model: "fal-ai/flux/dev",
      pending: 1_000_000,
      result: {}
    });
    const queue = new FalQueue(QUEUE, "k", { pollIntervalMs: 5, maxPollIntervalMs: 5 });

    const error = await queue.run("fal-ai/flux/dev", {}, { timeoutMs: 40 }).catch((e) => e);

    expect(error).toBeInstanceOf(FalTimeoutError);
    expect(error.code).toBe("FAL_TIMEOUT");
    expect(error.requestId).toBe("req-123");
    expect(error.message).toContain("req-123");
    const cancel = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/cancel"));
    expect(cancel?.[1]?.method).toBe("PUT");
  });

  it("maps a failed result to a typed error", async () => {
    mockFalQueue({
      app: "fal-ai/flux",
      model: "fal-ai/flux/dev",
      result: {},
      statusExtra: { error: "Invalid image size", error_type: "validation_error" },
      extra: (url, init) =>
        url.endsWith("/requests/req-123") && init.method === "GET"
          ? json({ detail: [{ loc: ["body", "image_size"], msg: "Invalid image size" }] }, 422)
          : undefined
    });

    const error = await new FalQueue(QUEUE, "k", fast).run("fal-ai/flux/dev", {}).catch((e) => e);

    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toBe("body.image_size: Invalid image size");
    expect(error.provider).toBe("fal");
  });

  it("throws when fal marks the request COMPLETED with an error", async () => {
    mockFalQueue({
      app: "fal-ai/flux",
      model: "fal-ai/flux/dev",
      result: {},
      statusExtra: { error: "Model crashed" }
    });

    const error = await new FalQueue(QUEUE, "k", fast).run("fal-ai/flux/dev", {}).catch((e) => e);

    expect(error).toBeInstanceOf(APIError);
    expect(error.message).toBe("fal request req-123 failed: Model crashed");
  });

  it.each([
    [401, AuthenticationError],
    [403, AuthenticationError],
    [400, BadRequestError],
    [429, RateLimitError],
    [500, ServerError]
  ])("maps a %i on submit to %s", async (status, ErrorType) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ detail: "nope" }, status))
    );
    const error = await new FalQueue(QUEUE, "k", fast).run("fal-ai/flux/dev", {}).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorType);
    expect(error.message).toBe("nope");
  });
});
