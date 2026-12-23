export const DEFAULT_GEMINI_MEDIA_MODELS = {
  image: "gemini-nano-banana-3",
  video: "gemini-omni-1.2-flash",
  music: "lyria-4"
} as const;

const bare = (model: string) => model.replace(/^models\//, "");

/** Which Gemini API models make pictures, videos and music, by their ids. */
export const GeminiMediaCapabilities = {
  /** Models that draw with generateContent, rather than Imagen's predict */
  isNativeImage(model: string): boolean {
    return /^gemini-.*(nano-banana|-image)/.test(bare(model));
  },
  supportsVideoGeneration(model: string): boolean {
    return /^gemini-omni/.test(bare(model));
  },
  supportsMusicGeneration(model: string): boolean {
    return /^lyria-(?!realtime)/.test(bare(model));
  }
};
