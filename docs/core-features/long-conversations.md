---
layout: default
title: Long Conversations
nav_order: 6
parent: Core Features
description: Keep a chat within its model's window by summarizing older messages, and add messages while it is still working.
---

# {{ page.title }} <span style="background-color: #0d9488; color: white; padding: 1px 6px; border-radius: 3px; font-size: 0.65em; font-weight: 600; vertical-align: middle;">v1.31.0+</span>
{: .no_toc }

{{ page.description }}
{: .fs-6 .fw-300 }

## Table of contents
{: .no_toc .text-delta }

1. TOC
{:toc}

---

## Summarizing Older Messages

Every request sends the whole conversation, so a long chat costs more with each turn and in the end no longer fits its model. `withCompaction()` summarizes the older messages before that happens, and requests send the summary in their place:

```ts
import { createLLM } from "@node-llm/core";

const llm = createLLM({ provider: "anthropic" });

const chat = llm.chat("claude-sonnet-5-6").withCompaction();
```

It is off unless you turn it on, and works with every provider, for `ask()` and `stream()`, and between the tool rounds of one long turn.

- **The history keeps everything.** `chat.history` still holds every message; only what is sent changes.
- **The latest messages stay as they are.** A tool call is never separated from its result, and in a long turn the question being worked on is sent word for word.
- **A summary that fails is skipped.** If it is empty, cut off or the request fails, NodeLLM logs a warning, sends the whole conversation, and tries again before the next request.
- **Its cost counts.** What a summary used is part of `chat.totalUsage` and of the ask's `maxCost`.

### Options

| Option | Default | Description |
| :--- | :--- | :--- |
| `atTokens` | 60% of the model's window, at most 400,000 | Summarize once a request would have this many input tokens |
| `keepTokens` | 15% of `atTokens` | About how much of the latest messages stays as it is |
| `model` | The chat's model | The model that writes the summary, from the same provider |
| `instructions` | NodeLLM's own | What the summary must hold |
| `resume` | - | A summary saved from `chat.compaction` |

An economical model often writes good summaries:

```ts
chat.withCompaction({ atTokens: 100_000, model: "claude-haiku-5-5" });
```

The model's window comes from the model registry. For a model it doesn't know, pass `atTokens`; without it, such a chat is not compacted, and NodeLLM logs a warning once.

### Doing It Yourself

`compact()` summarizes everything before the latest turn right away, such as when a user asks for it. It returns `false` when there is nothing older, and throws when the summary fails. Call it between asks:

```ts
await chat.compact();
```

### Watching and Saving Summaries

```ts
chat.onCompaction(({ summary, covered, tokens, usage }) => {
  console.log(`Summarized ${covered} messages at ${tokens} tokens for $${usage?.cost}`);
});
```

`chat.compaction` is the summary in use, as plain JSON. Save it beside the messages, and a chat loaded later goes on from it instead of paying for a new one:

```ts
const saved = { messages: chat.history, compaction: chat.compaction };

const later = llm.chat("claude-sonnet-5-6", {
  messages: [...saved.messages],
  compaction: { resume: saved.compaction }
});
```

### Good to Know

- The first request after a summary starts a new prompt cache, since the start of the conversation changed. Another summary waits until the chat has grown by a quarter of `atTokens`.
- `beforeRequest` hooks see the summary's request too, so a content policy that masks text applies to it.
- A summary leaves details out. Keep facts that must never be lost in the chat's instructions, which are always sent in full.
- To only leave out old tool results, without a summary, see `withContextBudget()`. The two work together.

---

## Adding Messages While It Works

`queue()` adds a user message while an ask is running, from anywhere in your app. By default it steers that ask:

```ts
const working = chat.ask("Research our three competitors and write a report");

// The user types something else while the model is still calling tools:
chat.queue("Leave out Acme, they closed last year");

const report = await working;
```

The message joins after the next round of tool results. If the model is already writing its answer, the message joins after it, and the same `ask()` or stream goes on to answer it too. `ask()` returns the last answer; the earlier one is in `chat.history`. A stream carries both.

Use `steer: false` for something that should wait. The next `ask()` sends it before its own message:

```ts
chat.queue("Then translate it into French", { steer: false });
```

Or ask what is waiting one by one:

```ts
for (let next = chat.takeQueued(); next; next = chat.takeQueued()) {
  await chat.ask(next.content, { images: next.images, files: next.files });
}
```

`queue()` takes `images` and `files` like `ask()`, and returns a handle. `withdraw()` takes the message back, and returns `false` when it has already joined:

```ts
const queued = chat.queue("Use the EU prices", { images: ["./prices.png"] });

queued.withdraw();
chat.queuedMessages; // what is still waiting, oldest first
```

- Queueing alone never starts a request.
- When a tool ends the turn with `halt()`, or the ask fails or is cancelled, messages that have not joined stay in the queue.
- Middleware can change a message before it joins a running ask, in `onQueuedMessage(ctx, message)`. `PIIMaskMiddleware` masks it there.

---

## In Agents

```ts
import { Agent, createLLM } from "@node-llm/core";

class Researcher extends Agent {
  static model = "claude-sonnet-5-6";
  static compaction = { atTokens: 100_000, model: "claude-haiku-5-5" };
}

const agent = new Researcher({ llm: createLLM({ provider: "anthropic" }) });
agent.queue("Only use sources from this year");
```

Agents also have `onCompaction()`, `compaction`, `queuedMessages` and `takeQueued()`.

## With the ORM

`chat.withCompaction()` works on chats from `@node-llm/orm` 0.15.0, and agent sessions follow their agent's `compaction`. The database keeps every message, and each summary is recorded as a request. The summary itself lives in memory: save `chat.compaction`, and pass it as `compaction: { resume }` when you load the chat again.

`queue()`, `queuedMessages` and `takeQueued()` work on chats and agent sessions from `@node-llm/orm` 0.16.0:

```ts
const working = chat.ask("Research our three competitors and write a report");
chat.queue("Leave out Acme, they closed last year");

const last = await working; // the database row of the last answer
const rows = await chat.messages(); // every row, in order (an ORM method; core chats have chat.history)
```

A queued message is saved when it joins, and until then it lives in memory. An answer it follows gets a row of its own. When it joins after tool results, the row before it holds the tool calls and may have no text. `images` and `files` go to the model, and only the text is saved, as with `ask()`.
