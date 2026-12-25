import { describe, expect, it, vi } from "vitest";
import { Chat } from "../../../src/chat/Chat.js";
import { CompactionEvent } from "../../../src/chat/Compaction.js";
import { answer, callTool, fakeProvider, lookup, texts } from "./fakeProvider.js";

const NOTE = "[This is a summary of the earlier part of our conversation";
type Mode = "ask" | "stream";
const run = async (chat: Chat, mode: Mode, question: string) => {
  if (mode === "ask") return String(await chat.ask(question));
  let text = "";
  for await (const chunk of chat.stream(question)) text += chunk.content ?? "";
  return text;
};

describe.each<Mode>(["ask", "stream"])("withCompaction, with %s", (mode) => {
  it("summarizes older turns at 60% of the window, and sends the summary instead", async () => {
    const { provider, requests } = fakeProvider([
      answer("a1", 100),
      answer("a2", 650),
      answer("SUMMARY", 700),
      answer("a3", 200),
      answer("a4", 220)
    ]);
    const events: CompactionEvent[] = [];
    const chat = new Chat(provider, "m")
      .withInstructions("Be brief")
      .withCompaction({ keepTokens: 1 })
      .onCompaction((event) => void events.push(event));
    for (const n of [1, 2, 3, 4]) expect(await run(chat, mode, `q${n}`)).toBe(`a${n}`);

    const written = texts(requests[2]!);
    expect(written[0]).toContain("system: Write a summary");
    expect(written[1]).toContain("user: <conversation>\nuser:\nq1\n\nassistant:\na1\n\nuser:\nq2");
    expect(requests[2]!.tools).toBeUndefined();

    const [system, summary, ...rest] = texts(requests[3]!);
    expect(system).toBe("system: Be brief");
    expect(summary).toContain(NOTE);
    expect(summary).toContain("SUMMARY");
    expect(rest).toEqual(["assistant: Understood. I will continue from this summary.", "user: q3"]);
    // The next request keeps the summary, and doesn't write another.
    expect(texts(requests[4]!).slice(-3)).toEqual(["user: q3", "assistant: a3", "user: q4"]);
    expect(requests).toHaveLength(5);

    // The history keeps every message, and the summary's own usage counts.
    expect(chat.history.map((message) => String(message.content))).toEqual([
      "Be brief",
      "q1",
      "a1",
      "q2",
      "a2",
      "q3",
      "a3",
      "q4",
      "a4"
    ]);
    expect(chat.totalUsage.input_tokens).toBe(100 + 650 + 700 + 200 + 220);
    expect(chat.compaction).toEqual({ summary: "SUMMARY", covered: 4 });
    expect(events).toMatchObject([
      { covered: 4, model: "m", provider: "fake", usage: { input_tokens: 700 } }
    ]);
  });

  it("works inside one long turn, keeping its question and whole rounds of tools", async () => {
    const { provider, requests } = fakeProvider([
      callTool("c1", 300),
      callTool("c2", 700),
      answer("SUMMARY"),
      answer("Done", 100)
    ]);
    const chat = new Chat(provider, "m").withTool(lookup()).withCompaction({ keepTokens: 1 });
    expect(await run(chat, mode, "Find it")).toBe("Done");

    const last = requests[3]!.messages;
    expect(texts(requests[3]!).slice(1, 3)).toEqual([
      "assistant: Understood. I will continue from this summary.",
      "user: Find it"
    ]);
    expect(last[3]!.tool_calls?.[0]?.id).toBe("c2");
    expect(last[4]).toMatchObject({ role: "tool", tool_call_id: "c2" });
    expect(last).toHaveLength(5);
    expect(texts(requests[2]!)[1]).toContain("Called lookup (c1) with {}\n\nResult of c1:\nfound");
  });

  it.each([
    ["is cut off", { ...answer("Half a summ"), finish_reason: "max_tokens" }],
    ["is empty", answer("")],
    [
      "fails",
      () => {
        throw new Error("overloaded");
      }
    ]
  ])("goes on without a summary that %s, and tries again later", async (_name, bad) => {
    const { provider, requests } = fakeProvider([
      answer("a1", 650),
      bad,
      answer("a2", 660),
      answer("SUMMARY"),
      answer("a3")
    ]);
    const chat = new Chat(provider, "m").withCompaction({ keepTokens: 1 });
    await run(chat, mode, "q1");
    expect(await run(chat, mode, "q2")).toBe("a2");
    expect(texts(requests[2]!)).toEqual(["user: q1", "assistant: a1", "user: q2"]);
    expect(chat.compaction).toBeUndefined();
    await run(chat, mode, "q3");
    expect(chat.compaction?.covered).toBe(4);
  });
});

