/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { Agent, createLLM } from "@node-llm/core";
import type { ChatRequest, Provider } from "@node-llm/core";
import { createChat, loadChat } from "../src/adapters/prisma/Chat.js";
import { createAgentSession, loadAgentSession } from "../src/adapters/prisma/AgentSession.js";
import type { ChatStore } from "../src/Store.js";

function memoryStore() {
  let next = 0;
  const messages: any[] = [];
  const toolCalls: any[] = [];
  const requests: any[] = [];
  const records = new Map<string, any>();
  const save = (record: any) => {
    const saved = { ...record, id: `${++next}`, createdAt: new Date(), updatedAt: new Date() };
    records.set(saved.id, saved);
    return saved;
  };
  const store = {
    createChat: async (chat: any) => save(chat),
    findChat: async (id: string) => records.get(id) ?? null,
    createMessage: async (message: any) => {
      const record = save(message);
      messages.push(record);
      return record;
    },
    updateMessage: async (id: string, changes: any) => Object.assign(records.get(id), changes),
    deleteMessage: async (id: string) =>
      void messages.splice(
        messages.findIndex((m) => m.id === id),
        1
      ),
    listMessages: async (_chatId: string, { excludeIds = [] as string[] } = {}) =>
      messages.filter((m) => !excludeIds.includes(m.id)),
    createToolCall: async (call: any) => void toolCalls.push(call),
    listToolCalls: async () => toolCalls,
    finishToolCall: async (messageId: string, id: string, { result }: any) => {
      toolCalls.find((c) => c.messageId === messageId && c.toolCallId === id).result = result;
    },
    createRequest: async (request: any) => void requests.push(request),
    requestTotals: async () => ({ inputTokens: 0, outputTokens: 0, cost: 0 }),
    createAgentSession: async (session: any) => save(session),
    findAgentSession: async (id: string) => records.get(id) ?? null
  } as unknown as ChatStore;
  const rows = () => messages.map((m) => `${m.role}: ${m.content}`);
  return { store, messages, toolCalls, requests, rows };
}

const TOOL = "call the tool";
type Reply = string | Error | (() => string);

function fakeLLM(replies: Reply[]) {
  const sent: string[][] = [];
  const answer = (request: ChatRequest) => {
    const reply = replies[sent.length]!;
    sent.push(request.messages.map((m) => `${m.role}: ${m.content ?? ""}`));
    if (reply instanceof Error) throw reply;
    const content = typeof reply === "function" ? reply() : reply;
    const usage = { input_tokens: 10 * sent.length, output_tokens: 1, total_tokens: 11 };
    if (content !== TOOL) return { content, usage };
    const call = {
      id: `c${sent.length}`,
      type: "function" as const,
      function: { name: "look", arguments: "{}" }
    };
    return { content: "", usage, tool_calls: [call] };
  };
  const provider = {
    id: "fake",
    capabilities: { supportsTools: () => true, getContextWindow: () => 100_000 },
    defaultModel: () => "m",
    formatToolResultMessage: (id: string, content: string) => ({
      role: "tool",
      tool_call_id: id,
      content
    }),
    chat: async (request: ChatRequest) => answer(request),
    async *stream(request: ChatRequest) {
      const { content, ...rest } = answer(request);
      if (content) yield { content };
      yield { content: "", ...rest, done: true };
    }
  } as unknown as Provider;
  return { llm: createLLM({ provider, maxRetries: 0 }), sent };
}

const tool = (run: () => void) => ({
  type: "function" as const,
  function: { name: "look", description: "Look", parameters: { type: "object", properties: {} } },
  handler: async () => {
    run();
    return "found";
  }
});

class Helper extends Agent {
  static model = "m";
}

const modes = [
  ["a chat", "ask"],
  ["a chat", "askStream"],
  ["an agent session", "ask"],
  ["an agent session", "askStream"]
] as const;

