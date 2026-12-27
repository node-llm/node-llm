import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM, type NodeLLMCore } from "../../../src/llm.js";
import { PricingRegistry } from "../../../src/models/PricingRegistry.js";
import { logger } from "../../../src/utils/logger.js";
import {
  AuthenticationError,
  BadRequestError,
  InsufficientQuotaError,
  ModelCapabilityError,
  RateLimitError,
  UnsupportedFeatureError
} from "../../../src/errors/index.js";

// The base URL guard looks the host up when fetch is stubbed: keep that off the network.
vi.mock("dns/promises", () => ({
  lookup: vi.fn(async () => [{ address: "93.184.215.14", family: 4 }])
}));

type Config = Parameters<typeof createLLM>[0];

const AUDIO = Buffer.from("audio bytes");
const AUDIO64 = AUDIO.toString("base64");

function wav(seconds: number): string {
  const rate = 48_000;
  const bytes = Buffer.alloc(44 + seconds * rate);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24_000, 24);
  bytes.writeUInt32LE(rate, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(seconds * rate, 40);
  return bytes.toString("base64");
}

const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });
const audio = (type = "audio/mpeg", headers = {}) =>
  new Response(AUDIO, { headers: { "Content-Type": type, ...headers } });

function mockFetch(...answers: Array<() => Response>) {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init: RequestInit = {}) =>
    (answers.length > 1 ? answers.shift()! : answers[0]!)()
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const call = (mock: ReturnType<typeof mockFetch>, i = 0) => {
  const [url, init] = mock.mock.calls[i]!;
  return {
    url: String(url),
    headers: (init?.headers ?? {}) as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : undefined
  };
};

const create = (config: Config): NodeLLMCore =>
  createLLM({ mediaRetry: { delayMs: 1, maxDelayMs: 1 }, ...config });

afterEach(() => vi.unstubAllGlobals());

