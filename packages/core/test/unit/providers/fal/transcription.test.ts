import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "fs";
import os from "os";
import path from "path";
import { FalQueue } from "../../../../src/providers/fal/Queue.js";
import { FalTranscription } from "../../../../src/providers/fal/Transcription.js";
import { QUEUE, bodyOf, mockFalQueue } from "./helpers.js";

const transcription = () => new FalTranscription(new FalQueue(QUEUE, "k", { pollIntervalMs: 1 }));
const SCRIBE = "fal-ai/elevenlabs/speech-to-text/scribe-v2";

describe("FalTranscription", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses Scribe v2 by default and returns word timestamps", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/elevenlabs",
      model: SCRIBE,
      result: {
        text: "Gold rate today",
        language_code: "eng",
        words: [
          { text: "Gold", start: 0.1, end: 0.4, type: "word" },
          { text: " ", start: 0.4, end: 0.45, type: "spacing" },
          { text: "(music)", start: 0.45, end: 0.6, type: "audio_event" },
          { text: "rate", start: 0.6, end: 0.9, type: "word" },
          { text: "today", start: 1.0, end: 1.4, type: "word" }
        ]
      }
    });

    const response = await transcription().execute({
      file: "https://example.com/a.mp3",
      language: "en"
    });

    expect(bodyOf(fetchMock)).toEqual({
      audio_url: "https://example.com/a.mp3",
      language_code: "en"
    });
    expect(response.text).toBe("Gold rate today");
    expect(response.model).toBe(SCRIBE);
    expect(response.words).toEqual([
      { word: "Gold", start: 0.1, end: 0.4 },
      { word: "rate", start: 0.6, end: 0.9 },
      { word: "today", start: 1.0, end: 1.4 }
    ]);
    expect(response.segments).toBeUndefined();
    expect(response.duration).toBe(1.4);
    expect(response.metadata).toEqual({
      request_id: "req-123",
      inference_time: 1.5,
      language: "eng"
    });
  });

  it("groups Scribe words into one segment per speaker turn", async () => {
    mockFalQueue({
      app: "fal-ai/elevenlabs",
      model: SCRIBE,
      result: {
        text: "Hi there. Hello.",
        words: [
          { text: "Hi", start: 0, end: 0.2, type: "word", speaker_id: "speaker_0" },
          { text: " ", start: 0.2, end: 0.3, type: "spacing", speaker_id: "speaker_0" },
          { text: "there.", start: 0.3, end: 0.6, type: "word", speaker_id: "speaker_0" },
          { text: " ", start: 0.6, end: 0.7, type: "spacing", speaker_id: "speaker_1" },
          { text: "Hello.", start: 0.7, end: 1.0, type: "word", speaker_id: "speaker_1" }
        ]
      }
    });

    const response = await transcription().execute({ file: "https://example.com/a.mp3" });

    expect(response.segments).toEqual([
      {
        id: 0,
        start: 0,
        end: 0.6,
        text: "Hi there.",
        speaker: "speaker_0",
        words: [
          { word: "Hi", start: 0, end: 0.2 },
          { word: "there.", start: 0.3, end: 0.6 }
        ]
      },
      {
        id: 1,
        start: 0.7,
        end: 1.0,
        text: "Hello.",
        speaker: "speaker_1",
        words: [{ word: "Hello.", start: 0.7, end: 1.0 }]
      }
    ]);
  });

  it("maps Whisper chunks to segments", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/whisper",
      result: {
        text: " Hello world. Bye. ",
        chunks: [
          { timestamp: [0, 1.2], text: " Hello world." },
          { timestamp: [1.2, 2.0], text: " Bye.", speaker: "SPEAKER_00" }
        ],
        inferred_languages: ["en"]
      }
    });

    const response = await transcription().execute({
      model: "fal-ai/whisper",
      file: "https://example.com/a.wav",
      language: "en",
      prompt: "Names: Anil"
    });

    expect(bodyOf(fetchMock)).toEqual({
      audio_url: "https://example.com/a.wav",
      language: "en",
      prompt: "Names: Anil"
    });
    expect(response.text).toBe("Hello world. Bye.");
    expect(response.segments).toEqual([
      { id: 0, start: 0, end: 1.2, text: "Hello world." },
      { id: 1, start: 1.2, end: 2.0, text: "Bye.", speaker: "SPEAKER_00" }
    ]);
    expect(response.duration).toBe(2.0);
    expect(response.metadata?.language).toBe("en");
  });

  it("asks Whisper for word chunks when word timestamps are requested", async () => {
    const fetchMock = mockFalQueue({
      app: "fal-ai/whisper",
      result: {
        text: "Hi you",
        chunks: [
          { timestamp: [0, 0.3], text: " Hi" },
          { timestamp: [0.3, 0.6], text: " you" }
        ]
      }
    });

    const response = await transcription().execute({
      model: "fal-ai/whisper",
      file: "https://example.com/a.wav",
      timestamp_granularities: ["word"]
    });

    expect(bodyOf(fetchMock).chunk_level).toBe("word");
    expect(response.words).toEqual([
      { word: "Hi", start: 0, end: 0.3 },
      { word: "you", start: 0.3, end: 0.6 }
    ]);
  });

  it("sends a local file as a base64 data URI", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fal-"));
    const file = path.join(dir, "clip.mp3");
    fs.writeFileSync(file, Buffer.from("ID3audio"));
    const fetchMock = mockFalQueue({
      app: "fal-ai/elevenlabs",
      model: SCRIBE,
      result: { text: "ok", words: [] }
    });

    try {
      await transcription().execute({ file });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    expect(bodyOf(fetchMock).audio_url).toBe(
      `data:audio/mpeg;base64,${Buffer.from("ID3audio").toString("base64")}`
    );
  });
});
