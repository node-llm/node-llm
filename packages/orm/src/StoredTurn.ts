/* eslint-disable @typescript-eslint/no-explicit-any */
import { randomUUID } from "node:crypto";
import type { ContentPart, Usage } from "@node-llm/core";
import type { ChatStore, MessageUpdate } from "./Store.js";

/** Core's `QueueOptions`, repeated so that older versions of core still type-check. */
export interface QueueSettings {
  /**
   * `true` (the default) joins the ask that is running: after its next round of tool results, or
   * after its answer, which then goes on to answer this too. `false` waits for the next ask.
   */
  steer?: boolean;
  images?: string[];
  files?: string[];
}

/** A user message waiting to join the conversation; it is saved once it joins. */
export interface StoredQueuedMessage {
  readonly id: string;
  readonly content: string | ContentPart[];
  readonly steer: boolean;
  readonly images?: string[];
  readonly files?: string[];
  /** Takes the message out of the queue; false when it has already joined or was withdrawn. */
  withdraw(): boolean;
}

interface Item extends StoredQueuedMessage {
  /** The message in core's own queue, while an ask that may take it runs */
  handle?: { id: string; withdraw(): boolean };
  core?: CoreQueue;
  /** Its row, when an ask is starting with it */
  rowId?: string;
}

/** What a core chat or agent has from core 1.31.0 on */
interface CoreQueue {
  queue?(content: any, options?: QueueSettings): { id: string; withdraw(): boolean };
  readonly queuedMessages?: readonly { id: string }[];
}

/**
 * The messages queued on a stored chat or session. They are kept here rather than in core's
 * queue, which a stored chat makes anew for each ask, and handed to core while an ask runs.
 */
export class StoredQueue {
  private items: Item[] = [];
  private running?: CoreQueue;

  add(content: string | ContentPart[], options: QueueSettings = {}): StoredQueuedMessage {
    if (this.running) requireQueue(this.running);
    const item: Item = {
      id: randomUUID(),
      content,
      steer: options.steer ?? true,
      ...(options.images && { images: options.images }),
      ...(options.files && { files: options.files }),
      withdraw: () => {
        if (!this.items.includes(item) || item.rowId) return false;
        if (item.handle && !item.handle.withdraw()) return false;
        this.remove(item);
        return true;
      }
    };
    this.items.push(item);
    if (this.running) this.hand(item, this.running);
    return item;
  }

  get waiting(): readonly StoredQueuedMessage[] {
    return this.inQueue();
  }

  take(): StoredQueuedMessage | undefined {
    return this.inQueue().find((item) => item.withdraw());
  }

  /** The messages an ask starting now takes with it */
  starting(): Item[] {
    return this.inQueue();
  }

  /**
   * Starts core's ask with `items` before its own message. `start` must call core's `ask()` or
   * `stream()` at once: what is handed over after that call follows the question.
   */
  run<R>(core: CoreQueue, items: Item[], start: () => R): R {
    if (this.items.length > 0) requireQueue(core);
    for (const item of items) this.hand(item, core);
    const result = start();
    this.running = core;
    for (const item of this.items) if (!item.handle) this.hand(item, core);
    return result;
  }

  /** Takes out the messages that have joined core's conversation, and returns them. */
  joined(core: CoreQueue): Item[] {
    const joined = this.items.filter((item) => item.core === core && !isWaiting(item));
    for (const item of joined) this.remove(item);
    return joined;
  }

  /** Takes back what never joined, to wait for the next ask. */
  release(core: CoreQueue): void {
    if (this.running === core) this.running = undefined;
    for (const item of this.items) {
      if (item.core !== core) continue;
      item.handle?.withdraw();
      item.handle = item.core = undefined;
    }
  }

  private inQueue(): Item[] {
    return this.items.filter((item) => !item.rowId && isWaiting(item));
  }

  private hand(item: Item, core: CoreQueue): void {
    const { steer, images, files } = item;
    item.handle = core.queue!(item.content, { steer, images, files });
    item.core = core;
  }

  private remove(item: Item): void {
    this.items = this.items.filter((other) => other !== item);
  }
}

/** False once core has taken the message into the conversation */
function isWaiting({ handle, core }: Item): boolean {
  return !handle || !!core?.queuedMessages?.some((message) => message.id === handle.id);
}

function requireQueue(core: CoreQueue): void {
  if (typeof core.queue !== "function") {
    throw new Error("queue() needs @node-llm/core 1.31.0 or later.");
  }
}

/** The response fields an answer's row is made of */
interface Answer {
  content?: string | null;
  meta?: unknown;
  usage?: Usage;
  thinking?: { text?: string; signature?: string; tokens?: number };
  model?: string;
  provider?: string;
}

/**
 * One ask as the store records it: the user's message and the answer's row, and, when queued
 * messages join, a row for each of them and one for every answer in between, in the order the
 * model saw them.
 */