describe("compaction", () => {
  it("updates the earlier summary once the chat has grown again", async () => {
    const { provider, requests } = fakeProvider([
      answer("a1", 650),
      answer("FIRST"),
      answer("a2", 610),
      answer("SECOND"),
      answer("a3")
    ]);
    const chat = new Chat(provider, "m").withCompaction({ keepTokens: 1, model: "small" });
    for (const question of ["q1", "q2", "q3"]) await chat.ask(question);
    expect(requests[1]!.model).toBe("small");
    const [, request] = texts(requests[3]!);
    expect(request).toContain("<earlier_summary>\nFIRST\n</earlier_summary>");
    expect(request).not.toContain("q1");
    expect(chat.compaction).toEqual({ summary: "SECOND", covered: 4 });
  });

  it("doesn't summarize again and again when what it keeps is large", async () => {
    const big = "x".repeat(3000);
    const { provider, requests } = fakeProvider([
      answer("a1", 650),
      answer("SUMMARY"),
      answer("a2", 1000),
      answer("a3", 1010)
    ]);
    const chat = new Chat(provider, "m").withCompaction({ keepTokens: 1 });
    await chat.ask("q1");
    await chat.ask(big);
    await chat.ask("q3");
    expect(requests).toHaveLength(4);
  });

  it("measures a loaded chat by its text, and takes over a saved summary", async () => {
    const messages = [
      { role: "user" as const, content: "x".repeat(6000) },
      { role: "assistant" as const, content: "a1" }
    ];
    const first = fakeProvider([answer("SUMMARY"), answer("a2")]);
    const chat = new Chat(first.provider, "m", { messages }).withCompaction({ keepTokens: 1 });
    await chat.ask("q2");
    expect(first.requests).toHaveLength(2);

    const saved = JSON.parse(JSON.stringify(chat.compaction));
    const second = fakeProvider([answer("a2")]);
    await new Chat(second.provider, "m", { messages, compaction: { resume: saved } }).ask("q2");
    expect(texts(second.requests[0]!)[0]).toContain("SUMMARY");
    expect(texts(second.requests[0]!).at(-1)).toBe("user: q2");

    const third = fakeProvider([answer("a2")]);
    const other = new Chat(third.provider, "m").withCompaction({ resume: saved, atTokens: 9999 });
    await other.ask("q2");
    expect(texts(third.requests[0]!)).toEqual(["user: q2"]);
  });

  it("shows the text to summarize to beforeRequest hooks", async () => {
    const { provider, requests } = fakeProvider([answer("a1", 650), answer("S"), answer("a2")]);
    const chat = new Chat(provider, "m").withCompaction({ keepTokens: 1 });
    chat.beforeRequest(async (messages) =>
      messages.map((message) => ({
        ...message,
        content: String(message.content).replaceAll("secret", "***")
      }))
    );
    await chat.ask("my secret");
    await chat.ask("q2");
    expect(texts(requests[1]!)[1]).toContain("my ***");
    expect(texts(requests[1]!)[1]).not.toContain("secret");
  });

  it("compacts when asked, and says when there is nothing to compact", async () => {
    const { provider } = fakeProvider([answer("a1"), answer("a2"), answer("SUMMARY")], null);
    const chat = new Chat(provider, "m");
    await chat.ask("q1");
    expect(await chat.compact()).toBe(false);
    await chat.ask("q2");
    expect(await chat.compact()).toBe(true);
    expect(chat.compaction).toEqual({ summary: "SUMMARY", covered: 2 });
    expect(await chat.compact()).toBe(false);
  });

  it("leaves the oldest results, then messages, out of a text too long to summarize", async () => {
    const { provider, requests } = fakeProvider(
      [callTool("c1"), answer("a1", 5000), answer("S"), answer("a2")],
      1000
    );
    const chat = new Chat(provider, "m")
      .withTool(lookup(() => "y".repeat(5000)))
      .withCompaction({ keepTokens: 1 });
    await chat.ask("q1");
    await chat.ask("q2");
    const [, text] = texts(requests[2]!);
    expect(text).toContain("Result of c1:\n[Result left out");
    expect(text).toContain("user:\nq1");
  });

  it("stays off without the setting, and for a model with no known window", async () => {
    const plain = fakeProvider([answer("a1", 9999), answer("a2")]);
    const chat = new Chat(plain.provider, "m");
    await chat.ask("q1");
    await chat.ask("q2");
    expect(plain.requests).toHaveLength(2);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unknown = fakeProvider([answer("a1", 9999), answer("a2")], null);
    const other = new Chat(unknown.provider, "no-window").withCompaction();
    await other.ask("q1");
    await other.ask("q2");
    expect(unknown.requests).toHaveLength(2);
    warn.mockRestore();
  });
});
