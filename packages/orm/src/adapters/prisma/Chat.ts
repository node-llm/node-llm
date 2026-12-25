/* eslint-disable @typescript-eslint/no-explicit-any */
import type { NodeLLMCore, ChatChunk, AskOptions, ContentPart, Usage } from "@node-llm/core";
import { BaseChat, type ChatRecord, type ChatOptions } from "../../BaseChat.js";
import type { ChatStore } from "../../Store.js";
import { toStore } from "./PrismaStore.js";
import { StoppedByStoreError } from "../../errors.js";
import { redactorFor, type StoreRedactor } from "../../redact.js";
import {
  answerFields,
  isEmptySteeredRow,
  StoredQueue,
  StoredTurn,
  type QueueSettings,
  type StoredQueuedMessage
} from "../../StoredTurn.js";

export { type ChatRecord, type ChatOptions };

export interface MessageRecord {
  id: string;
  chatId: string;
  role: string;
  content: string | null;
  contentRaw: string | null;
  reasoning: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  thinkingText: string | null;
  thinkingSignature: string | null;
  thinkingTokens: number | null;
  modelId: string | null;
  provider: string | null;
  createdAt: Date;
}

export interface TableNames {
  chat?: string;
  message?: string;
  toolCall?: string;
  request?: string;
}

/**
 * A chat whose messages, tool calls and requests are recorded in a store: a Prisma client's
 * database by default, or any ChatStore.
 */
export class Chat extends BaseChat {
  private store: ChatStore;
  private persistenceConfig: Required<NonNullable<ChatOptions["persistence"]>>;
  /** Set when the store asks to stop; the next request throws it instead */
  private stopReason?: string;
  private messageQueue = new StoredQueue();

  constructor(
    prismaOrStore: unknown,
    private llm: NodeLLMCore,
    record: ChatRecord,
    options: ChatOptions = {},
    tableNames: TableNames = {}
  ) {
    super(record, options);
    this.store = toStore(prismaOrStore, tableNames);

    this.persistenceConfig = {
      toolCalls: options.persistence?.toolCalls ?? true,
      requests: options.persistence?.requests ?? true
    };
  }

