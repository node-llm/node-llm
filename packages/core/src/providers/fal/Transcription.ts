import {
  TranscriptionRequest,
  TranscriptionResponse,
  TranscriptionSegment,
  TranscriptionWord
} from "../Provider.js";
import { AudioUtils } from "../../utils/audio.js";
import { FalQueue } from "./Queue.js";

export const DEFAULT_FAL_TRANSCRIPTION_MODEL = "fal-ai/elevenlabs/speech-to-text/scribe-v2";

interface FalScribeWord {
  text: string;
  start?: number;
  end?: number;
  type?: "word" | "spacing" | "audio_event" | string;
  speaker_id?: string;
}

interface FalWhisperChunk {
  timestamp?: [number | null, number | null];
  text: string;
  speaker?: string;
}

interface FalTranscriptionOutput {
  text?: string;
  /** ElevenLabs Scribe */
  words?: FalScribeWord[];
  language_code?: string;
  /** Whisper and Wizper */
  chunks?: FalWhisperChunk[];
  inferred_languages?: string[];
  [key: string]: unknown;
}

const MIME_TYPES: Record<string, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  flac: "audio/flac",
  ogg: "audio/ogg",
  webm: "audio/webm"
};

export class FalTranscription {
  constructor(private readonly queue: FalQueue) {}

  async execute(request: TranscriptionRequest): Promise<TranscriptionResponse> {
    const model = request.model || DEFAULT_FAL_TRANSCRIPTION_MODEL;
    const isScribe = model.includes("elevenlabs");
    const wantsWords = request.timestamp_granularities?.includes("word") ?? false;

    const input: Record<string, unknown> = { audio_url: await this.audioUrl(request.file) };
    if (isScribe) {
      if (request.language) input.language_code = request.language;
    } else {
      if (request.language) input.language = request.language;
      if (request.prompt) input.prompt = request.prompt;
      if (wantsWords) input.chunk_level = "word";
    }

    const { requestId, data, inferenceTime } = await this.queue.run<FalTranscriptionOutput>(
      model,
      input,
      { timeoutMs: request.requestTimeout }
    );

    const metadata: Record<string, unknown> = { request_id: requestId };
    if (inferenceTime !== undefined) metadata.inference_time = inferenceTime;
    const language = data.language_code ?? data.inferred_languages?.[0];
    if (language) metadata.language = language;

    let words: TranscriptionWord[] | undefined;
    let segments: TranscriptionSegment[] | undefined;

    if (data.words) {
      words = data.words
        .filter((w) => (w.type ?? "word") === "word" && w.start != null && w.end != null)
        .map((w) => ({ word: w.text, start: w.start as number, end: w.end as number }));
      segments = this.speakerSegments(data.words);
    } else if (data.chunks) {
      const timed = data.chunks.map((c) => ({
        text: c.text,
        start: c.timestamp?.[0] ?? 0,
        end: c.timestamp?.[1] ?? c.timestamp?.[0] ?? 0,
        speaker: c.speaker
      }));
      if (wantsWords) {
        words = timed.map((c) => ({ word: c.text.trim(), start: c.start, end: c.end }));
      } else {
        segments = timed.map((c, id) => ({
          id,
          start: c.start,
          end: c.end,
          text: c.text.trim(),
          ...(c.speaker ? { speaker: c.speaker } : {})
        }));
      }
    }

    const ends = [...(words ?? []), ...(segments ?? [])].map((t) => t.end);
    const duration = ends.length > 0 ? Math.max(...ends) : undefined;

    return {
      text: (data.text ?? "").trim(),
      model,
      duration,
      segments,
      words,
      metadata
    };
  }

  /** A URL is passed to fal as is; a local file is sent as a data URI. */
  private async audioUrl(file: string): Promise<string> {
    if (/^(https?:|data:)/i.test(file)) return file;
    const { data, fileName } = await AudioUtils.load(file);
    const ext = fileName.toLowerCase().split(".").pop() ?? "";
    const mime = MIME_TYPES[ext] ?? "audio/mpeg";
    return `data:${mime};base64,${Buffer.from(data).toString("base64")}`;
  }

  /** Scribe returns words with speakers: consecutive words of one speaker make a segment. */
  private speakerSegments(words: FalScribeWord[]): TranscriptionSegment[] | undefined {
    if (!words.some((w) => w.speaker_id)) return undefined;
    const segments: TranscriptionSegment[] = [];
    for (const w of words) {
      if (w.type === "audio_event") continue;
      const last = segments[segments.length - 1];
      if (last && last.speaker === w.speaker_id) {
        last.text += w.text;
        if (w.end != null) last.end = w.end;
        if (w.type === "word" && w.start != null && w.end != null) {
          last.words!.push({ word: w.text, start: w.start, end: w.end });
        }
        continue;
      }
      if (w.type === "spacing") continue;
      segments.push({
        id: segments.length,
        start: w.start ?? last?.end ?? 0,
        end: w.end ?? w.start ?? 0,
        text: w.text,
        speaker: w.speaker_id,
        words:
          w.start != null && w.end != null ? [{ word: w.text, start: w.start, end: w.end }] : []
      });
    }
    for (const s of segments) s.text = s.text.trim();
    return segments;
  }
}
