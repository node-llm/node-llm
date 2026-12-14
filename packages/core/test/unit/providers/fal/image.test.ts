import { describe, it, expect, vi, afterEach } from "vitest";
import { FalQueue } from "../../../../src/providers/fal/Queue.js";
import { FalImage } from "../../../../src/providers/fal/Image.js";
import { QUEUE, bodyOf, mockFalQueue } from "./helpers.js";

const image = () => new FalImage(new FalQueue(QUEUE, "k", { pollIntervalMs: 1 }));

describe("FalImage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses flux-pro v1.1 by default and returns the first image with metadata", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/flux-pro",
      model: "fal-ai/flux-pro/v1.1",
      result: {
        images: [
          { url: "https://fal.media/1.jpg", content_type: "image/jpeg", width: 1024, height: 768 },
          { url: "https://fal.media/2.jpg", content_type: "image/jpeg" }
        ],
        seed: 42,
        has_nsfw_concepts: [false, false]
      }
    });

    const response = await image().execute({ prompt: "a necklace", size: "1024x768", n: 2 });

    expect(bodyOf(fetchMock)).toEqual({
      prompt: "a necklace",
      image_size: { width: 1024, height: 768 },
      num_images: 2
    });
    expect(response.url).toBe("https://fal.media/1.jpg");
    expect(response.mime_type).toBe("image/jpeg");
    expect(response.metadata).toMatchObject({
      request_id: "req-123",
      model: "fal-ai/flux-pro/v1.1",
      seed: 42,
      inference_time: 1.5,
      has_nsfw_concepts: [false, false]
    });
    expect((response.metadata!.images as unknown[]).length).toBe(2);
  });

  it("passes presets, source images, masks and fal-specific options through", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/flux-pro",
      model: "fal-ai/flux-pro/v1.1-ultra",
      result: { images: [{ url: "https://fal.media/x.png" }] }
    });

    await image().execute({
      model: "fal-ai/flux-pro/v1.1-ultra",
      prompt: "p",
      size: "landscape_16_9",
      images: ["https://example.com/src.png"],
      mask: "https://example.com/mask.png",
      quality: "hd",
      requestTimeout: 1000,
      seed: 7,
      aspect_ratio: "9:16",
      output_format: "png"
    });

    expect(bodyOf(fetchMock)).toEqual({
      prompt: "p",
      image_size: "landscape_16_9",
      image_url: "https://example.com/src.png",
      mask_url: "https://example.com/mask.png",
      seed: 7,
      aspect_ratio: "9:16",
      output_format: "png"
    });
  });

  it("sends several source images as image_urls", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/nano-banana",
      model: "fal-ai/nano-banana/edit",
      result: { images: [{ url: "https://fal.media/x.png" }] }
    });

    await image().execute({ model: "fal-ai/nano-banana/edit", prompt: "p", images: ["a", "b"] });

    expect(bodyOf(fetchMock).image_urls).toEqual(["a", "b"]);
  });

  it("returns base64 data when fal answers with a data URI", async () => {
    mockFalQueue({
      app: "fal-ai/flux",
      model: "fal-ai/flux/schnell",
      result: { images: [{ url: "data:image/png;base64,AAAA", content_type: "image/png" }] }
    });

    const response = await image().execute({ model: "fal-ai/flux/schnell", prompt: "p" });

    expect(response.url).toBeUndefined();
    expect(response.data).toBe("AAAA");
    expect(response.mime_type).toBe("image/png");
  });

  it("reads models that return a single `image`", async () => {
    mockFalQueue({
      app: "fal-ai/recraft-v3",
      result: { image: { url: "https://fal.media/r.webp", content_type: "image/webp" } }
    });

    const response = await image().execute({ model: "fal-ai/recraft-v3", prompt: "p" });

    expect(response.url).toBe("https://fal.media/r.webp");
  });

  it("throws a clear error when fal returns no image", async () => {
    mockFalQueue({ app: "fal-ai/flux", model: "fal-ai/flux/dev", result: { images: [] } });

    await expect(image().execute({ model: "fal-ai/flux/dev", prompt: "p" })).rejects.toThrow(
      "fal returned no image for request req-123 (fal-ai/flux/dev)"
    );
  });
});
