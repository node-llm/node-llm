/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { Agent, createLLM } from "@node-llm/core";
import type { ChatRequest, ChatResponse, Provider } from "@node-llm/core";
import { createChat } from "../src/adapters/prisma/Chat.js";
import { createAgentSession } from "../src/adapters/prisma/AgentSession.js";
import type { ChatStore } from "../src/Store.js";

function memoryStore() {
  let next = 0;
  const messages: any[] = [];
  const requests: any[] = [];
  const save = (record: any) => ({
    ...record,
    id: `${++next}`,
    createdAt: new Date(),
    updatedAt: new Date()
  });
  const store = {
    createChat: async (chat: any) => save(chat),
    createMessage: async (message: any) => {
      const record = save(message);
      messages.push(record);
      return record;
    },
    updateMessage: async (id: string, changes: any) =>
      Object.assign(
        messages.find((m) => m.id === id),
        changes
      ),
    deleteMessage: async () => {},
    listMessages: async (_chatId: string, { excludeIds = [] as string[] } = {}) =>
      messages.filter((m) => !excludeIds.includes(m.id)),
    createToolCall: async () => {},
    finishToolCall: async () => {},
    createRequest: async (request: any) => void requests.push(request),
    requestTotals: async () => ({ inputTokens: 0, outputTokens: 0, cost: 0 }),
    createAgentSession: async (session: any) => save(session)
  } as unknown as ChatStore;
  return { store, messages, requests };
}

function llmWith(replies: Array<[string, number]>) {
  const requests: ChatRequest[] = [];
  const provider = {
    id: "fake",
    capabilities: { getContextWindow: () => 100_000 },
    defaultModel: () => "m",
    chat: async (request: ChatRequest): Promise<ChatResponse> => {
      const [content, input] = replies[requests.length]!;
      requests.push({ ...request, messages: [...request.messages] });
      const usage = { input_tokens: input, output_tokens: 5, total_tokens: input + 5 };
      return { content, usage };
    }
  } as unknown as Provider;
  return { llm: createLLM({ provider }), requests };
}

const LONG = "x".repeat(6000);

describe("compaction", () => {
  it("summarizes a stored chat, keeps the summary for the next ask, and records its request", async () => {
    const { store, messages, requests } = memoryStore();
    const { llm, requests: sent } = llmWith([
      [LONG, 100],
      ["SUMMARY", 700],
      ["a2", 200],
      ["a3", 210]
    ]);
    const chat = await createChat(store, llm, {
      model: "m",
      compaction: { atTokens: 600, keepTokens: 1 }
    });
    await chat.ask("q1");
    await chat.ask("q2");
    expect(chat.compaction).toEqual({ summary: "SUMMARY", covered: 2 });
    await chat.ask("q3");

    const last = sent[3]!.messages.map((m) => String(m.content));
    expect(last[0]).toContain("SUMMARY");
    expect(last.slice(2)).toEqual(["q2", "a2", "q3"]);
    expect(messages.map((m) => m.content)).toEqual(["q1", LONG, "q2", "a2", "q3", "a3"]);
    expect(requests.map((r) => r.inputTokens)).toEqual([100, 700, 200, 210]);
  });

  it("records an agent session's summaries", async () => {
    class Helper extends Agent {
      static model = "m";
      static compaction = { atTokens: 600, keepTokens: 1 };
    }
    const { store, requests } = memoryStore();
    const { llm } = llmWith([
      ["a1", 650],
      ["SUMMARY", 700],
      ["a2", 200]
    ]);
    const session = await createAgentSession(store, llm, Helper as any);
    await session.ask("q1");
    await session.ask("q2");
    expect(requests.map((r) => r.inputTokens)).toEqual([650, 700, 200]);
  });
});
