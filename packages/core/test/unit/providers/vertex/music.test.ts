import { afterEach, describe, expect, it, vi } from "vitest";
import { createLLM } from "../../../../src/llm.js";
import { GeneratedMusic } from "../../../../src/media/GeneratedMedia.js";
import { GLOBAL, KEY, REGIONAL, bodyOf, callsTo, json, mockGoogle } from "./helpers.js";

const LYRIA_2 = `${REGIONAL}/v1/projects/shop-project/locations/us-central1/publishers/google/models/lyria-002:predict`;

function llm() {
  return createLLM({ provider: "vertex", vertexCredentials: JSON.stringify(KEY) });
}

describe("Vertex AI music: Lyria", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("generates an instrumental track with lyria-002 by default", async () => {
    const fetchMock = mockGoogle((url) =>
      url === LYRIA_2
        ? json({ predictions: [{ audioContent: "V2F2", mimeType: "audio/wav" }] })
        : undefined
    );

    const track = await llm().generateMusic("Upbeat Kerala festival drums", {
      negativePrompt: "vocals"
    });

    expect(track).toBeInstanceOf(GeneratedMusic);
    expect(track.data).toBe("V2F2");
    expect(track.mimeType).toBe("audio/wav");
    expect(track.usage).toEqual({ provider: "vertex", model: "lyria-002", count: 1, seconds: 30 });
    expect(bodyOf(callsTo(fetchMock, ":predict")[0]!)).toEqual({
      instances: [{ prompt: "Upbeat Kerala festival drums", negative_prompt: "vocals" }],
      parameters: {}
    });
  });

  it("does not send sample_count with a seed", async () => {
    const fetchMock = mockGoogle(() => json({ predictions: [{ audioContent: "V2F2" }] }));
    await llm().generateMusic("Drums", { seed: 7, n: 2 });
    expect(bodyOf(callsTo(fetchMock, ":predict")[0]!)).toEqual({
      instances: [{ prompt: "Drums", seed: 7 }],
      parameters: {}
    });
  });

  it("uses the interactions API for Lyria 3", async () => {
    const fetchMock = mockGoogle((url) =>
      url === `${GLOBAL}/v1/projects/shop-project/locations/global/interactions`
        ? json({
            id: "int-9",
            status: "completed",
            steps: [
              {
                type: "model_output",
                content: [
                  { type: "text", text: "Bright percussion." },
                  { type: "audio", mime_type: "audio/mpeg", data: "TXAz" }
                ]
              }
            ]
          })
        : undefined
    );

    const track = await llm().generateMusic("Drums", { model: "lyria-3-clip-preview" });

    expect(track.data).toBe("TXAz");
    expect(track.mimeType).toBe("audio/mpeg");
    expect(track.metadata).toMatchObject({ text: ["Bright percussion."] });
    expect(bodyOf(callsTo(fetchMock, "/interactions")[0]!)).toEqual({
      model: "lyria-3-clip-preview",
      input: [{ type: "user_input", content: [{ type: "text", text: "Drums" }] }]
    });
  });
});
