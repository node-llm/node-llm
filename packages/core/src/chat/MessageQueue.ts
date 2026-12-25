import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import type { Provider } from "../providers/Provider.js";
import { FileLoader } from "../utils/FileLoader.js";
import { mergeFileSecurity } from "../utils/FileSecurity.js";
import type { ChatOptions } from "./ChatOptions.js";
import {
  ContentPart,
  formatMultimodalContent,
  isBinaryContent,
  MessageContent
} from "./Content.js";
import type { Message } from "./Message.js";
import { ChatValidator } from "./Validation.js";

export interface QueueOptions {
  /**
   * `true` (the default) joins the ask that is running: after its next round of tool results, or
   * after its answer, which then goes on to answer this too. `false` waits for the next ask.
   */
  steer?: boolean;
  images?: string[];
  files?: string[];
}

/** A user message waiting to join the conversation. See `Chat.queue`. */
export interface QueuedMessage {
  readonly id: string;
  readonly content: string | ContentPart[];
  readonly steer: boolean;
  readonly images?: string[];
  readonly files?: string[];
  /** Takes the message out of the queue; false when it has already joined or was withdrawn. */
  withdraw(): boolean;
}

/** User messages that arrive while the chat is busy, in the order they came */
export class MessageQueue {
  private items: QueuedMessage[] = [];

  add(content: string | ContentPart[], options: QueueOptions = {}): QueuedMessage {
    const item: QueuedMessage = {
      id: randomUUID(),
      content,
      steer: options.steer ?? true,
      ...(options.images && { images: options.images }),
      ...(options.files && { files: options.files }),
      withdraw: () => this.remove(item)
    };
    this.items.push(item);
    return item;
  }

  get waiting(): readonly QueuedMessage[] {
    return [...this.items];
  }

  /** Those that join an ask already running */
  get steering(): readonly QueuedMessage[] {
    return this.items.filter((item) => item.steer);
  }

  take(): QueuedMessage | undefined {
    return this.items.shift();
  }

  private remove(item: QueuedMessage): boolean {
    const index = this.items.indexOf(item);
    if (index === -1) return false;
    this.items.splice(index, 1);
    return true;
  }

  /**
   * Adds `items` to `messages`, except any that have left the queue, and says whether any joined.
   * A message stays in the queue until its files are read, so a file that can't be read loses
   * nothing.
   */
  async joinTo(
    messages: Message[],
    chat: { provider: Provider; model: string; options: ChatOptions },
    items: readonly QueuedMessage[],
    onJoin?: (message: Message) => unknown
  ): Promise<boolean> {
    let joined = false;
    for (const item of items) {
      if (!this.items.includes(item)) continue;
      const files = [...(item.images ?? []), ...(item.files ?? [])];
      const content = await messageContent(item.content, files, chat);
      // A copy, so middleware that masks text never changes what the caller passed.
      const message: Message = { role: "user", content: structuredClone(content) };
      await onJoin?.(message);
      if (!this.remove(item)) continue;
      messages.push(message);
      joined = true;
    }
    return joined;
  }
}

/** A user message's content with its files read in. */
export async function messageContent(
  content: string | ContentPart[],
  files: string[],
  { provider, model, options }: { provider: Provider; model: string; options: ChatOptions }
): Promise<MessageContent> {
  if (files.length === 0) return content;
  const processed = await Promise.all(
    files.map((file) =>
      FileLoader.load(file, mergeFileSecurity(config.fileSecurity, options.fileSecurity))
    )
  );
  ChatValidator.validateVision(provider, model, processed.some(isBinaryContent), options);
  return formatMultimodalContent(content, processed);
}