describe.each(modes)("queue() on %s, with %s", (kind, mode) => {
  const open = async (store: ChatStore, llm: any): Promise<any> =>
    kind === "a chat"
      ? createChat(store, llm, { model: "m" })
      : createAgentSession(store, llm, Helper as any);
  const reopen = async (store: ChatStore, llm: any, id: string): Promise<any> =>
    kind === "a chat"
      ? loadChat(store, llm, id, { model: "m" })
      : loadAgentSession(store, llm, Helper as any, id);
  const ask = async (chat: any, message: string): Promise<any> => {
    if (mode === "ask") return chat.ask(message);
    const stream = chat.askStream(message);
    for (;;) {
      const { done, value } = await stream.next();
      if (done) return value;
    }
  };

  it("follows a question just asked, and saves both answers", async () => {
    const { store, messages, requests, rows } = memoryStore();
    const { llm, sent } = fakeLLM(["10 dollars", "9 euros", "ok"]);
    const chat = await open(store, llm);
    const running = ask(chat, "Price?");
    const queued = chat.queue("In euros?");
    const record = await running;

    expect(sent[0]!.at(-1)).toBe("user: Price?");
    expect(sent[1]!.slice(-3)).toEqual([
      "user: Price?",
      "assistant: 10 dollars",
      "user: In euros?"
    ]);
    expect(rows()).toEqual([
      "user: Price?",
      "assistant: 10 dollars",
      "user: In euros?",
      "assistant: 9 euros"
    ]);
    expect(record).toMatchObject({ id: messages[3].id, content: "9 euros" });
    expect(messages.map((m) => m.inputTokens)).toEqual([undefined, 10, undefined, 20]);
    expect(requests.map((r) => r.messageId)).toEqual([messages[1].id, messages[3].id]);
    expect(queued.withdraw()).toBe(false);
    expect(chat.queuedMessages).toHaveLength(0);

    const loaded = await reopen(store, llm, chat.id);
    await ask(loaded, "Thanks");
    expect(sent[2]).toEqual([...rows().slice(0, 4), "user: Thanks"]);
  });

  it("joins after a round of tool results, and loads again in that order", async () => {
    const { store, messages, toolCalls, rows } = memoryStore();
    const { llm, sent } = fakeLLM([TOOL, "Done", "ok"]);
    const chat = await open(store, llm);
    chat.withTool(tool(() => chat.queue("Use the EU file")));
    await ask(chat, "Find it");

    expect(sent[1]!.slice(-2)).toEqual(["tool: found", "user: Use the EU file"]);
    expect(rows()).toEqual([
      "user: Find it",
      "assistant: ",
      "user: Use the EU file",
      "assistant: Done"
    ]);
    expect(toolCalls).toMatchObject([{ messageId: messages[1].id, result: "found" }]);

    await ask(await reopen(store, llm, chat.id), "Thanks");
    // Never an empty assistant message, which providers reject.
    const texts = sent[2]!.filter((m) => m !== "assistant: " && !m.startsWith("tool"));
    expect(texts).toEqual([
      "user: Find it",
      "user: Use the EU file",
      "assistant: Done",
      "user: Thanks"
    ]);
    if (kind === "a chat") expect(sent[2]).not.toContain("assistant: ");
  });

  it("waits for the next ask with steer: false, and can be withdrawn or taken", async () => {
    const { store, rows } = memoryStore();
    const { llm, sent } = fakeLLM(["a1", "a2"]);
    const chat = await open(store, llm);
    const running = ask(chat, "q1");
    chat.queue("later", { steer: false });
    const dropped = chat.queue("dropped", { steer: false });
    chat.queue("taken", { steer: false });
    await running;
    expect(dropped.withdraw()).toBe(true);
    expect(dropped.withdraw()).toBe(false);
    expect(rows()).toEqual(["user: q1", "assistant: a1"]);

    const [later] = chat.queuedMessages;
    expect(chat.queuedMessages.map((m: any) => m.content)).toEqual(["later", "taken"]);
    expect(chat.takeQueued()).toBe(later);
    await ask(chat, "q2");
    expect(rows().slice(2)).toEqual(["user: taken", "user: q2", "assistant: a2"]);
    expect(sent[1]!.slice(-2)).toEqual(["user: taken", "user: q2"]);
    expect(chat.queuedMessages).toHaveLength(0);
  });

  it("keeps what was said, and what still waits, when the ask fails", async () => {
    const { store, rows } = memoryStore();
    const { llm } = fakeLLM(["a1", new Error("down"), "a2"]);
    const chat = await open(store, llm);
    const running = ask(chat, "q1");
    chat.queue("and this?");
    chat.queue("later", { steer: false });
    await expect(running).rejects.toThrow("down");
    expect(rows()).toEqual(["user: q1", "assistant: a1", "user: and this?"]);
    expect(chat.queuedMessages.map((m: any) => m.content)).toEqual(["later"]);
  });

  it("goes back to the queue when its file can't be read", async () => {
    const { store, rows } = memoryStore();
    const { llm } = fakeLLM(["a1"]);
    const chat = await open(store, llm);
    const queued = chat.queue("see this", { files: ["./missing.txt"] });
    await expect(ask(chat, "q1")).rejects.toThrow();
    expect(rows()).toEqual(["user: q1"]);
    expect(chat.queuedMessages).toEqual([queued]);
    expect(queued.withdraw()).toBe(true);
    await ask(chat, "q2");
    expect(rows().slice(1)).toEqual(["user: q2", "assistant: a1"]);
  });
});

it("says which core queue() needs", async () => {
  const { store, rows } = memoryStore();
  const core = {
    ...Object.fromEntries(
      ["onToolCallStart", "onToolCallEnd", "beforeRequest", "afterResponse"].map((n) => [
        n,
        () => {}
      ])
    ),
    ask: async () => ({ content: "a1", meta: {} })
  };
  const chat = await createChat(store, { chat: () => core } as any);
  await chat.ask("q1");
  expect(rows()).toEqual(["user: q1", "assistant: a1"]);
  chat.queue("more");
  await expect(chat.ask("q2")).rejects.toThrow("@node-llm/core 1.31.0");
  expect(chat.queuedMessages).toHaveLength(1);
});
