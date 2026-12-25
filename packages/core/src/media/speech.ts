import { fetchWithTimeout } from "../utils/fetch.js";
import { logger } from "../utils/logger.js";
import { AudioUtils } from "../utils/audio.js";
import { SpeechRequest, SpeechResponse, SpeechTimestamp } from "../providers/Provider.js";
import { withMediaCost } from "./MediaCost.js";

/** Long texts take a while to read out, so speech waits longer than a chat request. */
export const DEFAULT_SPEECH_TIMEOUT_MS = 2 * 60 * 1000;

const MIME_TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  pcm: "audio/pcm",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  ulaw: "audio/basic",
  mulaw: "audio/basic",
  alaw: "audio/alaw"
};

export function speechMimeType(format: string): string {
  return MIME_TYPES[format] ?? `audio/${format}`;
}

/** Sends a speech request once and returns the reply, or throws the provider's typed error. */
export async function postSpeech(options: {
  label: string;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  request: SpeechRequest;
  onError: (response: Response, model?: string) => Promise<never>;
}): Promise<Response> {
  const { label, url, request } = options;
  const body = definedOnly(options.body);
  logger.logRequest(label, "POST", url, body);
  const response = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { ...request.headers, ...options.headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: request.signal
    },
    request.requestTimeout ?? DEFAULT_SPEECH_TIMEOUT_MS
  );
  if (!response.ok) await options.onError(response, request.model);
  return response;
}

/** The audio in a reply that is the file itself, as base64, with its type. */
export async function readAudio(
  response: Response,
  format: string
): Promise<{ data: string; mime_type: string }> {
  const data = Buffer.from(await response.arrayBuffer()).toString("base64");
  const type = response.headers.get("content-type")?.split(";")[0]?.trim();
  return { data, mime_type: type?.startsWith("audio/") ? type : speechMimeType(format) };
}

/** A speech response with its usage: characters read, seconds when known, and the cost. */
export function speechResponse(
  provider: string,
  request: SpeechRequest,
  audio: Omit<SpeechResponse, "usage">,
  usage: { seconds?: number; input_tokens?: number; output_tokens?: number; cost?: number } = {}
): SpeechResponse {
  return {
    ...audio,
    usage: withMediaCost({
      provider,
      model: request.model!,
      count: 1,
      characters: [...request.input].length,
      ...definedOnly(usage),
      seconds: usage.seconds ?? secondsOf(audio)
    })
  };
}

function secondsOf(audio: Omit<SpeechResponse, "usage">): number | undefined {
  if (!audio.data || !/wav/.test(audio.mime_type ?? "")) return undefined;
  return AudioUtils.estimateDuration(Buffer.from(audio.data, "base64"), "speech.wav");
}

/** Says which options were set that the provider has no field for. */
export function warnIgnored(
  label: string,
  request: SpeechRequest,
  options: Array<"speed" | "instructions" | "language" | "timestamps" | "voice" | "format">
): void {
  const ignored = options.filter((option) => request[option] !== undefined);
  if (ignored.length) {
    logger.warn(`[${label}] Ignoring ${ignored.join(", ")}: its speech API has no such option.`);
  }
}

/** Character times as asked for: one entry per character, or per word between spaces. */
export function characterTimes(
  characters: string[],
  starts: number[],
  ends: number[],
  granularity: "word" | "character"
): SpeechTimestamp[] {
  const timed = characters.map((text, i) => ({ text, start: starts[i] ?? 0, end: ends[i] ?? 0 }));
  if (granularity === "character") return timed;
  const words: SpeechTimestamp[] = [];
  let word: SpeechTimestamp | undefined;
  for (const item of timed) {
    if (/^\s*$/.test(item.text)) {
      word = undefined;
    } else if (word) {
      word.text += item.text;
      word.end = item.end;
    } else {
      word = { ...item };
      words.push(word);
    }
  }
  return words;
}

export function definedOnly<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
