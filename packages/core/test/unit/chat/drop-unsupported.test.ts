import { describe, it, expect } from "vitest";
import { Chat } from "../../../src/chat/Chat.js";
import { FakeProvider } from "../../fake-provider.js";
import { BadRequestError, UnsupportedParameterError } from "../../../src/errors/index.js";
import { handleOpenAIError } from "../../../src/providers/openai/Errors.js";
import { ChatRequest } from "../../../src/providers/Provider.js";

const rejects = (parameter: string) =>
  new UnsupportedParameterError(
    `Unsupported parameter: '${parameter}' is not supported with this model.`,
    parameter,
    {},
    "openai",
    "o3"
  );

class RecordingProvider extends FakeProvider {
  requests: ChatRequest[] = [];
  override async chat(request: ChatRequest) {
    this.requests.push(request);
    return super.chat(request);
  }
  override async *stream(request: ChatRequest) {
    this.requests.push(request);
    yield* super.stream(request);
  }
}

describe("withDropUnsupported", () => {
  it("sends the request again without a parameter the model rejects, in ask and stream", async () => {
    for (const mode of ["ask", "stream"] as const) {
      const provider = new RecordingProvider([rejects("temperature"), "hello"]);
      const chat = new Chat(provider, "o3", { temperature: 0.2 }).withDropUnsupported();
      let content: string;
      if (mode === "ask") content = (await chat.ask("hi")).content;
      else {
        content = "";
        for await (const chunk of chat.stream("hi")) content += chunk.content;
      }
      expect(content, mode).toBe("hello");
      expect(provider.requests[0]!.temperature, mode).toBe(0.2);
      expect(provider.requests[1], mode).not.toHaveProperty("temperature");
    }
  });

  it("drops several parameters one at a time", async () => {
    const provider = new RecordingProvider([rejects("temperature"), rejects("max_tokens"), "ok"]);
    const chat = new Chat(provider, "o3", {
      temperature: 0.2,
      maxTokens: 50
    }).withDropUnsupported();
    expect((await chat.ask("hi")).content).toBe("ok");
    expect(provider.requests[2]).not.toHaveProperty("temperature");
    expect(provider.requests[2]).not.toHaveProperty("max_tokens");
  });

  it("drops a parameter set with withParams", async () => {
    const provider = new RecordingProvider([rejects("top_p"), "ok"]);
    const chat = new Chat(provider, "o3").withParams({ top_p: 0.5 }).withDropUnsupported();
    await chat.ask("hi");
    expect(provider.requests[1]).not.toHaveProperty("top_p");
  });

  it("fails as before when it is off", async () => {
    const provider = new RecordingProvider([rejects("temperature"), "hello"]);
    const chat = new Chat(provider, "o3", { temperature: 0.2 });
    await expect(chat.ask("hi")).rejects.toBeInstanceOf(BadRequestError);
    expect(provider.requests).toHaveLength(1);
  });

  it("fails when the request does not set the rejected parameter", async () => {
    const provider = new RecordingProvider([rejects("seed"), "hello"]);
    const chat = new Chat(provider, "o3").withDropUnsupported();
    await expect(chat.ask("hi")).rejects.toBeInstanceOf(UnsupportedParameterError);
    expect(provider.requests).toHaveLength(1);
  });
});

describe("UnsupportedParameterError from OpenAI", () => {
  const response = (error: object) =>
    new Response(JSON.stringify({ error }), {
      status: 400,
      headers: { "content-type": "application/json" }
    });

  it("names the parameter from code and param, and stays a BadRequestError", async () => {
    const error = await handleOpenAIError(
      response({
        message: "Unsupported value: 'temperature' does not support 0.2 with this model.",
        type: "invalid_request_error",
        param: "temperature",
        code: "unsupported_value"
      }),
      "o3"
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UnsupportedParameterError);
    expect(error).toBeInstanceOf(BadRequestError);
    expect((error as UnsupportedParameterError).parameter).toBe("temperature");
    expect((error as Error).name).toBe("BadRequestError");
    expect((error as BadRequestError).status).toBe(400);
  });

  it("reads the parameter from the message when there is no param", async () => {
    const error = await handleOpenAIError(
      response({ message: "Unsupported parameter: 'max_tokens' is not supported with this model." })
    ).catch((e: unknown) => e);
    expect((error as UnsupportedParameterError).parameter).toBe("max_tokens");
  });

  it("leaves other bad requests as they were", async () => {
    const error = await handleOpenAIError(response({ message: "Invalid input" })).catch(
      (e: unknown) => e
    );
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error).not.toBeInstanceOf(UnsupportedParameterError);
  });
});
