import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { ModelCapabilityError } from "../../../../src/errors/index.js";
import { PricingRegistry } from "../../../../src/models/PricingRegistry.js";

vi.mock("dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.215.14", family: 4 }])
}));

const resource = "https://my-resource.services.ai.azure.com";
const PNG = "data:image/png;base64,UA==";

function stub() {
  const fetch = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({
          data: [{ b64_json: "UA==" }],
          usage: { input_tokens: 5, output_tokens: 9 }
        })
      )
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const azure = (azureApiBase: string, options = {}) =>
  createLLM({
    provider: "azure",
    envFallback: false,
    azureApiKey: "key",
    azureApiBase,
    ...options
  });

afterEach(() => vi.unstubAllGlobals());

describe("paint() on Azure", () => {
  it("draws on a deployment, signed with the resource's key", async () => {
    const fetch = stub();
    PricingRegistry.register("azure", "gpt-image-2", { media: { per_image: 0.05 } });
    const image = await azure(resource, {
      azureDeployments: { posters: "gpt-image-2" }
    }).paint("A cat", { model: "posters", quality: "standard" });

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(
      `${resource}/openai/deployments/posters/images/generations?api-version=2025-04-01-preview`
    );
    expect(init.headers).toEqual({ "api-key": "key", "Content-Type": "application/json" });
    expect(JSON.parse(String(init.body))).toEqual({
      model: "posters",
      prompt: "A cat",
      size: "1024x1024",
      quality: "medium",
      n: 1
    });
    expect(image.data).toBe("UA==");
    expect(image.usage).toMatchObject({
      provider: "azure",
      model: "posters",
      input_tokens: 5,
      cost: 0.05
    });
  });

  it("uses the v1 address when that is the one given", async () => {
    const fetch = stub();
    await azure(`${resource}/openai/v1`).paint("A cat", { model: "gpt-image-2" });
    expect(fetch.mock.calls[0]![0]).toBe(
      `${resource}/openai/v1/images/generations?api-version=preview`
    );
  });

  it("edits a picture with a multipart request", async () => {
    const fetch = stub();
    await azure(resource).paint("Add a hat", { model: "gpt-image-2", images: [PNG], mask: PNG });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toContain("/openai/deployments/gpt-image-2/images/edits?api-version=");
    expect(init.headers).toEqual({ "api-key": "key" });
    const form = init.body as FormData;
    expect(form.get("prompt")).toBe("Add a hat");
    expect(form.get("image")).toBeInstanceOf(Blob);
    expect(form.get("mask")).toBeInstanceOf(Blob);
  });

  it("draws on the deployment in the address, and not on a chat one", async () => {
    const fetch = stub();
    const classic = "https://my-resource.openai.azure.com/openai/deployments";
    await azure(`${classic}/team-gpt-image-2`).paint("A cat");
    await azure(`${classic}/my-gpt?api-version=2024-10-21`, {
      azureDeployments: { "my-gpt": "gpt-5.4" }
    }).paint("A cat", { model: "gpt-image-2" });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `${classic}/team-gpt-image-2/images/generations?api-version=2025-04-01-preview`,
      `${classic}/gpt-image-2/images/generations?api-version=2025-04-01-preview`
    ]);
  });

  it("refuses a chat model", async () => {
    stub();
    await expect(azure(resource).paint("A cat", { model: "gpt-4o" })).rejects.toBeInstanceOf(
      ModelCapabilityError
    );
  });
});