  /**
   * Internal prep for core Chat instance with persistence hooks.
   */
  private async prepareCoreChat(history: any[] = [], turn: StoredTurn) {
    const provider = this.localOptions.provider || this.record.provider;
    const model = this.localOptions.model || this.record.model;

    const llmInstance = provider ? this.llm.withProvider(provider as string) : this.llm;

    // `schema` needs core's own normalization (raw Zod schema -> Schema
    // instance), so it's applied via withSchema() below rather than spread
    // as a raw ChatOptions field.
    const { schema, ...chatOptions } = this.localOptions;

    const coreChat = llmInstance.chat(model || undefined, {
      messages: history,
      ...chatOptions,
      middlewares: this.customMiddlewares
    }) as any;

    // Register tools
    if (this.customTools.length > 0) {
      coreChat.withTools(this.customTools);
    }

    if (schema) {
      coreChat.withSchema(schema);
    }

    // --- Persistence Hooks ---

    coreChat.onToolCallStart(async (call: any) => {
      // Only persist if toolCalls persistence is enabled
      if (this.persistenceConfig.toolCalls) {
        await this.store.createToolCall({
          messageId: turn.messageId,
          toolCallId: call.id,
          name: call.function?.name || "unknown",
          arguments: JSON.stringify(call.function?.arguments || {}),
          thought: (call as any).thought || null,
          thoughtSignature: (call as any).thought_signature || null
        });
      }

      // User hooks
      for (const h of this.userHooks.onToolCallStart) await h(call);
    });

    coreChat.onToolCallEnd(async (call: any, result: any) => {
      // Only persist if toolCalls persistence is enabled
      if (this.persistenceConfig.toolCalls) {
        const resString = typeof result === "string" ? result : JSON.stringify(result);

        await this.store.finishToolCall(turn.messageId, call.id, {
          result: resString,
          thought: (call as any).thought || null
        });
      }

      // User hooks
      for (const h of this.userHooks.onToolCallEnd) await h(call, result);
    });

    coreChat.beforeRequest(async () => {
      await turn.saveJoined();
      if (this.stopReason !== undefined) throw new StoppedByStoreError(this.stopReason);
    });

    // Subagents started from this chat's tools (Agent.toTool, runAgents): their requests are
    // recorded under this chat's answer, and the store's `{ stop }` stops them too.
    coreChat.beforeSubagentRequest?.(async () => {
      if (this.stopReason !== undefined) throw new StoppedByStoreError(this.stopReason);
    });
    coreChat.afterSubagentResponse?.(async (sub: any) => {
      if (!this.persistenceConfig.requests) return;
      const recorded = await this.store.createRequest({
        chatId: this.id,
        messageId: turn.messageId,
        provider: sub.provider || "unknown",
        model: sub.model || "unknown",
        statusCode: 200,
        duration: sub.latency || 0,
        inputTokens: sub.usage?.input_tokens || 0,
        outputTokens: sub.usage?.output_tokens || 0,
        cachedTokens: sub.usage?.cached_tokens,
        cost: sub.usage?.cost || 0
      });
      if (recorded && recorded.stop !== undefined) this.stopReason = recorded.stop;
    });

    coreChat.onCompaction?.(async (event: any) => {
      // Tool calls are not part of the next ask's history, so only a summary of what was stored
      // before this ask can be used again.
      const stored = history.filter((m) => m.role !== "system" && m.role !== "developer").length;
      if (event.covered <= stored && this.localOptions.compaction) {
        const resume = { summary: event.summary, covered: event.covered };
        this.localOptions.compaction = { ...this.localOptions.compaction, resume };
      }
      if (!this.persistenceConfig.requests) return;
      const recorded = await this.store.createRequest({
        chatId: this.id,
        messageId: turn.messageId,
        provider: event.provider,
        model: event.model,
        statusCode: 200,
        duration: event.latency || 0,
        inputTokens: event.usage?.input_tokens || 0,
        outputTokens: event.usage?.output_tokens || 0,
        cachedTokens: event.usage?.cached_tokens,
        cost: event.usage?.cost || 0
      });
      if (recorded && recorded.stop !== undefined) this.stopReason = recorded.stop;
    });

    coreChat.afterResponse(async (finalResp: any) => {
      this.log(
        `Internal afterResponse triggered. Calling ${this.userHooks.afterResponse.length} user hooks.`
      );

      // User hooks
      for (const h of this.userHooks.afterResponse) {
        const modified = await h(finalResp);
        if (modified) finalResp = modified;
      }
      turn.answered(finalResp);

      // Only persist if requests persistence is enabled
      if (this.persistenceConfig.requests) {
        const recorded = await this.store.createRequest({
          chatId: this.id,
          messageId: turn.messageId,
          provider: finalResp.provider || provider || "unknown",
          model: finalResp.model || model || "unknown",
          statusCode: 200,
          duration: finalResp.latency || 0,
          inputTokens: finalResp.usage?.input_tokens || 0,
          outputTokens: finalResp.usage?.output_tokens || 0,
          cachedTokens: finalResp.usage?.cached_tokens,
          cost: finalResp.usage?.cost || 0
        });
        if (recorded && recorded.stop !== undefined) this.stopReason = recorded.stop;
      }

      return finalResp;
    });

    // Other core hooks
    if (this.userHooks.onNewMessage.length > 0) {
      coreChat.onNewMessage(async () => {
        for (const h of this.userHooks.onNewMessage) await h();
      });
    }

    if (this.userHooks.onEndMessage.length > 0) {
      coreChat.onEndMessage(async (msg: any) => {
        for (const h of this.userHooks.onEndMessage) await h(msg);
      });
    }

    if (this.userHooks.onBeforeRequest.length > 0) {
      coreChat.beforeRequest(async (msgs: any) => {
        let current = msgs;
        for (const h of this.userHooks.onBeforeRequest) {
          const mod = await h(current);
          if (mod) current = mod;
        }
        return current;
      });
    }

    if (this.userHooks.onToolCallError.length > 0) {
      coreChat.onToolCallError(async (call: any, error: Error) => {
        // First handler to return a directive (STOP/CONTINUE/RETRY) wins,
        // but every handler still runs so all of them get to observe it.
        let directive: any;
        for (const h of this.userHooks.onToolCallError) {
          const value = await h(call, error);
          if (value !== undefined && directive === undefined) {
            directive = value;
          }
        }
        return directive;
      });
    }

    if (this.userHooks.onConfirmToolCall.length > 0) {
      coreChat.onConfirmToolCall(async (call: any) => {
        // Every registered handler must approve for the call to proceed.
        for (const h of this.userHooks.onConfirmToolCall) {
          const approved = await h(call);
          if (approved === false) return false;
        }
        return true;
      });
    }

    return coreChat;
  }

