---
layout: default
title: Embeddings
parent: Core Features
nav_order: 3
description: Generate high-dimensional vector representations for semantic search, RAG, and clustering with single and batch embedding operations.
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

Embeddings are vector representations of text used for semantic search, clustering, and similarity comparisons. `NodeLLM` provides a unified interface for generating embeddings across different providers.

## Basic Usage

### Single Text

```ts
import { NodeLLM } from "@node-llm/core";

const embedding = await NodeLLM.embed("Ruby is a programmer's best friend");

console.log(embedding.vector); // number[] (e.g., 1536 dimensions)
console.log(embedding.dimensions); // 1536
console.log(embedding.model); // "text-embedding-3-small" (OpenAI's default)
console.log(embedding.input_tokens); // Token count
```

### Batch Embeddings

Always batch multiple texts in a single call when possible. This is much more efficient than calling `embed` in a loop.

```ts
const embeddings = await NodeLLM.embed(["First text", "Second text", "Third text"]);

console.log(embeddings.vectors.length); // 3
console.log(embeddings.vectors[0]); // Vector for "First text"
```

## Configuring Models

Each provider has its own default, such as `text-embedding-3-small` on OpenAI and `gemini-embedding-001` on Gemini. You can change it for an instance or per request.

Vectors from different models can't be compared, so embed everything you search with the same model.

### Global Configuration

```ts
const llm = createLLM({
  provider: "openai",
  defaultEmbeddingModel: "text-embedding-3-large"
});
```

### Per-Request

```ts
const embedding = await NodeLLM.withProvider("gemini").embed("Text", {
  model: "gemini-embedding-001"
});
```

### Custom Models

For models not in the registry (e.g., fine-tunes or new releases), use `assumeModelExists`.

Unlike `chat()`, the `embed()` options object does not accept a `provider` field — the provider is fixed to whichever `NodeLLM` instance you call it on. To target a specific provider, scope the call with `withProvider()` first:

```ts
const embedding = await NodeLLM.withProvider("openai").embed("Text", {
  model: "new-embedding-v2",
  assumeModelExists: true
});
```

## Reducing Dimensions

Some models (like `text-embedding-3-large`) allow you to reduce the output dimensions to save on storage and compute, with minimal loss in accuracy.

```ts
const embedding = await NodeLLM.embed("Text", {
  model: "text-embedding-3-large",
  dimensions: 256
});

console.log(embedding.vector.length); // 256
```

## Best Practices

1.  **Batching**: Use `NodeLLM.embed(["text1", "text2"])` instead of serial calls.
2.  **Caching**: The same model and text give practically the same vector each time. Save vectors in your database instead of asking for them again.
3.  **Cosine Similarity**: To compare two vectors, calculate the cosine similarity. `NodeLLM` does not include math utilities to keep the core light, but you can implement it easily:

    ```ts
    function cosineSimilarity(A: number[], B: number[]) {
      const dotProduct = A.reduce((sum, a, i) => sum + a * B[i], 0);
      const magnitudeA = Math.sqrt(A.reduce((sum, a) => sum + a * a, 0));
      const magnitudeB = Math.sqrt(B.reduce((sum, b) => sum + b * b, 0));
      return dotProduct / (magnitudeA * magnitudeB);
    }
    ```

## Error Handling

Wrap calls in try/catch blocks to handle API outages or rate limits.

```ts
try {
  await NodeLLM.embed("Text");
} catch (error) {
  console.error("Embedding failed:", error instanceof Error ? error.message : error);
}
```
