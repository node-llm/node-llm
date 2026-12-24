---
layout: default
title: Image Generation
nav_order: 7
parent: Core Features
description: Create photorealistic images and digital art from text descriptions using DALL-E, Imagen, and other integrated image models.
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

Generate images from text descriptions using models like DALL-E, Imagen, and others.

## Basic Usage

The simplest way is using `NodeLLM.paint(prompt)`.

```ts
// Uses default model (e.g. dall-e-3)
const image = await NodeLLM.paint("A red panda coding");

console.log(`Image URL: ${image}`); // Acts as a string URL
```

## Choosing Models & Sizes

Customize the model and dimensions.

```ts
const image = await NodeLLM.paint("A red panda coding", {
  model: "dall-e-3",
  size: "1024x1792", // Portrait
  quality: "hd" // DALL-E 3 specific
});
```

Gemini image models take `aspectRatio` and `imageSize` instead of `size`. Supported sizes vary by model. Check your provider's documentation.

## Working with the Image Object

The return value is a `GeneratedImage` object which behaves like a URL string but contains rich metadata and helper methods.

```ts
const image = await NodeLLM.paint("A landscape");

// Metadata
console.log(image.url); // "https://..."
console.log(image.revisedPrompt); // "A photorealistic landscape..." (DALL-E 3)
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

To modify a picture you already have, pass it in `images` (one or more files) on a model that supports editing, such as DALL-E 2. Add a `mask` to limit the change to specific areas.

```ts
const image = await NodeLLM.paint("Add a hat to the person", {
  model: "gpt-image-1",
  images: ["portrait.png"], // The source image
  mask: "portrait-mask.png"    // Optional mask
});
```

`images` accepts local file paths, URLs, or base64 strings.

### Image Variations

If you omit the prompt, the model will generate variations of the provided image.

```ts
const image = await NodeLLM.paint("", {
  model: "gpt-image-1",
  images: ["logo.png"]
});
```

