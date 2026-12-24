import { describe, it, expect, vi, beforeEach, Mock } from "vitest";
import { OpenAIImage } from "../../../../src/providers/openai/Image.js";
import { createLLM } from "../../../../src/index.js";
import { BinaryUtils } from "../../../../src/utils/Binary.js";
import { fetchWithTimeout } from "../../../../src/utils/fetch.js";

vi.mock("../../../../src/utils/fetch.js", () => ({
  fetchWithTimeout: vi.fn()
}));

vi.mock("../../../../src/utils/Binary.js", () => ({
  BinaryUtils: {
    toBase64: vi.fn(),
    base64ToBlob: vi.fn(),
    base64ToBuffer: vi.fn()
  }
}));

describe("OpenAIImage", () => {
  const provider = new OpenAIImage("https://api.openai.com/v1", "test-key");

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should perform standard image generation", async () => {
    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ url: "https://image.url" }] })
    });

    const response = await provider.execute({
      prompt: "a cat"
    });

    expect(response.url).toBe("https://image.url");
    const [url, options] = (fetchWithTimeout as Mock).mock.calls[0];
    expect(url).toContain("/images/generations");
    const body = JSON.parse(options.body);
    expect(body.model).toBe("gpt-image-2.6-flare");
    expect(body).not.toHaveProperty("quality");
  });

  it.each([
    ["gpt-image-2.6-flare", "standard", "medium"],
    ["gpt-image-2.6-flare", "hd", "high"],
    ["gpt-image-2.6-sunburst", "max", "max"],
    ["dall-e-3", undefined, "standard"],
    ["dall-e-3", "hd", "hd"],
    ["my-gateway-model", undefined, "standard"]
  ])("should send %s with quality %s as %s", async (model, quality, sent) => {
    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ b64_json: "aW1n" }] })
    });

    const response = await provider.execute({ prompt: "a cat", model, quality });

    expect(response.data).toBe("aW1n");
    const body = JSON.parse((fetchWithTimeout as Mock).mock.calls[0]![1].body);
    expect(body.model).toBe(model);
    expect(body.quality).toBe(sent);
  });

  it("should use a live default model for paint() and for edits through paint()", async () => {
    (BinaryUtils.toBase64 as Mock).mockResolvedValue({ data: "base64data", mimeType: "image/png" });
    (BinaryUtils.base64ToBlob as Mock).mockReturnValue(new Blob(["data"], { type: "image/png" }));
    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ b64_json: "aW1n" }] })
    });
    const llm = createLLM({ provider: "openai", openaiApiKey: "test-key" });

    const image = await llm.paint("a cat");
    await llm.paint("add a hat", { images: ["source.png"] });

    expect(image.isBase64).toBe(true);
    const [generation, edit] = (fetchWithTimeout as Mock).mock.calls;
    expect(JSON.parse(generation![1].body).model).toBe("gpt-image-2.6-flare");
    expect(edit![0]).toContain("/images/edits");
    expect(edit![1].body.get("model")).toBe("gpt-image-2.6-flare");
  });

  it("should perform image edits when images are provided", async () => {
    (BinaryUtils.toBase64 as Mock).mockResolvedValue({ data: "base64data", mimeType: "image/png" });
    (BinaryUtils.base64ToBlob as Mock).mockReturnValue(new Blob(["data"], { type: "image/png" }));

    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ url: "https://edited.url" }] })
    });

    const response = await provider.execute({
      prompt: "add a hat",
      images: ["source.png"]
    });

    expect(response.url).toBe("https://edited.url");
    const [url, options] = (fetchWithTimeout as Mock).mock.calls[0];
    expect(url).toContain("/images/edits");
    expect(options.body).toBeInstanceOf(FormData);
    expect(options.body.get("model")).toBe("gpt-image-2.6-flare");
  });

  it("should perform image variations when no prompt is provided", async () => {
    (BinaryUtils.toBase64 as Mock).mockResolvedValue({ data: "base64data", mimeType: "image/png" });
    (BinaryUtils.base64ToBlob as Mock).mockReturnValue(new Blob(["data"], { type: "image/png" }));

    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ url: "https://variation.url" }] })
    });

    const response = await provider.execute({
      prompt: "",
      images: ["source.png"]
    });

    expect(response.url).toBe("https://variation.url");
    const [url] = (fetchWithTimeout as Mock).mock.calls[0];
    expect(url).toContain("/images/variations");
  });

  it("should include mask in edits if provided", async () => {
    (BinaryUtils.toBase64 as Mock).mockResolvedValue({ data: "base64data", mimeType: "image/png" });
    (BinaryUtils.base64ToBlob as Mock).mockReturnValue(new Blob(["data"], { type: "image/png" }));

    (fetchWithTimeout as Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: [{ url: "https://masked.url" }] })
    });

    await provider.execute({
      prompt: "fill this",
      images: ["source.png"],
      mask: "mask.png"
    });

    const [, options] = (fetchWithTimeout as Mock).mock.calls[0];
    expect(options.body.get("mask")).toBeDefined();
  });
});
