export interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    id?: string;
    name: string;
    args: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
  /** A search Google ran, and what it returned, beside function calls */
  toolCall?: Record<string, unknown>;
  toolResponse?: Record<string, unknown>;
  thought?: boolean;
  thoughtSignature?: string;
}

export interface GeminiContent {
  role?: "user" | "model";
  parts: GeminiPart[];
}

export interface GeminiGenerateContentRequest {
  contents: GeminiContent[];
  systemInstruction?: {
    parts: GeminiPart[];
  };
  tools?: {
    functionDeclarations: Array<{
      name: string;
      description?: string;
      parameters?: Record<string, unknown>;
      parametersJsonSchema?: Record<string, unknown>;
    }>;
  }[];
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    stopSequences?: string[];
    topP?: number;
    topK?: number;
    responseMimeType?: string;
    responseJsonSchema?: Record<string, unknown>;
  };
  safetySettings?: Array<{
    category: string;
    threshold: string;
  }>;
  thinkingConfig?: {
    includeThoughts: boolean;
  };
}

export interface GeminiGroundingMetadata {
  webSearchQueries?: string[];
  groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
  groundingSupports?: Array<{
    segment?: { startIndex?: number; endIndex?: number; partIndex?: number; text?: string };
    groundingChunkIndices?: number[];
  }>;
  searchEntryPoint?: { renderedContent?: string };
}

export interface GeminiGenerateContentResponse {
  candidates?: Array<{
    content: GeminiContent;
    finishReason?: string;
    groundingMetadata?: GeminiGroundingMetadata;
    index?: number;
    safetyRatings?: Array<{
      category: string;
      probability: string;
    }>;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    /** Left out until there is an answer */
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
  };
  modelVersion?: string;
}

export interface GeminiModel {
  name: string;
  version: string;
  displayName: string;
  description: string;
  inputTokenLimit: number;
  outputTokenLimit: number;
  supportedGenerationMethods: string[];
  temperature?: number;
  topP?: number;
  topK?: number;
}

export interface GeminiListModelsResponse {
  models: GeminiModel[];
  nextPageToken?: string;
}
export interface GeminiImageRequest {
  prompt: string;
  numberOfImages?: number;
  aspectRatio?: string;
  safetySetting?: Array<{
    category: string;
    threshold: string;
  }>;
}

export interface GeminiImageResponse {
  images: Array<{
    image: {
      mimeType: string;
      data: string; // base64
    };
  }>;
}

export interface GeminiEmbedRequest {
  model: string;
  content: {
    parts: Array<{ text: string }>;
  };
  outputDimensionality?: number;
}

export interface GeminiEmbedResponse {
  embedding: {
    values: number[];
  };
}

export interface GeminiBatchEmbedRequest {
  requests: GeminiEmbedRequest[];
}

export interface GeminiBatchEmbedResponse {
  embeddings: Array<{
    values: number[];
  }>;
}