  /**
   * Adds a user message while an ask is running, from anywhere in the app. It joins after the next
   * round of tool results, or after the answer, which then goes on to answer it too; with
   * `steer: false`, or when nothing is running, it goes before the next ask's own message. It is
   * saved when it joins. Needs @node-llm/core 1.31.0.
   */
  queue(content: string | ContentPart[], options?: QueueSettings): StoredQueuedMessage {
    return this.messageQueue.add(content, options);
  }

  /** The messages still waiting, oldest first. They live in memory, not in the store. */
  get queuedMessages(): readonly StoredQueuedMessage[] {
    return this.messageQueue.waiting;
  }

  /** Takes the oldest waiting message out of the queue, to ask it on its own. */
  takeQueued(): StoredQueuedMessage | undefined {
    return this.messageQueue.take();
  }

  /** The stored conversation before this turn, as core takes it. */
  private async historyBefore(turn: StoredTurn) {
    const records = await this.store.listMessages(this.id, { excludeIds: turn.rowIds });
    return records
      .filter((m) => !isEmptySteeredRow(m))
      .map((m: any) => ({ role: m.role, content: m.content || "" }));
  }

  /**
   * Send a message and persist the conversation. With messages queued while it runs, the record
   * returned is the last answer's; `messages()` has the ones before.
   */
  async ask(message: string, options: AskOptions = {}): Promise<MessageRecord> {
    // Read before anything is awaited: what is queued from here on follows this message.
    const queued = this.messageQueue.starting();
    const turn = await StoredTurn.open(this.store, this.id, message, this.messageQueue, queued);

    try {
      const coreChat = await this.prepareCoreChat(await this.historyBefore(turn), turn);
      const response = await turn.run<Promise<any>>(coreChat, () => coreChat.ask(message, options));

      return (await turn.finish({
        ...answerFields(response),
        content: response.content
      })) as MessageRecord;
    } catch (error) {
      // Delete the empty assistant message, but keep the user message
      // so there's a record of what was asked (useful for debugging)
      await turn.fail();
      throw error;
    } finally {
      turn.close();
    }
  }

  /**
   * Stream a response and persist the conversation.
   * Yields ChatChunk objects for full visibility of thinking, content, and tools.
   */
  askStream(
    message: string,
    options: AskOptions = {}
  ): AsyncGenerator<ChatChunk, MessageRecord, undefined> {
    return this.streamTurn(message, options, this.messageQueue.starting());
  }

