import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { ConfigurationError } from "../../../../src/errors/index.js";
import { KEY, json, mockGoogle } from "./helpers.js";

const reply = {
  candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "UA==" } }] } }]
};

describe("vertex provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("needs credentials", () => {
    expect(() => createLLM({ provider: "vertex", envFallback: false }).paint("x")).toThrow(
      /Vertex AI credentials not found/
    );
  });

  it("needs a project when the key has none", () => {
    const { project_id: _drop, ...key } = KEY;
    expect(() =>
      createLLM({ provider: "vertex", envFallback: false, vertexCredentials: JSON.stringify(key) })
    ).toThrow(ConfigurationError);
  });

  it("signs in with an access token instead of a key", async () => {
    const fetchMock = mockGoogle(() => json(reply));
    await createLLM({
      provider: "vertex",
      envFallback: false,
      vertexAccessToken: "ya29.given",
      vertexProject: "shop-project"
    }).paint("Mascot");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer ya29.given"
    });
  });

  it("runs one media job at a time with mediaConcurrency 1", async () => {
    let running = 0;
    let most = 0;
    mockGoogle(async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 10));
      running--;
      return json(reply);
    });
    const llm = createLLM({
      provider: "vertex",
      vertexCredentials: JSON.stringify({ ...KEY, project_id: "one-at-a-time" }),
      mediaConcurrency: 1
    });
    await Promise.all([llm.paint("a"), llm.paint("b"), llm.paint("c")]);
    expect(most).toBe(1);
  });
});