describe("speak() on ElevenLabs", () => {
  const llm = (extra = {}) =>
    create({ provider: "elevenlabs", elevenlabsApiKey: "test-key", ...extra });
  const URL_BASE = "https://api.elevenlabs.io/v1/text-to-speech";

  it("reads a text with the default model and voice", async () => {
    const fetchMock = mockFetch(() =>
      audio("audio/mpeg", { "character-cost": "5", "request-id": "req-1" })
    );
    const speech = await llm().speak("Hello");

    const { url, headers, body } = call(fetchMock);
    expect(url).toBe(`${URL_BASE}/JBFqnCBsd6RMkjVDRZzb?output_format=mp3_44100_128`);
    expect(headers["xi-api-key"]).toBe("test-key");
    expect(body).toEqual({ text: "Hello", model_id: "eleven_v4" });
    expect(await speech.toBuffer()).toEqual(AUDIO);
    expect(speech.mimeType).toBe("audio/mpeg");
    expect(speech.voice).toBe("JBFqnCBsd6RMkjVDRZzb");
    expect(speech.metadata).toEqual({ requestId: "req-1", characterCost: 5 });
    expect(speech.usage).toEqual({
      provider: "elevenlabs",
      model: "eleven_v4",
      count: 1,
      characters: 5
    });
  });

  it("sends the language, speed, voice settings and format", async () => {
    const fetchMock = mockFetch(() => audio());
    await llm().speak("നമസ്കാരം", {
      model: "eleven_v3",
      voice: "voice1",
      language: "ml",
      speed: 1.1,
      format: "wav",
      providerOptions: { voice_settings: { stability: 0.5 }, seed: 7 }
    });
    const { url, body } = call(fetchMock);
    expect(url).toBe(`${URL_BASE}/voice1?output_format=wav_24000`);
    expect(body).toEqual({
      text: "നമസ്കാരം",
      model_id: "eleven_v3",
      language_code: "ml",
      voice_settings: { speed: 1.1, stability: 0.5 },
      seed: 7
    });
  });

  const timed = () =>
    json({
      audio_base64: AUDIO64,
      alignment: {
        characters: ["H", "i", " ", "y", "o"],
        character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4],
        character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5]
      }
    });

  it("returns word times", async () => {
    const fetchMock = mockFetch(timed);
    const speech = await llm().speak("Hi yo", { timestamps: "word" });
    expect(call(fetchMock).url).toContain("/with-timestamps?");
    expect(speech.timestamps).toEqual([
      { text: "Hi", start: 0, end: 0.2 },
      { text: "yo", start: 0.3, end: 0.5 }
    ]);
    expect(speech.usage?.seconds).toBe(0.5);
    expect(speech.data).toBe(AUDIO64);
  });

  it("returns character times", async () => {
    mockFetch(timed);
    const speech = await llm().speak("Hi yo", { timestamps: "character" });
    expect(speech.timestamps).toHaveLength(5);
    expect(speech.timestamps![0]).toEqual({ text: "H", start: 0, end: 0.1 });
  });

  it("copes with audio that has no alignment", async () => {
    mockFetch(() => json({ audio_base64: AUDIO64, alignment: null }));
    const speech = await llm().speak("Hi", { timestamps: "word" });
    expect(speech.timestamps ?? undefined).toBeUndefined();
  });

  it("maps its errors", async () => {
    mockFetch(() => json({ detail: [{ loc: ["body", "text"], msg: "field required" }] }, 422));
    await expect(llm().speak("Hi")).rejects.toThrow(BadRequestError);
    mockFetch(() => json({ detail: { status: "quota_exceeded", message: "No credits" } }, 401));
    await expect(llm().speak("Hi")).rejects.toThrow(InsufficientQuotaError);
    mockFetch(() => json({ detail: { status: "invalid_api_key", message: "Bad key" } }, 401));
    await expect(llm().speak("Hi")).rejects.toThrow(AuthenticationError);
  });

  it("refuses a voice that would change the address", async () => {
    const fetchMock = mockFetch(() => audio());
    await expect(llm().speak("Hi", { voice: "../../user" })).rejects.toThrow("voices are ids");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries a rate limit, up to mediaRetry's attempts", async () => {
    const limited = () => json({ detail: { message: "Too many requests" } }, 429);
    const fetchMock = mockFetch(limited, () => audio());
    await llm().speak("Hi");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const once = mockFetch(limited);
    await expect(llm({ mediaRetry: { attempts: 1 } }).speak("Hi")).rejects.toThrow(RateLimitError);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it("has no chat", async () => {
    await expect(llm().chat("eleven_v4").ask("Hi")).rejects.toThrow(UnsupportedFeatureError);
  });

  it("prices characters", async () => {
    PricingRegistry.register("elevenlabs", "eleven_v4", { media: { per_million_characters: 80 } });
    mockFetch(() => audio());
    const speech = await llm().speak("x".repeat(1000));
    expect(speech.usage?.cost).toBe(0.08);
    PricingRegistry.reset?.();
  });
});

