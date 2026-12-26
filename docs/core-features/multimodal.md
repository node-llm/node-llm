---
layout: default
title: Multi-modal
parent: Core Features
nav_order: 2
description: Go beyond text. Learn how to pass images, audio, video, and documents to modern models using NodeLLM’s unified file handling system.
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

Modern LLMs can understand more than just text. `NodeLLM` provides a unified way to pass images, audio, video, and documents to models that support them.

---

## Quick Start

```ts
// Single file
await chat.ask("What's in this image?", { files: ["photo.jpg"] });

// Multiple files
await chat.ask("Analyze these", { 
  files: ["diagram.png", "report.pdf", "meeting.mp3"] 
});

// URL or local path
await chat.ask("Describe this", { files: ["https://example.com/image.png"] });
```

---

## Provider Support

| Provider | Images | PDFs | Audio | Video |
| :--- | :--- | :--- | :--- | :--- |
| **Gemini**, **Vertex AI** (Gemini models) | ✅ | ✅ | ✅ | ✅ |
| **Anthropic**, **Vertex AI** (Claude models) | ✅ | ✅ | ❌ | ❌ |
| **OpenAI** | ✅ | ❌ | ✅ on `gpt-6.3-astra` and the `gpt-audio` models | ❌ |
| **Amazon Bedrock** | ✅ | ❌ | ❌ | ❌ |
| **Mistral** | ✅ on `mistral-5-flash` and the Ministral models | ❌ | ✅ on Voxtral models | ❌ |
| **xAI**, **DeepSeek** (`deepseek-flash`), **OpenRouter**, **Ollama**, **Azure AI Foundry** | ✅ on vision models | ❌ | ❌ | ❌ |

Text and code files work everywhere, since NodeLLM sends them as text. The table is what NodeLLM can send today: some providers take PDFs in a format it doesn't use yet. For those, extract the text first.

---

## Smart File Handling

You can pass local paths or URLs directly to the `ask` or `stream` method using the `files` (or `images`) option. `NodeLLM` automatically detects the file type and formats it correctly for the specific provider.

**Supported File Types:**

- **Images**: `.jpg`, `.jpeg`, `.png`, `.gif`, `.webp`
- **Videos**: `.mp4`, `.mpeg`, `.mov`
- **Audio**: `.wav`, `.mp3`
- **Documents**: `.pdf`, `.csv`, `.json`, `.xml`, `.md`, `.txt`
- **Code**: `.js`, `.ts`, `.py`, `.rb`, `.go`, etc.

---

## Working with Images (Vision)

Vision-capable models (like `gpt-6.2-sol`, `claude-sonnet-5-6`, `gemini-pro-latest`) can analyze images.

```ts
const chat = NodeLLM.chat("gpt-6.2-sol");

// Analyze a local image
await chat.ask("What's in this image?", {
  files: ["./screenshot.png"]
});

// Analyze an image from a URL
await chat.ask("Describe this logo", {
  files: ["https://example.com/logo.png"]
});

// Compare multiple images
await chat.ask("Compare the design of these two apps", {
  files: ["./v1-screenshot.png", "./v2-screenshot.png"]
});
```

---

## Working with Audio

Audio-capable models (like `gemini-flash-latest`) can listen to audio files and answer questions about them.

```ts
const chat = NodeLLM.chat("gemini-flash-latest");

// Summarize a meeting recording
await chat.ask("Summarize the key decisions in this meeting", {
  files: ["./meeting.mp3"]
});

// Transcribe and analyze
await chat.ask("What was the tone of the speaker?", {
  files: ["./voicemail.wav"]
});
```

_Note: For pure transcription without chat, see [Audio Transcription](/core-features/audio-transcription.html)._

---

## Working with Videos

Gemini models can watch a video and answer questions about it. The file is sent inside the request, so keep it small.

```ts
const chat = NodeLLM.chat("gemini-pro-latest");

await chat.ask("What happens in this video?", {
  files: ["./demo_video.mp4"]
});
```

---

## Working with Documents (PDFs & Text)

You can provide full documents for analysis.

### Text & Code Files

For text-based files, `NodeLLM` reads the content and passes it as text context to the model.

```ts
const chat = NodeLLM.chat("claude-sonnet-5-6");

// Analyze code
await chat.ask("Explain potential bugs in this code", {
  files: ["./app/auth.ts"]
});
```

### PDFs

Claude and Gemini models read PDFs, including their pictures and tables. NodeLLM encodes the file and sends it inside the request.

```ts
const chat = NodeLLM.chat("claude-sonnet-5-6");

await chat.ask("Summarize this contract", {
  files: ["./contract.pdf"]
});
```

---

## Automatic Type Detection

You don't need to specify the file type; `NodeLLM` infers it from the extension.

```ts
// Gemini takes all of these in one message
const chat = NodeLLM.chat("gemini-flash-latest");

await chat.ask("Analyze these project resources", {
  files: [
    "diagram.png", // Image
    "spec.pdf", // Document
    "meeting.mp3", // Audio
    "backend.ts" // Code
  ]
});
```

---

## Receiving Model-Generated Data (Attachments) <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.16.0+</span>

Some models, such as Gemini's image models (Nano Banana), can return pictures or other files in a chat answer. They are in the answer's `attachments`.

```ts
const reply = await chat.ask("Sketch a quick logo for a coffee shop.");

const image = reply.attachments?.[0];
if (image) {
  console.log(`Received ${image.mimeType}`);
  
  // binary is base64 encoded
  fs.writeFileSync("logo.png", Buffer.from(image.data, "base64"));
}
```

To make pictures without a chat, use [`paint()`](image-generation.md).

