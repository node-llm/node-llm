import { describe, it, expect } from "vitest";
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { Chat } from "../../../src/chat/Chat.js";
import { FakeProvider } from "../../fake-provider.js";
import { ToolDefinition, defineTool } from "../../../src/chat/Tool.js";
import { Agent } from "../../../src/agent/Agent.js";
import { requestTools } from "../../../src/chat/ToolSearch.js";

const tenant = new AsyncLocalStorage<string>();

function tenantTool(name = "whoami", exclusive = false): ToolDefinition {
  return {
    type: "function",
    function: { name, parameters: { type: "object", properties: { n: { type: "number" } } } },
    ...(exclusive ? { exclusive: true } : {}),
    handler: async ({ n }: { n: number }) => {
      await new Promise((resolve) => setTimeout(resolve, 5 + (3 - (n ?? 0)) * 3));
      return `${tenant.getStore() ?? "none"} ${n ?? ""}`.trim();
    }
  };
}

function calls(names: string[]) {
  return {
    content: null,
    tool_calls: names.map((name, i) => ({
      id: `c${i + 1}`,
      type: "function" as const,
      function: { name, arguments: JSON.stringify({ n: i + 1 }) }
    }))
  };
}

function toolResults(provider: FakeProvider) {
  return provider.lastRequest!.messages.filter((m) => m.role === "tool").map((m) => m.content);
}

describe("aroundToolCall", () => {
  it("runs every tool inside the handler's context, concurrently too, in ask and stream", async () => {
    for (const mode of ["ask", "stream"] as const) {
      const provider = new FakeProvider([calls(["whoami", "whoami", "whoami"]), "done"]);
      const chat = new Chat(provider, "m", { tools: [tenantTool()], toolConcurrency: true });
      chat.aroundToolCall((_call, run) => tenant.run("acme", run));
      if (mode === "ask") await chat.ask("go");
      else for await (const _chunk of chat.stream("go")) void _chunk;
      expect(toolResults(provider), mode).toEqual(["acme 1", "acme 2", "acme 3"]);
    }
  });

  it("nests several handlers, the first registered outermost", async () => {
    const order: string[] = [];
    const provider = new FakeProvider([calls(["whoami"]), "done"]);
    const chat = new Chat(provider, "m", { tools: [tenantTool()] });
    chat
      .aroundToolCall(async (call, run) => {
        order.push(`outer in ${call.function.name}`);
        await run();
        order.push("outer out");
      })
      .aroundToolCall(async (_call, run) => {
        order.push("inner in");
        await run();
        order.push("inner out");
      });
    await chat.ask("go");
    expect(order).toEqual(["outer in whoami", "inner in", "inner out", "outer out"]);
  });

  it("skips a call whose handler never runs it, and tells the model it was cancelled", async () => {
    let ran = false;
    const provider = new FakeProvider([calls(["whoami"]), "done"]);
    const tool = tenantTool();
    const handler = tool.handler!;
    tool.handler = async (args) => {
      ran = true;
      return handler(args);
    };
    const chat = new Chat(provider, "m", { tools: [tool] });
    chat.aroundToolCall(() => undefined);
    await chat.ask("go");
    expect(ran).toBe(false);
    expect(toolResults(provider)).toEqual(["Action cancelled by user."]);
  });

  it("still reports a tool error that a handler swallowed", async () => {
    const provider = new FakeProvider([calls(["boom"]), "done"]);
    const boom: ToolDefinition = {
      type: "function",
      function: { name: "boom", parameters: { type: "object", properties: {} } },
      handler: async () => {
        throw new Error("kaput");
      }
    };
    const chat = new Chat(provider, "m", { tools: [boom] });
    chat.aroundToolCall(async (_call, run) => {
      await run().catch(() => undefined);
    });
    await chat.ask("go");
    expect(toolResults(provider)[0]).toContain("kaput");
  });

  it("runs each call once even when a handler calls run twice", async () => {
    let runs = 0;
    const provider = new FakeProvider([calls(["whoami"]), "done"]);
    const tool = tenantTool();
    const handler = tool.handler!;
    tool.handler = async (args) => {
      runs++;
      return handler(args);
    };
    const chat = new Chat(provider, "m", { tools: [tool] });
    chat.aroundToolCall(async (_call, run) => {
      await run();
      await run();
    });
    await chat.ask("go");
    expect(runs).toBe(1);
  });

  it("waits for a tool a handler started without awaiting", async () => {
    const provider = new FakeProvider([calls(["whoami"]), "done"]);
    const chat = new Chat(provider, "m", { tools: [tenantTool()] });
    chat.aroundToolCall((_call, run) => {
      void run();
    });
    await chat.ask("go");
    expect(toolResults(provider)).toEqual(["none 1"]);
  });

  it("is declared once on an agent", async () => {
    const provider = new FakeProvider([calls(["whoami"]), "done"]);
    class TenantAgent extends Agent {
      static override model = "m";
      static override tools = [tenantTool()];
      static override aroundToolCall = (_call: unknown, run: () => Promise<void>) =>
        tenant.run("globex", run);
    }
    const llm = { chat: (model: string, options: object) => new Chat(provider, model, options) };
    await new TenantAgent({ llm: llm as never }).ask("go");
    expect(toolResults(provider)).toEqual(["globex 1"]);
  });
});

describe("exclusive tools", () => {
  it("runs exclusive calls alone, after the concurrent ones, keeping call order", async () => {
    const log: string[] = [];
    let running = 0;
    const tool = (name: string, exclusive: boolean): ToolDefinition => ({
      type: "function",
      function: { name, parameters: { type: "object", properties: {} } },
      ...(exclusive ? { exclusive: true } : {}),
      handler: async () => {
        running++;
        log.push(`${name} start (${running} running)`);
        await new Promise((resolve) => setTimeout(resolve, 10));
        running--;
        return name;
      }
    });
    const provider = new FakeProvider([calls(["click", "fetch", "click", "fetch"]), "done"]);
    const chat = new Chat(provider, "m", {
      tools: [tool("click", true), tool("fetch", false)],
      toolConcurrency: true
    });
    await chat.ask("go");
    expect(log).toEqual([
      "fetch start (1 running)",
      "fetch start (2 running)",
      "click start (1 running)",
      "click start (1 running)"
    ]);
    expect(toolResults(provider)).toEqual(["click", "fetch", "click", "fetch"]);
  });

  it("is set on class and defineTool tools, and never sent to the provider", () => {
    const Click = defineTool({
      name: "click",
      description: "Click",
      schema: z.object({}),
      exclusive: true,
      execute: async () => "ok"
    });
    const definition = new Click().toLLMTool();
    expect(definition.exclusive).toBe(true);
    const sent = requestTools([definition], [])!;
    expect(sent[0]).not.toHaveProperty("exclusive");
    expect(JSON.stringify(sent)).not.toContain("exclusive");
  });
});