describe("speak() on OpenAI and compatible servers", () => {
  it("OpenAI's speech endpoint", async () => {
    const fetchMock = mockFetch(() => audio());
    const speech = await create({ provider: "openai", openaiApiKey: "k" }).speak("Hi", {
      model: "gpt-4o-mini-tts",
      voice: "marin",
      speed: 1.2,
      instructions: "Cheerful"
    });
    expect(call(fetchMock).url).toBe("https://api.openai.com/v1/audio/speech");
    expect(call(fetchMock).body).toEqual({
      model: "gpt-4o-mini-tts",
      input: "Hi",
      voice: "marin",
      response_format: "mp3",
      speed: 1.2,
      instructions: "Cheerful"
    });
    expect(speech.voice).toBe("marin");
  });

  it("refuses a model that can't speak, unless told to assume it can", async () => {
    const fetchMock = mockFetch(() => audio());
    const llm = create({ provider: "openai", openaiApiKey: "k" });
    await expect(llm.speak("Hi", { model: "gpt-4o" })).rejects.toThrow(ModelCapabilityError);
    await llm.speak("Hi", { model: "my-voice", assumeModelExists: true });
    expect(call(fetchMock).body).not.toHaveProperty("assumeModelExists");
    expect(call(fetchMock).body.model).toBe("my-voice");
  });

  it("OpenRouter, with timestamps", async () => {
    const words = [{ text: "Hi", start: 0, end: 0.4 }];
    const fetchMock = mockFetch(() =>
      json({ audio: AUDIO64, media_type: "audio/mpeg", words }, 200, { "X-Generation-Id": "gen-1" })
    );
    const llm = create({ provider: "openrouter", openrouterApiKey: "k" });
    const speech = await llm.speak("Hi", { model: "x-ai/grok-voice-tts-1.0", timestamps: "word" });
    expect(call(fetchMock).url).toBe("https://openrouter.ai/api/v1/audio/speech");
    expect(call(fetchMock).body).toEqual({
      model: "x-ai/grok-voice-tts-1.0",
      input: "Hi",
      response_format: "mp3",
      timestamp_granularities: ["word"]
    });
    expect(speech.timestamps).toEqual(words);
    expect(speech.metadata).toEqual({ generationId: "gen-1" });
    expect(speech.usage?.provider).toBe("openrouter");
  });

  it("OpenRouter and Ollama need a model", async () => {
    const openrouter = create({ provider: "openrouter", openrouterApiKey: "k" });
    await expect(openrouter.speak("Hi")).rejects.toThrow("no default model");
    await expect(create({ provider: "ollama" }).speak("Hi")).rejects.toThrow("no default model");
  });

  it("Ollama, without the options it lacks", async () => {
    const fetchMock = mockFetch(() => audio("audio/wav"));
    await create({ provider: "ollama" }).speak("Hi", {
      model: "some-tts",
      speed: 1.5,
      instructions: "Cheerful"
    });
    expect(call(fetchMock).url).toMatch(/\/v1\/audio\/speech$/);
    expect(call(fetchMock).body).toEqual({
      model: "some-tts",
      input: "Hi",
      response_format: "wav"
    });
  });

  it("Azure refuses", async () => {
    const fetchMock = mockFetch(() => audio());
    const llm = create({
      provider: "azure",
      azureApiKey: "k",
      azureApiBase: "https://res.openai.azure.com/openai/v1"
    } as Config);
    await expect(llm.speak("Hi", { model: "tts", assumeModelExists: true })).rejects.toThrow(
      UnsupportedFeatureError
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("speak() on OpenAI's audio chat models", () => {
  const TEXT = "Is a golden retriever a good family dog?";
  const llm = (extra = {}) => create({ provider: "openai", openaiApiKey: "k", ...extra });
  const reply = (transcript = TEXT, data = AUDIO64, finish_reason = "stop") =>
    json({
      id: "chatcmpl-1",
      choices: [
        { finish_reason, message: { content: null, refusal: null, audio: { data, transcript } } }
      ],
      usage: {
        prompt_tokens: 100,
        completion_tokens: 60,
        completion_tokens_details: { audio_tokens: 50, text_tokens: 10 }
      }
    });
  const warnings = () => vi.spyOn(logger, "warn").mockImplementation(() => {});

  afterEach(() => {
    vi.restoreAllMocks();
    PricingRegistry.reset();
  });

  it("is the default, and tells the model to read and not to answer", async () => {
    const warn = warnings();
    const fetchMock = mockFetch(() => reply());
    const speech = await llm().speak(TEXT);
    const { url, headers, body } = call(fetchMock);
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(headers.Authorization).toBe("Bearer k");
    expect(body).toEqual({
      model: "gpt-audio-1.5",
      modalities: ["text", "audio"],
      audio: { voice: "alloy", format: "mp3" },
      messages: [
        { role: "system", content: expect.stringMatching(/word for word[^]*Never answer it/) },
        { role: "user", content: TEXT }
      ]
    });
    expect(speech.data).toBe(AUDIO64);
    expect(speech.mimeType).toBe("audio/mpeg");
    expect(speech.voice).toBe("alloy");
    expect(speech.metadata).toEqual({
      id: "chatcmpl-1",
      transcript: TEXT,
      finishReason: "stop"
    });
    // 100 x $2.5 + 10 x $10 + 50 x $64, per million tokens
    expect(speech.usage).toEqual({
      provider: "openai",
      model: "gpt-audio-1.5",
      count: 1,
      characters: TEXT.length,
      input_tokens: 100,
      output_tokens: 60,
      cost: 0.00355
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("passes the options on, as directions where there is no field", async () => {
    const warn = warnings();
    const fetchMock = mockFetch(() => reply());
    await llm().speak(TEXT, {
      voice: "marin",
      format: "wav",
      language: "en",
      speed: 1.5,
      instructions: "Cheerful",
      timestamps: "word",
      providerOptions: { store: false }
    });
    const { body } = call(fetchMock);
    expect(body.audio).toEqual({ voice: "marin", format: "wav" });
    expect(body.store).toBe(false);
    expect(body.messages[0].content).toContain('"en"');
    expect(body.messages[0].content).toContain("1.5 times");
    expect(body.messages[0].content).toContain("How to say it: Cheerful");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("timestamps"));
  });

  it("asks for pcm16 when the format is pcm, and knows its length", async () => {
    const fetchMock = mockFetch(() => reply(TEXT, Buffer.alloc(96_000).toString("base64")));
    const speech = await llm().speak(TEXT, { format: "pcm" });
    expect(call(fetchMock).body.audio.format).toBe("pcm16");
    expect(speech.mimeType).toBe("audio/pcm");
    expect(speech.usage?.seconds).toBe(2);
  });

  it("warns when the model answered the text and did not read it", async () => {
    const warn = warnings();
    mockFetch(() => reply("Yes! They are gentle, patient and love children."));
    const speech = await llm().speak(TEXT);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("metadata.transcript"));
    expect(speech.metadata?.transcript).toMatch(/^Yes!/);
  });

  it.each([
    [
      "Gold is ₹7,210 per gram today",
      "Gold is seven thousand two hundred ten rupees per gram today."
    ],
    ["ഇന്നത്തെ സ്വർണ്ണ വില", "ഇന്നത്തെ സ്വർണ്ണ വില."],
    ["今日の金の価格は上がりましたか", "今日の金の価格は上がりましたか?"],
    ["Call 555-0199", "Call five five five, zero one nine nine."]
  ])("does not warn for a faithful reading of %s", async (text, transcript) => {
    const warn = warnings();
    mockFetch(() => reply(transcript));
    await llm().speak(text);
    expect(warn).not.toHaveBeenCalled();
  });

  it("warns when the audio was cut off", async () => {
    const warn = warnings();
    mockFetch(() => reply("Is a golden", AUDIO64, "length"));
    const speech = await llm().speak(TEXT);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("stops early"));
    expect(speech.metadata?.finishReason).toBe("length");
  });

  it("throws the refusal when there is no audio", async () => {
    mockFetch(() => json({ choices: [{ message: { refusal: "I can't say that." } }] }));
    await expect(llm().speak(TEXT)).rejects.toThrow("no audio: I can't say that.");
  });

  it("throws OpenAI's typed errors, and retries a rate limit", async () => {
    const limited = () => json({ error: { message: "Slow down" } }, 429);
    const fetchMock = mockFetch(limited, () => reply());
    await llm().speak(TEXT);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    mockFetch(() => json({ error: { message: "Bad voice" } }, 400));
    await expect(llm().speak(TEXT)).rejects.toThrow(BadRequestError);
  });

  it("uses a price registered for media instead of the tokens", async () => {
    PricingRegistry.register("openai", "gpt-audio-1.5", { media: { per_item: 0.5 } });
    mockFetch(() => reply());
    expect((await llm().speak(TEXT)).usage?.cost).toBe(0.5);
  });

  it("leaves servers that copy OpenAI's speech endpoint as they were", async () => {
    const fetchMock = mockFetch(() => audio());
    await llm({ openaiApiBase: "https://speech.example.com/v1" }).speak(TEXT);
    expect(call(fetchMock).url).toBe("https://speech.example.com/v1/audio/speech");
    expect(call(fetchMock).body.model).toBe("gpt-4o-mini-tts");
  });

  it("leaves OpenRouter on its speech endpoint", async () => {
    const fetchMock = mockFetch(() => audio());
    const router = create({ provider: "openrouter", openrouterApiKey: "k" });
    await router.speak(TEXT, { model: "gpt-audio-1.5" });
    expect(call(fetchMock).url).toMatch(/\/audio\/speech$/);
  });
});

describe("speak() on xAI", () => {
  const llm = () => create({ provider: "xai", xaiApiKey: "k" });

  it("needs no model or voice", async () => {
    const fetchMock = mockFetch(() => audio());
    const speech = await llm().speak("Hi", { format: "ulaw" });
    expect(call(fetchMock).url).toMatch(/\/v1\/tts$/);
    expect(call(fetchMock).body).toEqual({
      text: "Hi",
      voice_id: "eve",
      language: "auto",
      output_format: { codec: "mulaw" }
    });
    expect(speech.usage?.model).toBe("grok-voice-tts-1.0");
  });

  it("maps its timestamps", async () => {
    mockFetch(() =>
      json({
        audio: AUDIO64,
        content_type: "audio/mpeg",
        duration: 0.6,
        audio_timestamps: {
          graph_chars: ["H", "i"],
          graph_times: [
            [0, 0.2],
            [0.2, 0.5]
          ]
        }
      })
    );
    const speech = await llm().speak("Hi", { timestamps: "word" });
    expect(speech.timestamps).toEqual([{ text: "Hi", start: 0, end: 0.5 }]);
    expect(speech.usage?.seconds).toBe(0.6);
  });
});

describe("speak() on Mistral", () => {
  const llm = () => create({ provider: "mistral", mistralApiKey: "k" });

  it("reads with a voice", async () => {
    const fetchMock = mockFetch(() => json({ audio_data: AUDIO64 }));
    const speech = await llm().speak("Hi", { voice: "gb_jane_neutral", language: "en" });
    expect(call(fetchMock).url).toBe("https://api.mistral.ai/v1/audio/speech");
    expect(call(fetchMock).body).toEqual({
      model: "voxtral-mini-tts-3-0",
      input: "Hi",
      voice_id: "gb_jane_neutral",
      language: "en",
      response_format: "mp3"
    });
    expect(speech.data).toBe(AUDIO64);
  });

  it("asks for a voice", async () => {
    const fetchMock = mockFetch(() => json({ audio_data: AUDIO64 }));
    await expect(llm().speak("Hi")).rejects.toThrow("needs a voice");
    expect(fetchMock).not.toHaveBeenCalled();
    await llm().speak("Hi", { providerOptions: { ref_audio: AUDIO64 } });
    expect(call(fetchMock).body.ref_audio).toBe(AUDIO64);
  });
});

describe("speak() on Gemini", () => {
  const llm = () => create({ provider: "gemini", geminiApiKey: "k" });

  it("uses the interactions API", async () => {
    const data = wav(2);
    const fetchMock = mockFetch(() =>
      json({
        id: "int-1",
        status: "completed",
        steps: [
          { type: "model_output", content: [{ type: "audio", mime_type: "audio/wav", data }] }
        ],
        usage: { total_input_tokens: 3, total_output_tokens: 50 }
      })
    );
    const speech = await llm().speak("നമസ്കാരം", { instructions: "Warm", voice: "Puck" });
    const { url, body } = call(fetchMock);
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(body).toMatchObject({
      model: "gemini-3.8-flash-tts",
      input: [
        {
          type: "user_input",
          content: [
            {
              type: "text",
              text: "നമസ്കാരം",
              annotations: [{ type: "speech_metadata", style: "Warm" }]
            }
          ]
        }
      ],
      response_format: { type: "audio", mime_type: "audio/wav" },
      generation_config: { speech_config: [{ voice: "Puck" }] }
    });
    expect(speech.data).toBe(data);
    expect(speech.usage).toMatchObject({ seconds: 2, input_tokens: 3, output_tokens: 50 });
  });

  it("refuses mp3", async () => {
    const fetchMock = mockFetch(() => json({}));
    await expect(llm().speak("Hi", { format: "mp3" })).rejects.toThrow(UnsupportedFeatureError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("speak() on Vertex", () => {
  const llm = () =>
    create({ provider: "vertex", vertexAccessToken: "token", vertexProject: "proj" });

  it("uses generateContent", async () => {
    const data = wav(1);
    const fetchMock = mockFetch(() =>
      json({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data } }] } }],
        usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 25 }
      })
    );
    const speech = await llm().speak("Hi", { instructions: "Warm", format: "pcm" });
    const { url, headers, body } = call(fetchMock);
    expect(url).toBe(
      "https://aiplatform.googleapis.com/v1/projects/proj/locations/global/publishers/google/models/gemini-3.8-flash-tts:generateContent"
    );
    expect(headers.Authorization).toBe("Bearer token");
    expect(body).toEqual({
      contents: [{ role: "user", parts: [{ text: "Hi", speechMetadata: { style: "Warm" } }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { voice: "Kore" } },
        responseFormat: [{ audio: { mimeType: "AUDIO_L16" } }]
      }
    });
    expect(speech.usage).toMatchObject({ provider: "vertex", seconds: 1, output_tokens: 25 });
  });

  it("uses the multi-region host for eu", async () => {
    const fetchMock = mockFetch(() =>
      json({ candidates: [{ content: { parts: [{ inlineData: { data: wav(1) } }] } }] })
    );
    await llm().speak("Hi", { location: "eu" });
    expect(call(fetchMock).url).toMatch(
      /^https:\/\/aiplatform\.eu\.rep\.googleapis\.com\/v1\/projects\/proj\/locations\/eu\//
    );
  });

  it("says why there is no audio", async () => {
    mockFetch(() => json({ promptFeedback: { blockReason: "SAFETY" } }));
    await expect(llm().speak("Hi")).rejects.toThrow("SAFETY");
  });
});

describe("speak() on fal", () => {
  const llm = () => create({ provider: "fal", falApiKey: "secret" });
  const queued = [
    () => json({ request_id: "r1" }),
    () => json({ status: "COMPLETED" }),
    () => json({ audio: { url: "https://v3.fal.media/a.mp3", content_type: "audio/mpeg" } })
  ];

  it("queues the text and downloads the audio without the key", async () => {
    const fetchMock = mockFetch(...queued, () => audio());
    const speech = await llm().speak("Hi", { voice: "Rachel", language: "ml", format: "mp3" });
    expect(call(fetchMock).url).toBe("https://queue.fal.run/fal-ai/elevenlabs/tts/eleven-v3");
    expect(call(fetchMock).body).toEqual({
      text: "Hi",
      voice: "Rachel",
      language_code: "ml",
      output_format: "mp3_44100_128"
    });
    expect(call(fetchMock, 3)).toMatchObject({ url: "https://v3.fal.media/a.mp3", headers: {} });
    expect(await speech.toBuffer()).toEqual(AUDIO);
    expect(speech.metadata).toEqual({ request_id: "r1" });
  });

  it("returns the link when the download fails", async () => {
    mockFetch(...queued, () => new Response("", { status: 500 }));
    const speech = await llm().speak("Hi");
    expect(speech.url).toBe("https://v3.fal.media/a.mp3");
    expect(speech.data).toBeUndefined();
  });
});

describe("speak() middleware and other providers", () => {
  it("runs middleware with the text, which it may change", async () => {
    const fetchMock = mockFetch(() => audio());
    const seen: unknown[] = [];
    const llm = create({ provider: "elevenlabs", elevenlabsApiKey: "k" });
    const speech = await llm.speak("Dr. Rao", {
      middlewares: [
        {
          name: "expand",
          onRequest: async (ctx) => {
            seen.push(ctx.speechOptions?.speed);
            ctx.input = "Doctor Rao";
          },
          onResponse: async (_ctx, result) => {
            seen.push(result);
          }
        }
      ],
      speed: 1.1
    });
    expect(call(fetchMock).body.text).toBe("Doctor Rao");
    expect(seen).toEqual([1.1, speech]);
  });

  it("refuses on a provider without speech", async () => {
    const llm = create({ provider: "anthropic", anthropicApiKey: "k" });
    await expect(llm.speak("Hi")).rejects.toThrow(/speak/);
  });
});
