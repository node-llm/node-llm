import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLLM, type NodeLLMCore } from "@node-llm/core";
import { Mocker, mockLLM } from "../../src/index.js";

describe("Mocker media", () => {
  let mocker: Mocker;
  let llm: NodeLLMCore;

  beforeEach(() => {
    mocker = mockLLM({ strict: true });
    llm = createLLM({ provider: "elevenlabs", elevenlabsApiKey: "test-key" });
  });
  afterEach(() => mocker.clear());

  it("mocks speak() by its text", async () => {
    mocker.speak(/hello/i).respond({
      data: Buffer.from("audio").toString("base64"),
      timestamps: [{ text: "Hello", start: 0, end: 0.4 }]
    });
    const speech = await llm.speak("Hello there", { voice: "abc" });

    expect((await speech.toBuffer()).toString()).toBe("audio");
    expect(speech.voice).toBe("abc");
    expect(speech.timestamps).toEqual([{ text: "Hello", start: 0, end: 0.4 }]);
    expect(mocker.getLastCall("speak")?.prompt).toBe("Hello there");
  });

  it("refuses speech without a mock in strict mode", async () => {
    mocker.speak("Something else").respond({});
    await expect(llm.speak("Hello")).rejects.toThrow("Unexpected LLM call to 'speak'");
  });

  it("mocks generateVideo() and generateMusic()", async () => {
    const vertex = createLLM({
      provider: "vertex",
      vertexAccessToken: "token",
      vertexProject: "project"
    });
    mocker.generateVideo(/sunrise/).respond({ id: "job-1" });
    mocker.generateMusic("Calm piano").respond({ url: "https://mock.com/track.mp3" });

    const video = await vertex.generateVideo("A sunrise");
    expect(video.id).toBe("job-1");
    expect(video.mimeType).toBe("video/mp4");
    const track = await vertex.generateMusic("Calm piano");
    expect(track.url).toBe("https://mock.com/track.mp3");
    expect(mocker.getLastCall("generateMusic")?.prompt).toBe("Calm piano");
  });
});
