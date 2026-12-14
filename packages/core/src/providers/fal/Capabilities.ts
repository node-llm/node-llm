/**
 * fal hosts many models under ids such as "fal-ai/flux-pro/v1.1". Speech-to-text ids are told
 * apart by name; every other id is treated as an image model, so new fal image models work
 * without a NodeLLM release. Pass `assumeModelExists: true` for a model these rules misread.
 */
const TRANSCRIPTION_MODEL = /speech-to-text|whisper|wizper|transcri|\bstt\b|scribe/i;

export class FalCapabilities {
  static supportsTranscription(modelId: string): boolean {
    return TRANSCRIPTION_MODEL.test(modelId);
  }

  static supportsImageGeneration(modelId: string): boolean {
    return !this.supportsTranscription(modelId);
  }
}
