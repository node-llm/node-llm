---
layout: default
title: Image Generation
nav_order: 7
parent: Core Features
description: Create photorealistic images and digital art from text descriptions using GPT Image, Imagen, and other integrated image models.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.0.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

Generate images from text descriptions using models like GPT Image, Imagen, and others.

## Basic Usage

The simplest way is using `NodeLLM.paint(prompt)`.

```ts
// Uses the provider's default model (gpt-image-2.6-flare on OpenAI)
const image = await NodeLLM.paint("A red panda coding");

await image.save("./panda.png");
```

> **OpenAI returns image data, not a link.** The GPT Image models always return base64, so `image.url` is `undefined` and `String(image)` is empty. Use `save()`, `toBuffer()`, `toStream()` or `image.data`, which work for every provider. OpenAI shut down DALL-E 2 and 3, the models that returned links, on 2026-05-12.
{: .note }

## Choosing Models & Sizes

Customize the model and dimensions.

```ts
const image = await NodeLLM.paint("A red panda coding", {
  model: "gpt-image-2.6-sunburst", // Finer detail than the default
  size: "1024x1536", // Portrait
  quality: "high",
  requestTimeout: 120_000 // Higher qualities take longer
});
```

GPT Image models take `quality` as `low`, `medium`, `high`, `xhigh`, `max` or `auto`. Without it, OpenAI chooses, and higher qualities cost more. DALL-E's `standard` and `hd` are sent to them as `medium` and `high`, so older code keeps working.

A detailed picture can take longer than the default 30-second request timeout. Raise `requestTimeout` if you see timeouts.

Gemini image models take `aspectRatio` and `imageSize` instead of `size`. Supported sizes vary by model. Check your provider's documentation.

## Working with the Image Object

The return value is a `GeneratedImage` object which behaves like a URL string when the provider returns a link, and contains rich metadata and helper methods.

```ts
const image = await NodeLLM.paint("A landscape");

// Metadata
console.log(image.url); // "https://...", or undefined when the provider returns data
console.log(image.revisedPrompt); // The rewritten prompt, if the provider returns one
console.log(image.mimeType); // "image/png"

// Check if it's base64 (some providers return data, not URLs)
if (image.isBase64) {
  console.log("Image data received directly.");
}
```

## Saving & Processing

You can easily save the image or get its raw buffer for further processing (e.g., uploading to S3).

```ts
// Save to disk
await image.save("./output.png");

// Get raw buffer (works for both URL and Base64 source)
const buffer = await image.toBuffer();
console.log(`Size: ${buffer.length} bytes`);

// Stream it (e.g. to HTTP response)
const stream = await image.toStream();
stream.pipe(process.stdout);
```

## Editing Existing Images

<span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.16.0+</span>

To modify a picture you already have, pass it in `images` (one or more files) on a model that supports editing, such as `gpt-image-2.6-sunburst`. Add a `mask` to limit the change to specific areas.

```ts
const image = await NodeLLM.paint("Add a hat to the person", {
  model: "gpt-image-2.6-sunburst",
  images: ["portrait.png"], // The source image
  mask: "portrait-mask.png"    // Optional mask
});
```

`images` accepts local file paths, URLs, or base64 strings.

### Image Variations

OpenAI's variations endpoint worked only with DALL-E 2, which is shut down. Ask for a variation as an edit instead:

```ts
const image = await NodeLLM.paint("Draw a variation of this logo in the same style", {
  model: "gpt-image-2.6-sunburst",
  images: ["logo.png"]
});
```

