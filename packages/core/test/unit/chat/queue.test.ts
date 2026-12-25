import { describe, expect, it } from "vitest";
import { createLLM, defineAgent } from "../../../src/index.js";
import { Chat } from "../../../src/chat/Chat.js";
import { convertMessages } from "../../../src/providers/bedrock/mapper.js";
import { answerToolResults } from "../../../src/providers/mistral/utils.js";
import { PIIMaskMiddleware } from "../../../src/middlewares/PIIMaskMiddleware.js";
import { Message } from "../../../src/chat/Message.js";
import { answer, callTool, fakeProvider, lookup, texts } from "./fakeProvider.js";

type Mode = "ask" | "stream";
const run = async (chat: Chat, mode: Mode, question: string) => {
  if (mode === "ask") return String(await chat.ask(question));
  let text = "";
  for await (const chunk of chat.stream(question)) text += chunk.content ?? "";
  return text;
};

describe.each<Mode>(["ask", "stream"])("queue(), with %s", (mode) => {
  it("joins the running ask after its round of tool results", async () => {
    const { provider, requests } = fakeProvider([callTool("c1"), answer("Done")]);
    const chat: Chat = new Chat(provider, "m").withTool(
      lookup(() => {
        chat.queue("Use the EU file");
        chat.queue("Then email it", { steer: false });
        return "found";
      })
    );
    expect(await run(chat, mode, "Find it")).toBe("Done");
    expect(texts(requests[1]!)).toEqual([
      "user: Find it",
      "assistant: ",
      "tool: found",
      "user: Use the EU file"
    ]);
    expect(chat.queuedMessages.map((message) => message.content)).toEqual(["Then email it"]);
  });

  it("is answered in the same ask when it comes during the answer", async () => {
    const { provider, requests } = fakeProvider([
      () => {
        chat.queue("And in euros?");
        return answer("10 dollars. ");
      },
      answer("9 euros.")
    ]);
    const chat: Chat = new Chat(provider, "m");
    expect(await run(chat, mode, "Price?")).toBe(
      mode === "ask" ? "9 euros." : "10 dollars. 9 euros."
    );
    expect(texts(requests[1]!).slice(1)).toEqual([
      "assistant: 10 dollars. ",
      "user: And in euros?"
    ]);
    expect(chat.queuedMessages).toHaveLength(0);
  });

  it("is masked like the rest when it joins a running ask", async () => {
    const { provider, requests } = fakeProvider([callTool("c1"), answer("Done")]);
    const chat: Chat = new Chat(provider, "m", { middlewares: [new PIIMaskMiddleware()] }).withTool(
      lookup(() => {
        chat.queue("Write to ann@example.com");
        return "found";
      })
    );
    await run(chat, mode, "Find it");
    expect(texts(requests[1]!).at(-1)).toMatch(/^user: Write to \[/);
  });

  it("goes before the next ask's own message when it waited", async () => {
    const { provider, requests } = fakeProvider([answer("ok")]);
    const chat = new Chat(provider, "m");
    chat.queue("first", { steer: false });
    chat.queue("second");
    await run(chat, mode, "third");
    expect(texts(requests[0]!)).toEqual(["user: first", "user: second", "user: third"]);
  });

  it("follows the question when it comes right after the ask starts", async () => {
    const { provider, requests } = fakeProvider([answer("10 dollars. "), answer("9 euros.")]);
    const chat = new Chat(provider, "m");
    chat.queue("Hello");
    chat.queue("Never mind this").withdraw();
    const running = run(chat, mode, "Price?");
    chat.queue("And in euros?");
    chat.queue("Then email it", { steer: false });
    await running;
    expect(texts(requests[0]!)).toEqual(["user: Hello", "user: Price?"]);
    expect(texts(requests[1]!).slice(2)).toEqual([
      "assistant: 10 dollars. ",
      "user: And in euros?"
    ]);
    expect(chat.queuedMessages.map((message) => message.content)).toEqual(["Then email it"]);
  });
});

describe("a message queued right after an ask starts", () => {
  it("follows the question in an agent", async () => {
    const { provider, requests } = fakeProvider([answer("one"), answer("two")]);
    const agent = new (defineAgent({ model: "m" }))({ llm: createLLM({ provider }) });
    const running = agent.ask("First");
    agent.queue("Second");
    await running;
    expect(texts(requests[0]!)).toEqual(["user: First"]);
    expect(texts(requests[1]!).at(-1)).toBe("user: Second");
  });

  it("follows the question of a stream that is not being read yet", async () => {
    const { provider, requests } = fakeProvider([answer("one"), answer("two")]);
    const chat = new Chat(provider, "m");
    const stream = chat.stream("First");
    chat.queue("Second");
    for await (const _ of stream);
    expect(texts(requests[0]!)).toEqual(["user: First"]);
    expect(texts(requests[1]!).at(-1)).toBe("user: Second");
  });
});

describe("queued messages", () => {
  it("can be withdrawn until they join", async () => {
    const { provider, requests } = fakeProvider([answer("ok")]);
    const chat = new Chat(provider, "m");
    const kept = chat.queue("keep");
    const dropped = chat.queue("drop");
    expect(dropped.withdraw()).toBe(true);
    expect(dropped.withdraw()).toBe(false);
    await chat.ask("go");
    expect(kept.withdraw()).toBe(false);
    expect(texts(requests[0]!)).toEqual(["user: keep", "user: go"]);
  });

  it("can be taken to ask one by one", async () => {
    const { provider, requests } = fakeProvider([answer("1"), answer("2")]);
    const chat = new Chat(provider, "m");
    chat.queue("a", { steer: false });
    chat.queue("b", { steer: false });
    const replies: string[] = [];
    for (let next = chat.takeQueued(); next; next = chat.takeQueued()) {
      const later = chat.takeQueued();
      replies.push(String(await chat.ask(next.content)));
      if (later) replies.push(String(await chat.ask(later.content)));
    }
    expect(replies).toEqual(["1", "2"]);
    expect(texts(requests[0]!)).toEqual(["user: a"]);
  });

  it("carry files, and stay queued when a file can't be read", async () => {
    const { provider, requests } = fakeProvider([answer("ok")]);
    const chat = new Chat(provider, "m");
    chat.queue("look", { images: ["data:image/png;base64,UA=="] });
    await chat.ask("go");
    expect(requests[0]!.messages[0]!.content).toMatchObject([
      { type: "text", text: "look" },
      { type: "image_url" }
    ]);
    chat.queue("bad", { files: ["/no/such/file.txt"] });
    await expect(chat.ask("go")).rejects.toThrow();
    expect(chat.queuedMessages).toHaveLength(1);
  });

  it("fit providers that are strict about the order of roles", () => {
    const messages: Message[] = [
      { role: "user", content: "Find it" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "c", type: "function", function: { name: "f", arguments: "{}" } }]
      },
      { role: "tool", tool_call_id: "c", content: "found" },
      { role: "user", content: "Use the EU file" }
    ];
    const bedrock = convertMessages(messages).messages;
    expect(bedrock.map((message) => message.role)).toEqual(["user", "assistant", "user"]);
    expect(bedrock[2]!.content).toMatchObject([{ toolResult: {} }, { text: "Use the EU file" }]);
    expect(answerToolResults(messages).map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
      "user"
    ]);
  });
});

describe("agents", () => {
  it("queue messages and compact like a chat", async () => {
    const { provider, requests } = fakeProvider([answer("a1", 650), answer("S"), answer("a2")]);
    const Helper = defineAgent({ model: "m", compaction: { keepTokens: 1 } });
    const agent = new Helper({ llm: createLLM({ provider }) });
    await agent.ask("q1");
    agent.queue("one more thing");
    expect(agent.queuedMessages).toHaveLength(1);
    await agent.ask("q2");
    expect(agent.compaction).toEqual({ summary: "S", covered: 3 });
    expect(texts(requests[2]!).at(-1)).toBe("user: q2");
  });
});
