import { describe, it, expect } from "vitest";
import { createLLM } from "@node-llm/core";
import type { Provider } from "@node-llm/core";
import { createChat } from "../src/adapters/prisma/Chat.js";
import type { ChatStore } from "../src/Store.js";

const unused = [
  "findChat",
  "deleteChat",
  "updateMessage",
  "createToolCall",
  "finishToolCall",
  "createAgentSession",
  "findAgentSession",
  "updateAgentSession"
];

describe("webSearch option", () => {
  it("reaches core, as withWebSearch() does", async () => {
    const record = { id: "1", createdAt: new Date(), updatedAt: new Date() };
    const store = {
      ...Object.fromEntries(unused.map((method) => [method, async () => null])),
      createChat: async (chat: object) => ({ ...record, ...chat }),
      createMessage: async (message: object) => ({ ...record, ...message }),
      deleteMessage: async () => {},
      listMessages: async () => [],
      createRequest: async () => {},
      requestTotals: async () => ({ inputTokens: 0, outputTokens: 0, cost: 0 })
    } as unknown as ChatStore;
    const provider = {
      id: "fake",
      defaultModel: () => "m",
      chat: async () => ({ content: "answered without a search" })
    } as unknown as Provider;
    const chat = await createChat(store, createLLM({ provider }), { webSearch: { maxUses: 2 } });
    // A provider that can't search refuses it, so the option must have arrived.
    await expect(chat.ask("q")).rejects.toThrow(/search/i);
  });
});
