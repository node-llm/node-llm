import { describe, it, expect } from "vitest";
import { handleOpenAIError } from "../../../../src/providers/openai/Errors.js";
import {
  BadRequestError,
  AuthenticationError,
  RateLimitError,
  ServerError
} from "../../../../src/errors/index.js";

describe("OpenAI Errors", () => {
  it("should handle 400 Bad Request", async () => {
    const response = new Response(JSON.stringify({ error: { message: "Invalid parameter" } }), {
      status: 400
    });
    await expect(handleOpenAIError(response, "test-model")).rejects.toThrow(BadRequestError);
  });

  it("should handle 401 Unauthorized", async () => {
    const response = new Response(JSON.stringify({ error: { message: "Incorrect API key" } }), {
      status: 401
    });
    await expect(handleOpenAIError(response, "test-model")).rejects.toThrow(AuthenticationError);
  });

  it.each([
    ["Rate limit reached for gpt-4o. Please try again in 1.898s.", 1.898],
    ["Rate limit reached for gpt-4o. Please try again in 20ms.", 0.02],
    ["Rate limit reached for gpt-4o. Please try again in 7m12s.", 432],
    ["Rate limit reached. Please retry after 3 seconds.", 3]
  ])("reads the retry delay from the message %s", async (message, seconds) => {
    const response = new Response(JSON.stringify({ error: { message } }), { status: 429 });
    const error = await handleOpenAIError(response, "test-model").catch((e) => e);
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.retryAfter).toBeCloseTo(seconds, 6);
  });

  it("leaves the retry delay unset when the message names none", async () => {
    const response = new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), {
      status: 429
    });
    const error = await handleOpenAIError(response, "test-model").catch((e) => e);
    expect(error.retryAfter).toBeUndefined();
  });

  it("should handle 429 Rate Limit", async () => {
    const response = new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), {
      status: 429
    });
    await expect(handleOpenAIError(response, "test-model")).rejects.toThrow(RateLimitError);
  });

  it("should handle generic 500 error", async () => {
    const response = new Response(JSON.stringify({ error: { message: "Internal server error" } }), {
      status: 500
    });
    await expect(handleOpenAIError(response, "test-model")).rejects.toThrow(ServerError);
  });
});
