import { afterEach, describe, expect, it } from "vitest";
import { Agent, config, createLLM, NodeLLM, type Provider } from "../../../src/index.js";
import { Configuration } from "../../../src/config.js";
import type { ChatRequest, ChatResponse, ChatChunk } from "../../../src/providers/Provider.js";

const call = {
  id: "call_1",
  type: "function" as const,
  function: { name: "delete_order", arguments: "{}" }
};

/** Asks for the tool once, then answers. */
function toolCallingProvider(): Provider {
  const answered = (request: ChatRequest) => request.messages.some((m) => m.role === "tool");
  return {
    id: "fake",
    defaultModel: () => "fake-model",
    formatToolResultMessage: (id: string, content: string) => ({
      role: "tool",
      tool_call_id: id,
      content
    }),
    async chat(request: ChatRequest): Promise<ChatResponse> {
      return answered(request) ? { content: "done" } : { content: null, tool_calls: [call] };
    },
    async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
      if (answered(request)) yield { content: "done" };
      else yield { content: "", tool_calls: [call] };
    }
  } as unknown as Provider;
}

function orderTool() {
  const tool = {
    runs: 0,
    type: "function" as const,
    function: { name: "delete_order", parameters: { type: "object", properties: {} } },
    handler: async () => {
      tool.runs++;
      return "deleted";
    }
  };
  return tool;
}

const settings = (chat: unknown) => {
  const { toolExecution, toolConcurrency, contextBudget } = (
    chat as { options: Record<string, unknown> }
  ).options;
  return { toolExecution, toolConcurrency, contextBudget };
};

describe("tool settings on an instance", () => {
  const original = {
    toolExecution: config.toolExecution,
    toolConcurrency: config.toolConcurrency,
    contextBudget: config.contextBudget
  };
  afterEach(() => {
    Object.assign(config, original);
  });

  it("asks before running a tool when createLLM() says confirm", async () => {
    const llm = createLLM({ provider: toolCallingProvider(), toolExecution: "confirm" });
    const tool = orderTool();
    const asked: string[] = [];

    await llm
      .chat()
      .withTool(tool)
      .onConfirmToolCall((c) => {
        asked.push(c.function.name);
        return false;
      })
      .ask("Delete it");

    expect(asked).toEqual(["delete_order"]);
    expect(tool.runs).toBe(0);
  });

  it("does the same while streaming", async () => {
    const llm = createLLM({ provider: toolCallingProvider(), toolExecution: "confirm" });
    const tool = orderTool();
    const asked: string[] = [];
    const chat = llm
      .chat()
      .withTool(tool)
      .onConfirmToolCall((c) => {
        asked.push(c.function.name);
        return false;
      });

    for await (const _chunk of chat.stream("Delete it")) void _chunk;

    expect(asked).toEqual(["delete_order"]);
    expect(tool.runs).toBe(0);
  });

  it("runs no tool in dry-run mode, on chats and on agents", async () => {
    const llm = createLLM({ provider: toolCallingProvider(), toolExecution: "dry-run" });
    const tool = orderTool();
    await llm.chat().withTool(tool).ask("Delete it");

    class OrderAgent extends Agent {
      static override model = "fake-model";
      static override tools = [tool];
    }
    await new OrderAgent({ llm }).ask("Delete it");

    expect(tool.runs).toBe(0);
  });

  it("applies all three settings, and a chat's own win", () => {
    const contextBudget = { perResult: 0.1 };
    const llm = createLLM({
      provider: toolCallingProvider(),
      toolExecution: "confirm",
      toolConcurrency: 3,
      contextBudget
    });

    expect(settings(llm.chat())).toEqual({
      toolExecution: "confirm",
      toolConcurrency: 3,
      contextBudget
    });
    expect(
      settings(
        llm.chat("m", { toolExecution: "auto", toolConcurrency: false, contextBudget: null })
      )
    ).toEqual({ toolExecution: "auto", toolConcurrency: false, contextBudget: null });
  });

  it("keeps them through withProvider(), which can change them", () => {
    const llm = createLLM({ toolExecution: "confirm", toolConcurrency: 3 });
    const scoped = llm.withProvider("ollama", { toolConcurrency: 5 });

    expect(settings(scoped.chat("m"))).toMatchObject({
      toolExecution: "confirm",
      toolConcurrency: 5
    });
    expect(settings(llm.chat("m", { provider: "ollama" }))).toMatchObject({
      toolExecution: "confirm"
    });
  });

  it("follows a later change to the global config when the instance sets nothing", () => {
    const llm = createLLM({ provider: toolCallingProvider() });
    const scoped = llm.withProvider("ollama");
    const fromGlobal = NodeLLM.withProvider("ollama");

    config.toolExecution = "confirm";
    config.toolConcurrency = 2;

    for (const instance of [llm, scoped, fromGlobal]) {
      expect(settings(instance.chat("m"))).toMatchObject({
        toolExecution: "confirm",
        toolConcurrency: 2
      });
    }
  });

  it("lets an instance choose auto when the global config says confirm", () => {
    config.toolExecution = "confirm";
    const llm = createLLM({ provider: toolCallingProvider(), toolExecution: "auto" });
    expect(settings(llm.chat()).toolExecution).toBe("auto");
  });

  it("reads them from a Configuration object", () => {
    const own = new Configuration();
    own.toolExecution = "confirm";
    const llm = createLLM(own as unknown as Parameters<typeof createLLM>[0]).withProvider("ollama");
    expect(settings(llm.chat("m")).toolExecution).toBe("confirm");
  });
});
