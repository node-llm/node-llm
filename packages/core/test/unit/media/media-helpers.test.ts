import { afterEach, describe, expect, it, vi } from "vitest";
import { ConcurrencyLimit } from "../../../src/media/ConcurrencyLimit.js";
import { sharedLimit } from "../../../src/media/sharedLimit.js";
import { withMediaRetry } from "../../../src/media/MediaRetry.js";
import {
  BadRequestError,
  InsufficientQuotaError,
  RateLimitError,
  ServerError
} from "../../../src/errors/index.js";
import { createLLM } from "../../../src/llm.js";
import { UnsupportedFeatureError } from "../../../src/errors/index.js";

describe("ConcurrencyLimit", () => {
  it("runs one job at a time when the limit is 1, in order", async () => {
    const limit = new ConcurrencyLimit(1);
    let running = 0;
    let most = 0;
    const order: number[] = [];
    const job = (n: number) => async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push(n);
      running--;
      return n;
    };

    await expect(Promise.all([1, 2, 3].map((n) => limit.run(job(n))))).resolves.toEqual([1, 2, 3]);
    expect(most).toBe(1);
    expect(order).toEqual([1, 2, 3]);
  });

  it("frees the slot when a job fails, and drops a waiting job whose signal aborts", async () => {
    const limit = new ConcurrencyLimit(1);
    await expect(limit.run(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");

    let release!: () => void;
    const first = limit.run(() => new Promise<void>((resolve) => (release = resolve)));
    const controller = new AbortController();
    const waiting = limit.run(async () => "never", controller.signal);
    controller.abort(new Error("gave up"));
    await expect(waiting).rejects.toThrow("gave up");
    release();
    await first;
    await expect(limit.run(async () => "next")).resolves.toBe("next");
  });

  it("is shared by account and maximum", () => {
    expect(sharedLimit("vertex:a", 1)).toBe(sharedLimit("vertex:a", 1));
    expect(sharedLimit("vertex:a", 2)).not.toBe(sharedLimit("vertex:b", 2));
    expect(sharedLimit("vertex:a", undefined)).toBeUndefined();
  });
});

describe("withMediaRetry", () => {
  afterEach(() => vi.useRealTimers());

  it("retries rate limits and server errors up to the attempts", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new RateLimitError("slow down", {}))
      .mockRejectedValueOnce(new ServerError("oops", 500, {}))
      .mockResolvedValue("ok");
    await expect(withMediaRetry(call, { delayMs: 1 })).resolves.toBe("ok");
    expect(call).toHaveBeenCalledTimes(3);

    const always = vi.fn().mockRejectedValue(new ServerError("down", 503, {}));
    await expect(withMediaRetry(always, { attempts: 2, delayMs: 1 })).rejects.toThrow("down");
    expect(always).toHaveBeenCalledTimes(2);
  });

  it("does not retry a bad request or an empty account", async () => {
    for (const error of [new BadRequestError("bad", {}), new InsufficientQuotaError("broke", {})]) {
      const call = vi.fn().mockRejectedValue(error);
      await expect(withMediaRetry(call, { delayMs: 1 })).rejects.toBe(error);
      expect(call).toHaveBeenCalledTimes(1);
    }
  });

  it("waits out a longer Retry-After", async () => {
    vi.useFakeTimers();
    const call = vi
      .fn()
      .mockRejectedValueOnce(new RateLimitError("slow down", {}, "vertex", "m", 3))
      .mockResolvedValue("ok");
    const result = withMediaRetry(call, { delayMs: 10 });
    await vi.advanceTimersByTimeAsync(2900);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    await expect(result).resolves.toBe("ok");
  });
});

describe("media on providers without it", () => {
  it("throws UnsupportedFeatureError", async () => {
    const llm = createLLM({ provider: "anthropic", anthropicApiKey: "sk-ant-test" });
    await expect(llm.generateVideo("x", { assumeModelExists: true })).rejects.toBeInstanceOf(
      UnsupportedFeatureError
    );
    await expect(llm.generateMusic("x", { assumeModelExists: true })).rejects.toBeInstanceOf(
      UnsupportedFeatureError
    );
  });
});