export class StoredTurn {
  /** The row of the answer being written now */
  messageId!: string;
  /** Rows made when the ask started, which are not history yet */
  readonly rowIds: string[] = [];
  /** Whether a queued message joined while the ask ran */
  steered = false;
  /** What the answer being written now has used, over all its requests */
  readonly usage = { input_tokens: 0, output_tokens: 0 };
  private last?: Answer;
  private core?: CoreQueue;

  private constructor(
    private readonly store: ChatStore,
    private readonly chatId: string,
    private readonly queue: StoredQueue,
    private readonly items: Item[],
    /** The fields of the answer so far, when a queued message ends it; the last response's if unset */
    private readonly closeAnswer?: () => MessageUpdate
  ) {}

  /** `items` are the queue's `starting()`, read before anything was awaited. */
  static async open(
    store: ChatStore,
    chatId: string,
    message: string,
    queue: StoredQueue,
    items: Item[],
    closeAnswer?: () => MessageUpdate
  ): Promise<StoredTurn> {
    const turn = new StoredTurn(store, chatId, queue, items, closeAnswer);
    for (const item of items) item.rowId = "saving";
    try {
      for (const item of items) item.rowId = await turn.createRow("user", textOf(item.content));
      await turn.createRow("user", message);
      turn.messageId = await turn.createRow("assistant", null);
    } catch (error) {
      for (const item of items) item.rowId = undefined;
      throw error;
    }
    return turn;
  }

  /** See `StoredQueue.run`. */
  run<R>(core: CoreQueue, start: () => R): R {
    this.core = core;
    return this.queue.run(core, this.items, start);
  }

  /** Call with each response of the ask. */
  answered(response: Answer): void {
    this.last = response;
    this.usage.input_tokens += response.usage?.input_tokens || 0;
    this.usage.output_tokens += response.usage?.output_tokens || 0;
  }

  /** Saves the queued messages that have joined; call before each request. */
  async saveJoined(): Promise<void> {
    if (!this.core) return;
    // Those the ask started with have their rows.
    const joined = this.queue.joined(this.core).filter((item) => !item.rowId);
    if (joined.length === 0) return;
    this.steered = true;
    const usage = { inputTokens: this.usage.input_tokens, outputTokens: this.usage.output_tokens };
    const answer = this.closeAnswer?.() ?? answerFields(this.last ?? {});
    const update = { ...answer, ...usage };
    if (!update.content) update.contentRaw = STEERED;
    await this.store.updateMessage(this.messageId, update);
    for (const item of joined) await this.createRow("user", textOf(item.content));
    this.messageId = await this.createRow("assistant", null);
    this.usage.input_tokens = this.usage.output_tokens = 0;
  }

  /** Saves the answer the ask ended with. */
  async finish(answer: MessageUpdate): Promise<any> {
    const usage = this.steered && {
      inputTokens: this.usage.input_tokens,
      outputTokens: this.usage.output_tokens
    };
    return this.store.updateMessage(this.messageId, { ...answer, ...usage });
  }

  /** Removes the empty answer of an ask that failed, and keeps what the user said. */
  async fail(): Promise<void> {
    await this.saveJoined();
    for (const item of this.items) {
      // It goes back to the queue, so its row goes: the next ask saves it again.
      if (!item.rowId || !isWaiting(item)) continue;
      await this.store.deleteMessage(item.rowId);
      item.rowId = undefined;
    }
    await this.store.deleteMessage(this.messageId);
  }

  /** Call when the ask is over, however it ended. */
  close(): void {
    if (this.core) this.queue.release(this.core);
  }

  private async createRow(role: string, content: string | null): Promise<string> {
    const { id } = await this.store.createMessage({ chatId: this.chatId, role, content });
    this.rowIds.push(id);
    return id;
  }
}

/** Marks the row of a turn that only called tools before a queued message joined it */
const STEERED = JSON.stringify({ steered: true });

/** Whether a row holds no text for the model: a turn that only called tools. */
export function isEmptySteeredRow(row: {
  role: string;
  content: string | null;
  contentRaw?: string | null;
}): boolean {
  return row.role === "assistant" && !row.content && row.contentRaw === STEERED;
}

/** An answer as the columns of its row */
export function answerFields(response: Answer): MessageUpdate {
  return {
    content: response.content ?? "",
    contentRaw: JSON.stringify(response.meta),
    inputTokens: response.usage?.input_tokens || 0,
    outputTokens: response.usage?.output_tokens || 0,
    thinkingText: response.thinking?.text || null,
    thinkingSignature: response.thinking?.signature || null,
    thinkingTokens: response.thinking?.tokens || null,
    modelId: response.model || null,
    provider: response.provider || null
  };
}

function textOf(content: string | ContentPart[]): string {
  if (typeof content === "string") return content;
  return content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}
