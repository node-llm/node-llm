export const DEFAULT_VERTEX_MODELS = {
  image: "gemini-nano-banana-3",
  video: "veo-3.1-lite-generate-001",
  music: "lyria-002",
  speech: "gemini-3.8-flash-tts"
} as const;

export const VertexCapabilities = {
  supportsImageGeneration(model: string): boolean {
    return /nano-banana|-image|^imagen/.test(model);
  },
  supportsVideoGeneration(model: string): boolean {
    return /^veo-|^gemini-omni/.test(model);
  },
  supportsMusicGeneration(model: string): boolean {
    return /^lyria-/.test(model);
  },
  supportsSpeech(model: string): boolean {
    return /^gemini-.*-tts/.test(model);
  },
  isOmni(model: string): boolean {
    return /^gemini-omni/.test(model);
  }
};