  private async *streamTurn(
    message: string,
    options: AskOptions,
    queued: ReturnType<StoredQueue["starting"]>
  ): AsyncGenerator<ChatChunk, MessageRecord, undefined> {
    let fullContent = "";
    let metadata: any = {};
    /** The answer so far as its row, starting the next one */
    const takeAnswer = () => {
      const answer = {
        content: fullContent,
        contentRaw: JSON.stringify(metadata),
        inputTokens: metadata.input_tokens || 0,
        outputTokens: metadata.output_tokens || 0,
        thinkingText: metadata.thinking?.text || null,
        thinkingSignature: metadata.thinking?.signature || null,
        thinkingTokens: metadata.thinking?.tokens || null,
        modelId: this.localOptions.model || this.record.model || null,
        provider: this.localOptions.provider || this.record.provider || null
      };
      fullContent = "";
      metadata = {};
      return answer;
    };
    const turn = await StoredTurn.open(
      this.store,
      this.id,
      message,
      this.messageQueue,
      queued,
      takeAnswer
    );

    try {
      const coreChat = await this.prepareCoreChat(await this.historyBefore(turn), turn);
      const stream = turn.run<AsyncIterable<ChatChunk>>(coreChat, () =>
        coreChat.stream(message, options)
      );

      for await (const chunk of stream) {
        if (chunk.content) {
          fullContent += chunk.content;
        }

        // Yield the full chunk to the caller
        yield chunk;
        if (chunk.usage) {
          metadata = { ...metadata, ...chunk.usage };
        }
        if (chunk.thinking) {
          metadata.thinking = { ...(metadata.thinking || {}), ...chunk.thinking };
          if (chunk.thinking.text) {
            metadata.thinking.text = (metadata.thinking.text || "") + chunk.thinking.text;
          }
        }
        for (const key of ["citations", "webSources"]) {
          const found = (chunk as any)[key];
          if (found) metadata[key] = [...(metadata[key] || []), ...found];
        }
      }

      return (await turn.finish(takeAnswer())) as MessageRecord;
    } catch (error) {
      // Delete the empty assistant message, but keep the user message
      // so there's a record of what was asked (useful for debugging)
      await turn.fail();
      throw error;
    } finally {
      turn.close();
    }
  }

  /**
   * Get all messages for this chat.
   */
  async messages(): Promise<MessageRecord[]> {
    return (await this.store.listMessages(this.id)) as MessageRecord[];
  }

  /**
   * Returns a usage summary for this chat session.
   */
  async stats(): Promise<Usage> {
    const totals = await this.store.requestTotals(this.id);

    return {
      input_tokens: totals.inputTokens,
      output_tokens: totals.outputTokens,
      total_tokens: totals.inputTokens + totals.outputTokens,
      cost: totals.cost
    };
  }
}

/**
 * Creates a new chat session, recorded through a Prisma client or any ChatStore.
 */
export async function createChat<T = Record<string, any>>(
  prismaOrStore: unknown,
  llm: NodeLLMCore,
  options: ChatOptions & { tableNames?: TableNames; redact?: StoreRedactor } & T = {} as any
): Promise<Chat> {
  const {
    model,
    provider,
    instructions,
    metadata,
    tableNames: _tableNames,
    debug: _debug,
    persistence: _persistence,
    middlewares: _middlewares,
    maxToolCalls: _maxToolCalls,
    thinking: _thinking,
    temperature: _temperature,
    maxTokens: _maxTokens,
    headers: _headers,
    requestTimeout: _requestTimeout,
    params: _params,
    redact: _redact,
    ...extras
  } = options;

  const store = toStore(
    prismaOrStore,
    options.tableNames,
    redactorFor(options.redact, options.middlewares)
  );
  if (options.debug) console.log(`[@node-llm/orm] createChat: store=${store.constructor.name}`);

  const record = await store.createChat({
    model,
    provider,
    instructions,
    metadata: metadata ?? null,
    ...(extras as any)
  });

  return new Chat(store, llm, record, options, options.tableNames);
}

/**
 * Loads an existing chat session from a Prisma client or any ChatStore.
 */
export async function loadChat(
  prismaOrStore: unknown,
  llm: NodeLLMCore,
  chatId: string,
  options: ChatOptions & { tableNames?: TableNames; debug?: boolean; redact?: StoreRedactor } = {}
): Promise<Chat | null> {
  const store = toStore(
    prismaOrStore,
    options.tableNames,
    redactorFor(options.redact, options.middlewares)
  );
  if (options.debug) console.log(`[@node-llm/orm] loadChat: store=${store.constructor.name}`);

  const record = await store.findChat(chatId);
  if (!record) return null;

  return new Chat(store, llm, record, options, options.tableNames);
}
