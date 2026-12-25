import { toolErrorText } from "./ToolErrorText.js";
import { windowToolResults } from "./ToolResultWindow.js";
import { applyRequestBudget, budgetLimits, ContextBudget, cutToolResult } from "./ContextBudget.js";
import { Message } from "./Message.js";
import { ContentPart, MessageContent } from "./Content.js";
import { ChatOptions } from "./ChatOptions.js";
import {
  Provider,
  Usage,
  ChatChunk,
  ResponseFormat,
  ThinkingConfig,
  ThinkingEffort,
  ToolChoice
} from "../providers/Provider.js";
import { Executor } from "../executor/Executor.js";
import { executableTools, requestTools } from "./ToolSearch.js";
import {
  FallbackEvent,
  FallbackTarget,
  ResolvedFallback,
  resolveFallbackTarget
} from "../executor/Fallback.js";
import { ChatStream } from "./ChatStream.js";
import { requestTemperature } from "./Temperature.js";
import { requestPromptCache } from "./PromptCache.js";
import { Stream } from "../streaming/Stream.js";
import { ModelRegistry } from "../models/ModelRegistry.js";
import { ToolDefinition, ToolResolvable, ToolCall } from "./Tool.js";
import { Schema } from "../schema/Schema.js";
import { toJsonSchema } from "../schema/to-json-schema.js";
import { isZodSchema, Zod3Schema, Zod4Schema, ZodSchema } from "../schema/zod.js";
import { randomUUID } from "node:crypto";
import { config } from "../config.js";
import {
  ToolExecutionMode,
  ToolExecutionModeInput,
  DEFAULT_MAX_CORRECTIONS,
  DEFAULT_MAX_TOOL_CALLS
} from "../constants.js";
import {
  AgentDepthError,
  ConfigurationError,
  CostLimitError,
  EndToolNotCalledError,
  ToolCallLimitError,
  UnsupportedFeatureError
} from "../errors/index.js";
import { calledTool, EndWith, endWithTool } from "./EndWith.js";
import { stallWatch } from "./StallGuard.js";
import { uniqueSources, validateWebSearch, WebSearchOptions, WebSource } from "./WebSearch.js";
import { ChatValidator } from "./Validation.js";
import { ToolHandler } from "./ToolHandler.js";
import {
  shouldRunToolCallsConcurrently,
  toolWorkerLimit,
  executeToolCallOutcomes,
  runAroundToolCall,
  toolCallLimitResults,
  unrunToolCallResults,
  runToolCallEnd,
  runToolResult,
  type AroundToolCall
} from "./ToolCallOutcome.js";
import { logger } from "../utils/logger.js";
import {
  Middleware,
  MiddlewareContext,
  ToolErrorDirective,
  RequestDirective
} from "../types/Middleware.js";
import { runMiddleware } from "../utils/middleware-runner.js";
import {
  collectHandlers,
  runAllHandlers,
  runDirectiveHandlers,
  runConfirmHandlers,
  runChainHandlers
} from "../utils/handler-stacking.js";

export interface AskOptions {
  images?: string[];
  files?: string[];
  temperature?: number;
  maxTokens?: number;
  headers?: Record<string, string>;
  maxToolCalls?: number;
  maxCorrections?: number;
  /** Overrides the chat's `endWith` for this ask; `null` turns it off. */
  endWith?: EndWith | null;
  requestTimeout?: number;
  thinking?: ThinkingConfig;
  prediction?: string | ContentPart[];
  signal?: AbortSignal;
  inputs?: Record<string, any>;
  /** @internal The ask a subagent was started from; set by Agent.asTool(). */
  parentAsk?: AskFrame;
}

import {
  Compactor,
  type CompactionEvent,
  type CompactionOptions,
  type CompactionState
} from "./Compaction.js";
import {
  MessageQueue,
  messageContent as readContent,
  type QueuedMessage,
  type QueueOptions
} from "./MessageQueue.js";
import { ChatResponseString } from "./ChatResponse.js";
import { routedModel } from "./ModelRoute.js";
import { SideUsage, addUsage } from "./SideUsage.js";
import {
  AskFrame,
  askFrames,
  addToParents,
  parentOverLimit,
  MAX_AGENT_DEPTH,
  inheritedSignal,
  addToParentsByModel,
  beforeSubagentRequest,
  afterSubagentResponse,
  type SubagentResponse
} from "./AskFrame.js";

export class Chat<S = unknown> {
  private messages: Message[] = [];
  private readonly sideUsage = new SideUsage();
  private readonly compactor = new Compactor();
  private readonly messageQueue = new MessageQueue();
  /** What subagents started from this chat's asks used, at any depth */
  private readonly subagentUsage: Usage[] = [];
  private systemMessages: Message[] = [];
  private executor: Executor;
  private middlewares: Middleware[] = [];

  constructor(
    private readonly provider: Provider,
    private model: string,
    private readonly options: ChatOptions = {},
    retryConfig: { attempts: number; delayMs: number } = { attempts: 1, delayMs: 0 }
  ) {
    this.middlewares = options.middlewares || [];
    this.executor = new Executor(provider, retryConfig, {
      resolve: () =>
        (this.options.fallbacks ?? []).map((target) => () => this.resolveFallback(target)),
      onFallback: async (event) => {
        for (const handler of this.options.onFallbackHandlers ?? []) await handler(event);
      },
      dropUnsupported: () => this.options.dropUnsupported === true
    });

    // A Zod object or plain JSON Schema passed as the `schema` option was stored
    // as-is, and the request builders then read `.definition` off it and
    // crashed. Convert those the way withSchema() does. Anything already shaped
    // like a Schema - an instance, or an object carrying `definition` - is left
    // exactly as it was.
    const rawSchema = options.schema as unknown;
    if (
      isZodSchema(rawSchema) ||
      (rawSchema &&
        typeof rawSchema === "object" &&
        !(rawSchema instanceof Schema) &&
        !("definition" in rawSchema))
    ) {
      this.withSchema(rawSchema as Record<string, unknown>);
    }

    if (options.systemPrompt) {
      this.withInstructions(options.systemPrompt);
    }

    if (options.messages) {
      for (const msg of options.messages) {
        if (msg.role === "system" || msg.role === "developer") {
          this.systemMessages.push(msg);
        } else {
          this.messages.push(msg);
        }
      }
    }

    if (!this.options.toolExecution) {
      this.options.toolExecution = config.toolExecution || ToolExecutionMode.AUTO;
    }

    if (this.options.toolConcurrency === undefined) {
      this.options.toolConcurrency = config.toolConcurrency;
    }

    if (this.options.contextBudget === undefined) {
      this.options.contextBudget = config.contextBudget;
    }

    if (options.compaction?.resume) {
      this.compactor.resume(options.compaction.resume, this.messages);
    }

    if (options.tools) {
      const toolList = options.tools;
      this.options.tools = []; // Clear and re-add via normalized method
      this.withTools(toolList);
    }
  }

  /**
   * Read-only access to message history
   */
  get history(): readonly Message[] {
    return [...this.systemMessages, ...this.messages];
  }

  get modelId(): string {
    return this.model;
  }

  /**
   * Aggregate usage across the entire conversation
   */
  get totalUsage(): Usage {
    const total = this.messages.reduce<Usage>(
      (acc, msg) => {
        if (msg.usage) {
          acc.input_tokens += msg.usage.input_tokens;
          acc.output_tokens += msg.usage.output_tokens;
          acc.total_tokens += msg.usage.total_tokens;
          acc.cached_tokens = (acc.cached_tokens ?? 0) + (msg.usage.cached_tokens ?? 0);
          acc.cache_creation_tokens =
            (acc.cache_creation_tokens ?? 0) + (msg.usage.cache_creation_tokens ?? 0);
          acc.cost = (acc.cost ?? 0) + (msg.usage.cost ?? 0);
          if (msg.usage.web_search_requests) {
            acc.web_search_requests =
              (acc.web_search_requests ?? 0) + msg.usage.web_search_requests;
          }
        }
        return acc;
      },
      {
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0,
        cached_tokens: 0,
        cache_creation_tokens: 0,
        cost: 0
      }
    );
    for (const usage of this.sideUsage.counted) addUsage(total, usage);
    for (const usage of this.subagentUsage) addUsage(total, usage);
    return total;
  }

  /**
   * Counts a call made outside this chat's own requests, such as a tool asking another model
   * about an image: in `totalUsage`, and in the ask running now, so `maxCost` includes it. Pass the
   * other call's `usage`, with its `cost`.
   */
  countUsage(usage: Usage): this {
    this.sideUsage.count(usage);
    return this;
  }

  /**
   * Add a tool to the chat session (fluent API)
   * Supports passing a tool instance or a tool class (which will be instantiated).
   */
  withTool(tool: ToolResolvable): this {
    return this.withTools([tool]);
  }

  /**
   * Add multiple tools to the chat session.
   * Supports passing Tool classes (which will be instantiated) or instances.
   * Can replace existing tools if options.replace is true.
   *
   * @example
   * chat.withTools([WeatherTool, new CalculatorTool()], { replace: true, choice: 'required' });
   */
  withTools(
    tools: ToolResolvable[],
    options?: {
      replace?: boolean;
      choice?: ToolChoice;
      calls?: "one" | "many" | number;
    }
  ): this {
    if (options?.replace) {
      this.options.tools = [];
    }

    if (!this.options.tools) {
      this.options.tools = [];
    }

    if (options?.choice) {
      this.options.toolChoice = options.choice;
    }

    if (options?.calls) {
      this.options.toolCalls = options.calls;
    }

    for (const tool of tools) {
      const normalized = this.normalizeTool(tool);
      if (normalized) {
        this.options.tools.push(normalized);
      }
    }
    return this;
  }

  /**
   * Control whether/how tools are called.
   * - 'auto': (Default) Model decides.
   * - 'none': Model cannot call tools.
   * - 'required': Model must call at least one tool.
   * - string: Force a specific tool by name.
   */
  withToolChoice(choice: ToolChoice): this {
    this.options.toolChoice = choice;
    return this;
  }

  /**
   * Control whether the model may return one or multiple tool calls.
   * - 'many': (Default) Parallel tool calling allowed.
   * - 'one' or 1: Only one tool call allowed in a single response.
   */
  withToolCalls(calls: "one" | "many" | number): this {
    this.options.toolCalls = calls;
    return this;
  }

  /**
   * Add instructions (system prompt) to the chat.
   * By default, it appends a new system message.
   * If { replace: true } is passed, it removes all previous system messages first.
   */
  withInstructions(instruction: string, options?: { replace?: boolean }): this {
    if (options?.replace) {
      this.systemMessages = [];
    }

    // Always push to isolated storage
    this.systemMessages.push({ role: "system", content: instruction });

    return this;
  }

  /**
   * Alias for withInstructions
   */
  withSystemPrompt(instruction: string, options?: { replace?: boolean }): this {
    return this.withInstructions(instruction, options);
  }

  /**
   * Alias for withInstructions
   */
  system(instruction: string, options?: { replace?: boolean }): this {
    return this.withInstructions(instruction, options);
  }

  /**
   * Add a message manually to the chat history.
   * Useful for rehydrating sessions from a database.
   */
  add(
    role: "user" | "assistant" | "system" | "developer" | "tool",
    content: string | MessageContent
  ): this {
    // Ensure content matches MessageContent type
    const safeContent = content as MessageContent;

    if (role === "system" || role === "developer") {
      this.systemMessages.push({ role, content: safeContent });
    } else {
      this.messages.push({ role, content: safeContent });
    }
    return this;
  }

  /**
   * Add a raw Message object to the chat history.
   */
  addMessage(message: Message): this {
    if (message.role === "system" || message.role === "developer") {
      this.systemMessages.push(message);
    } else {
      this.messages.push(message);
    }
    return this;
  }

  /**
   * Add multiple messages to the chat history.
   */
  addMessages(messages: Message[]): this {
    for (const msg of messages) {
      this.addMessage(msg);
    }
    return this;
  }

  /**
   * Set the temperature for the chat session.
   * Controls randomness: 0.0 (deterministic) to 1.0 (creative).
   */
  withTemperature(temp: number): this {
    this.options.temperature = temp;
    return this;
  }

  /**
   * Switch the model used for this chat session.
   */
  withModel(model: string): this {
    this.model = model;
    return this;
  }

  /**
   * Set custom headers for the chat session.
   * Merges with existing headers.
   */
  withRequestOptions(options: {
    headers?: Record<string, string>;
    responseFormat?: unknown;
  }): this {
    if (options.headers) {
      this.options.headers = { ...this.options.headers, ...options.headers };
    }
    if (options.responseFormat) {
      this.options.responseFormat = options.responseFormat as { type: "json_object" | "text" };
    }
    return this;
  }

  /**
   * Set provider-specific parameters.
   * These will be merged into the final request payload.
   */
  withParams(params: Record<string, unknown>): this {
    this.options.params = { ...this.options.params, ...params };
    return this;
  }

  /**
   * Enforce a specific schema for the output.
   * Can accept a Schema object or a Zod schema/JSON Schema directly.
   */
  // Zod 4 and Zod 3 schemas get their own overloads so the response type is
  // inferred from them; in the single union signature, a Zod object also
  // matched the Record<string, unknown> branch and T fell back to unknown. The
  // last overload is the original signature, so every call that compiled
  // before still does - including one passing a value typed as the whole union.
  withSchema<T>(schema: Zod4Schema<T>): Chat<T>;
  withSchema<T>(schema: Zod3Schema<T>): Chat<T>;
  withSchema<T = unknown>(schema: Schema | ZodSchema<T> | Record<string, unknown> | null): Chat<T>;
  withSchema<T>(schema: Schema | ZodSchema<T> | Record<string, unknown> | null): Chat<T> {
    if (schema === null) {
      this.options.schema = undefined;
      return this as unknown as Chat<T>;
    }

    if (schema instanceof Schema) {
      this.options.schema = schema;
    } else if (isZodSchema(schema)) {
      this.options.schema = Schema.fromZod("output", schema);
    } else {
      this.options.schema = Schema.fromJson("output", schema as Record<string, unknown>);
    }
    return this as unknown as Chat<T>;
  }

  /**
   * Provide a prediction of the expected output to reduce latency.
   * Particularly useful for code-editing agents modifying existing text.
   */
  withPrediction(prediction: string | ContentPart[] | null): this {
    if (prediction === null) {
      delete this.options.prediction;
    } else {
      this.options.prediction = prediction;
    }
    return this;
  }

  /**
   * Enable and configure extended thinking for reasoning models.
   */
  withThinking(config: ThinkingConfig): this {
    this.options.thinking = { ...this.options.thinking, ...config };
    return this;
  }

  /**
   * Shortcut to set thinking effort.
   */
  withEffort(effort: ThinkingEffort): this {
    return this.withThinking({ effort });
  }

  // --- Event Handlers ---

  onNewMessage(handler: () => void): this {
    this.options.onNewMessageHandlers = [...(this.options.onNewMessageHandlers ?? []), handler];
    return this;
  }

  onEndMessage(handler: (message: ChatResponseString) => void): this {
    this.options.onEndMessageHandlers = [...(this.options.onEndMessageHandlers ?? []), handler];
    return this;
  }

  onToolCall(handler: (toolCall: ToolCall) => void): this {
    return this.onToolCallStart(handler);
  }

  onToolResult(handler: (result: unknown) => void): this {
    return this.onToolCallEnd((_call, result) => handler(result));
  }

  /**
   * Called when a tool call starts. Calling this more than once registers
   * additional handlers rather than replacing the previous one.
   */
  onToolCallStart(handler: (toolCall: ToolCall) => void): this {
    this.options.onToolCallStartHandlers = [
      ...(this.options.onToolCallStartHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Called when a tool call ends successfully. Calling this more than once
   * registers additional handlers rather than replacing the previous one.
   */
  onToolCallEnd(handler: (toolCall: ToolCall, result: unknown) => void): this {
    this.options.onToolCallEndHandlers = [...(this.options.onToolCallEndHandlers ?? []), handler];
    return this;
  }

  /**
   * Models to try, in order, when the chat's model still fails after retries
   * with a rate limit, server or network error. A string is a model id on the
   * same provider; `{ model, provider }` switches provider. Each request starts
   * on the chat's own model again.
   *
   * @example
   * ```typescript
   * chat.withFallbacks("gpt-4.1-mini", { model: "claude-haiku-4-5", provider: "anthropic" });
   * ```
   */
  withFallbacks(...targets: FallbackTarget[]): this {
    this.options.fallbacks = [...(this.options.fallbacks ?? []), ...targets];
    return this;
  }

  /**
   * Counts the input tokens the chat's next request would use, without generating a reply: the
   * instructions, history, tools and, when given, a new message. Nothing is added to the history.
   * Supported on Anthropic and Gemini; other providers throw `UnsupportedFeatureError`.
   *
   * @example
   * ```typescript
   * const { input_tokens } = await chat.countTokens("Summarize the contract");
   * ```
   */
  async countTokens(
    content?: string | ContentPart[],
    options: { signal?: AbortSignal } = {}
  ): Promise<{ input_tokens: number; model: string; provider: string }> {
    if (!this.provider.countTokens) {
      throw new UnsupportedFeatureError(this.provider.id, "countTokens");
    }
    const messages: Message[] = [
      ...this.systemMessages,
      ...this.messages,
      ...(content !== undefined ? [{ role: "user" as const, content }] : [])
    ];
    const { input_tokens } = await this.provider.countTokens({
      model: this.model,
      messages,
      tools: requestTools(this.options.tools as ToolDefinition[], messages),
      tool_choice: this.options.toolChoice,
      thinking: this.options.thinking,
      headers: { ...this.options.headers },
      requestTimeout: this.options.requestTimeout ?? config.requestTimeout,
      signal: options.signal
    });
    return { input_tokens, model: this.model, provider: this.provider.id };
  }

  /**
   * When a model rejects a parameter it does not take, such as `temperature` on a reasoning
   * model, send the request again without it instead of failing. Each model, fallbacks included,
   * retries on its own, so a parameter one model rejects still reaches the next. Today OpenAI
   * names the parameter (`UnsupportedParameterError`); other providers' rejections fail as before.
   *
   * @example
   * ```typescript
   * chat.withTemperature(0.2).withDropUnsupported().withFallbacks("gpt-4.1-mini");
   * ```
   */
  withDropUnsupported(enabled = true): this {
    this.options.dropUnsupported = enabled;
    return this;
  }

  /** Called before each fallback attempt with the error and the models involved. */
  onFallback(handler: (event: FallbackEvent) => void | Promise<void>): this {
    this.options.onFallbackHandlers = [...(this.options.onFallbackHandlers ?? []), handler];
    return this;
  }

  private resolveFallback(target: FallbackTarget): ResolvedFallback {
    return resolveFallbackTarget(target, this.provider, this.options.resolveProvider);
  }

  onToolCallError(
    handler: (
      toolCall: ToolCall,
      error: Error
    ) => "STOP" | "CONTINUE" | "RETRY" | void | Promise<"STOP" | "CONTINUE" | "RETRY" | void>
  ): this {
    this.options.onToolCallErrorHandlers = [
      ...(this.options.onToolCallErrorHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Set the tool execution mode.
   * - "auto": (Default) Automatically execute all tool calls.
   * - "confirm": Call onConfirmToolCall before executing each tool.
   * - "dry-run": Propose tool calls but do not execute them.
   */
  withToolExecution(mode: ToolExecutionModeInput): this {
    this.options.toolExecution = mode;
    return this;
  }

  /**
   * Keeps tool results within shares of the model's context window: a result
   * longer than `perResult` is cut when it is added, and a request larger
   * than `perRequest` leaves out its oldest tool results. `null` turns off a
   * budget set in `config`.
   */
  withContextBudget(budget: ContextBudget | null): this {
    this.options.contextBudget = budget;
    return this;
  }

  /**
   * Keeps a long chat within its model's window: before a request would reach the threshold, the
   * older messages are summarized, and requests send the summary in their place. `history` keeps
   * every message. `false` turns it off.
   *
   * @example
   * chat.withCompaction({ atTokens: 100_000, model: "claude-haiku-4-5" });
   */
  withCompaction(options: CompactionOptions | boolean = true): this {
    this.options.compaction = options === true ? {} : options || undefined;
    if (this.options.compaction?.resume) {
      this.compactor.resume(this.options.compaction.resume, this.messages);
    }
    return this;
  }

  /** Called after each summary, with its text, what it covers and what it used. */
  onCompaction(handler: (event: CompactionEvent) => void | Promise<void>): this {
    this.options.onCompactionHandlers = [...(this.options.onCompactionHandlers ?? []), handler];
    return this;
  }

  /** The summary in use, to save beside the messages and pass back as `resume`. */
  get compaction(): CompactionState | undefined {
    return this.compactor.state;
  }

  /**
   * Summarizes everything before the latest turn now, such as when a user asks for it. Returns
   * false when nothing is older. Call it between asks.
   */
  async compact(options: { signal?: AbortSignal } = {}): Promise<boolean> {
    return this.compactor.compact(this.compactionContext(options.signal));
  }

  private compactionContext(signal?: AbortSignal, frame?: AskFrame) {
    return {
      provider: this.provider,
      model: this.model,
      options: this.options,
      systemMessages: this.systemMessages,
      messages: this.messages,
      signal,
      beforeRequest: (messages: Message[]) =>
        runChainHandlers(
          collectHandlers(this.options.onBeforeRequest, this.options.onBeforeRequestHandlers),
          messages
        ),
      onUsage: async (usage: Usage, model: string, latency: number) => {
        this.sideUsage.count(usage);
        if (!frame?.parent) return;
        addToParents(frame, usage);
        addToParentsByModel(frame, model, usage);
        await afterSubagentResponse(frame, { usage, model, provider: this.provider.id, latency });
      }
    };
  }

  /**
   * Adds a user message while an ask is running, from anywhere in the app. By default it steers
   * that ask: it joins after the next round of tool results, or after the answer, which then goes
   * on to answer it too. With `steer: false` it waits for the next ask.
   *
   * @example
   * const queued = chat.queue("Use the EU file instead");
   * queued.withdraw(); // true if it had not joined yet
   */
  queue(content: string | ContentPart[], options?: QueueOptions): QueuedMessage {
    return this.messageQueue.add(content, options);
  }

  /** The messages still waiting, oldest first. The next ask sends them before its own. */
  get queuedMessages(): readonly QueuedMessage[] {
    return this.messageQueue.waiting;
  }

  /** Takes the oldest waiting message out of the queue, to ask it on its own. */
  takeQueued(): QueuedMessage | undefined {
    return this.messageQueue.take();
  }

  /**
   * Enable or disable concurrent execution of independent tool calls
   * returned in the same turn. Disabled ("confirm" mode always runs
   * sequentially since approval is interactive). A number caps how many
   * run at once, such as 4 for tools that reach a rate-limited API: every
   * call still runs, that many at a time.
   */
  withToolConcurrency(enabled: boolean | number): this {
    this.options.toolConcurrency = enabled;
    return this;
  }

  /**
   * Cache the repeated start of each request (instructions, tools and earlier turns), so a
   * long conversation or agent loop pays the full input price only once. Providers that cache
   * automatically, such as OpenAI and Gemini, need no change and ignore this.
   */
  withPromptCache(enabled = true): this {
    this.options.promptCache = enabled;
    return this;
  }

  /**
   * Let the model search the web with the provider's own search, and cite what it finds. The
   * answer's `citations` link its parts to their sources, and `webSources` lists every page found.
   * `false` turns it off. Providers and models without a search of their own throw
   * `UnsupportedFeatureError`. Providers charge for each search on top of tokens.
   *
   * @example
   * ```typescript
   * const answer = await chat.withWebSearch({ allowedDomains: ["nodejs.org"] }).ask("What is new?");
   * for (const { title, url } of answer.citations ?? []) console.log(title, url);
   * ```
   */
  withWebSearch(options: WebSearchOptions | boolean = true): this {
    this.options.webSearch = options === true ? {} : options || undefined;
    return this;
  }

  /**
   * Hook for confirming tool execution in "confirm" mode.
   * Return true to proceed, false to cancel the specific call. When multiple
   * handlers are registered, every one of them must approve.
   */
  onConfirmToolCall(handler: (toolCall: ToolCall) => Promise<boolean> | boolean): this {
    this.options.onConfirmToolCallHandlers = [
      ...(this.options.onConfirmToolCallHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Wraps every tool run in your code. Call `run` to run the tool; its context (an
   * `AsyncLocalStorage` store, a tenant, a timer) reaches the tool even when tool calls run
   * concurrently. A handler that never calls `run` skips the call, and the model is told it was
   * cancelled. Several handlers nest, the first registered outermost.
   *
   * @example
   * ```typescript
   * chat.aroundToolCall((call, run) => tenantStore.run(account, run));
   * ```
   */
  aroundToolCall(handler: AroundToolCall): this {
    this.options.aroundToolCallHandlers = [...(this.options.aroundToolCallHandlers ?? []), handler];
    return this;
  }

  /**
   * Add a hook to process messages before sending to the LLM.
   * Useful for PII detection, redaction, and input moderation. Multiple
   * hooks chain: each one's output feeds the next.
   */
  beforeRequest(handler: (messages: Message[]) => Promise<Message[] | void>): this {
    this.options.onBeforeRequestHandlers = [
      ...(this.options.onBeforeRequestHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Add a hook to process the response before returning it.
   * Useful for output redaction, compliance, and post-moderation. Multiple
   * hooks chain: each one's output feeds the next.
   */
  afterResponse(
    handler: (response: ChatResponseString) => Promise<ChatResponseString | void>
  ): this {
    this.options.onAfterResponseHandlers = [
      ...(this.options.onAfterResponseHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Called before each request of any subagent started below this chat's asks, at any depth,
   * such as a worker of runAgents(). A hook that throws stops that subagent with its error.
   */
  beforeSubagentRequest(handler: () => void | Promise<void>): this {
    this.options.onBeforeSubagentRequestHandlers = [
      ...(this.options.onBeforeSubagentRequestHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Called after each response of any subagent started below this chat's asks, at any depth,
   * with its usage and model, for example to record what each worker spent.
   */
  afterSubagentResponse(handler: (response: SubagentResponse) => void | Promise<void>): this {
    this.options.onAfterSubagentResponseHandlers = [
      ...(this.options.onAfterSubagentResponseHandlers ?? []),
      handler
    ];
    return this;
  }

  /**
   * Ask the model a question
   */
  // Typed by the chat's schema: response.data is the schema's type after
  // withSchema(), and unknown (as before) when no schema is set.
  async ask(
    content: string | ContentPart[],
    options?: AskOptions
  ): Promise<ChatResponseString & { data: S }> {
    const parent = options?.parentAsk;
    const depth = (parent?.depth ?? 0) + 1;
    if (depth > MAX_AGENT_DEPTH) throw new AgentDepthError(MAX_AGENT_DEPTH);
    const signal = inheritedSignal(options?.signal, parent);
    const frame: AskFrame = {
      depth,
      parent,
      maxCost: this.options.maxCost,
      signal,
      subagentUsage: this.subagentUsage,
      beforeSubagentRequest: this.options.onBeforeSubagentRequestHandlers,
      afterSubagentResponse: this.options.onAfterSubagentResponseHandlers
    };
    const askOptions = signal === options?.signal ? options : { ...options, signal };
    return askFrames.run(frame, () => this.runAsk(content, askOptions, frame));
  }

  /**
   * Before a subagent's request: stops it when an ask above it has reached its cost limit or
   * been cancelled, and runs the hooks of the asks above it.
   */
  private async beforeTreeRequest(frame: AskFrame): Promise<void> {
    if (!frame.parent) return;
    frame.signal?.throwIfAborted();
    const overParent = parentOverLimit(frame);
    if (overParent) throw new CostLimitError(overParent.maxCost!, overParent.usage!);
    await beforeSubagentRequest(frame);
  }

  /** After a subagent's response: tells the asks above it what it used. */
  private async afterTreeResponse(
    frame: AskFrame,
    usage: Usage | undefined,
    latency: number
  ): Promise<void> {
    if (!frame.parent || !usage) return;
    addToParentsByModel(frame, this.executor.servedBy?.model ?? this.model, usage);
    await afterSubagentResponse(frame, {
      usage,
      model: this.executor.servedBy?.model ?? this.model,
      provider: (this.executor.servedBy?.provider ?? this.provider).id,
      latency
    });
  }

  private queueTarget() {
    return { provider: this.provider, model: this.model, options: this.options };
  }

  /** Adds the messages that steer to a running ask, once middleware has seen each one. */
  private joinSteering(context: MiddlewareContext): Promise<boolean> {
    return this.messageQueue.joinTo(
      this.messages,
      this.queueTarget(),
      this.messageQueue.steering,
      (message) => runMiddleware(this.middlewares, "onQueuedMessage", context, message)
    );
  }

  private async runAsk(
    content: string | ContentPart[],
    options: AskOptions | undefined,
    frame: AskFrame
  ): Promise<ChatResponseString & { data: S }> {
    // Taken before anything is awaited: what is queued from here on follows this question.
    const waiting = this.messageQueue.waiting;
    const requestId = randomUUID();
    const state: Record<string, unknown> = {};

    const files = [...(options?.images ?? []), ...(options?.files ?? [])];
    const messageContent = await readContent(content, files, this.queueTarget());

    if (this.options.tools && this.options.tools.length > 0) {
      ChatValidator.validateTools(this.provider, this.model, true, this.options);
    }

    validateWebSearch(this.provider, this.model, this.options);

    if (this.options.toolChoice || this.options.params?.tool_choice) {
      ChatValidator.validateToolChoice(
        this.provider,
        this.model,
        this.options.toolChoice || this.options.params?.tool_choice,
        this.options
      );
    }

    await this.messageQueue.joinTo(this.messages, this.queueTarget(), waiting);
    this.messages.push({ role: "user", content: messageContent });
    const askStart = this.messages.length;
    const endWith = endWithTool(
      options?.endWith !== undefined ? options.endWith : this.options.endWith
    );
    let endWithReminded = false;

    // Process Schema/Structured Output
    let responseFormat: ResponseFormat | undefined = this.options.responseFormat;

    if (this.options.schema) {
      ChatValidator.validateStructuredOutput(this.provider, this.model, true, this.options);

      const jsonSchema = toJsonSchema(this.options.schema.definition.schema);

      responseFormat = {
        type: "json_schema",
        json_schema: {
          name: this.options.schema.definition.name,
          description: this.options.schema.definition.description,
          strict: this.options.schema.definition.strict ?? true,
          schema: jsonSchema
        }
      };
    }

    // Prepare Middleware Context
    const budget = budgetLimits(this.options.contextBudget, this.provider, this.model);
    const context: MiddlewareContext = {
      requestId,
      provider: this.provider.id,
      model: this.model,
      messages: [...this.systemMessages, ...this.messages],
      options: this.options,
      state
    };

    const newMessageHandlers = collectHandlers(
      this.options.onNewMessage,
      this.options.onNewMessageHandlers
    );
    const endMessageHandlers = collectHandlers(
      this.options.onEndMessage,
      this.options.onEndMessageHandlers
    );
    const beforeRequestHandlers = collectHandlers(
      this.options.onBeforeRequest,
      this.options.onBeforeRequestHandlers
    );
    const afterResponseHandlers = collectHandlers(
      this.options.onAfterResponse,
      this.options.onAfterResponseHandlers
    );
    const toolCallStartHandlers = collectHandlers(
      this.options.onToolCallStart,
      this.options.onToolCallStartHandlers
    );
    const toolCallEndHandlers = collectHandlers(
      this.options.onToolCallEnd,
      this.options.onToolCallEndHandlers
    );
    const toolCallErrorHandlers = collectHandlers(
      this.options.onToolCallError,
      this.options.onToolCallErrorHandlers
    );
    const confirmToolCallHandlers = collectHandlers(
      this.options.onConfirmToolCall,
      this.options.onConfirmToolCallHandlers
    );
    const combinedToolCallStart = toolCallStartHandlers.length
      ? (call: ToolCall) => toolCallStartHandlers.forEach((handler) => handler(call))
      : undefined;
    const combinedToolCallEnd = toolCallEndHandlers.length
      ? (call: ToolCall, result: unknown) =>
          toolCallEndHandlers.forEach((handler) => handler(call, result))
      : undefined;
    const combinedConfirmToolCall = confirmToolCallHandlers.length
      ? (call: ToolCall) => runConfirmHandlers(confirmToolCallHandlers, call)
      : undefined;
    const aroundToolCallHandlers = collectHandlers(
      this.options.aroundToolCall,
      this.options.aroundToolCallHandlers
    );

    try {
      // 1. onRequest Hook
      await runMiddleware(this.middlewares, "onRequest", context);
      const middlewareFallback = (event: FallbackEvent) =>
        runMiddleware(this.middlewares, "onFallback", context, event);

      let assistantMessage: ChatResponseString;
      let finalResponse: ChatResponseString & { data: S };
      let correctionAttempt = 0;
      const totalUsage: Usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
      const usageByModel: Record<string, Usage> = {};
      frame.usageByModel = usageByModel;
      this.sideUsage.current = totalUsage;
      frame.usage = totalUsage;

      // Self-Correction Loop
      while (true) {
        // A correction re-asks with the answer and the feedback, which are only in this.messages.
        if (correctionAttempt > 0) context.messages = [...this.systemMessages, ...this.messages];
        // Prepare execution options
        const messagesToUse = context.messages || [];
        await this.compactor.compactWhenDue(this.compactionContext(options?.signal, frame));
        let turnModel = routedModel(this.options.routeModel, {
          turn: 0,
          toolCalls: [],
          messages: messagesToUse,
          model: this.model
        });
        const executeOptions = {
          model: turnModel,
          messages: applyRequestBudget(
            windowToolResults(
              this.compactor.view(messagesToUse, this.messages),
              this.options.keepToolResults
            ),
            budget
          ),
          tools: requestTools(this.options.tools as ToolDefinition[], messagesToUse),
          temperature: requestTemperature(
            this.provider,
            turnModel,
            options?.temperature ?? this.options.temperature
          ),
          max_tokens: options?.maxTokens ?? this.options.maxTokens ?? config.maxTokens,
          headers: { ...this.options.headers, ...options?.headers },
          response_format: responseFormat, // Pass to provider
          tool_choice: this.options.toolChoice,
          parallel_tool_calls:
            this.options.toolCalls === "one" || this.options.toolCalls === 1 ? false : undefined,
          requestTimeout:
            options?.requestTimeout ?? this.options.requestTimeout ?? config.requestTimeout,
          thinking: options?.thinking ?? this.options.thinking,
          prediction: options?.prediction ?? this.options.prediction,
          promptCache: requestPromptCache(this.provider, turnModel, this.options.promptCache),
          ...(this.options.webSearch && { webSearch: this.options.webSearch }),
          signal: options?.signal,
          ...this.options.params
        };

        // --- Content Policy Hooks (Input) ---
        executeOptions.messages = await runChainHandlers(
          beforeRequestHandlers,
          executeOptions.messages
        );

        const servedProvider = () => this.executor.servedBy?.provider ?? this.provider;
        const servedModel = () => this.executor.servedBy?.model ?? turnModel;
        const trackUsage = (u?: Usage) => {
          if (u) {
            if (u.cost === undefined) {
              const withCost = ModelRegistry.calculateCost(
                u,
                servedProvider().registryModel?.(servedModel()) ?? servedModel(),
                servedProvider().id
              );
              u.cost = (withCost as Usage).cost;
              u.input_cost = (withCost as Usage).input_cost;
              u.output_cost = (withCost as Usage).output_cost;
            }

            totalUsage.input_tokens += u.input_tokens;
            totalUsage.output_tokens += u.output_tokens;
            totalUsage.total_tokens += u.total_tokens;
            if (u.cached_tokens) {
              totalUsage.cached_tokens = (totalUsage.cached_tokens ?? 0) + u.cached_tokens;
            }
            if (u.web_search_requests) {
              totalUsage.web_search_requests =
                (totalUsage.web_search_requests ?? 0) + u.web_search_requests;
            }
            if (u.cost !== undefined) {
              totalUsage.cost = (totalUsage.cost ?? 0) + u.cost;
            }
            if (u.input_cost !== undefined) {
              totalUsage.input_cost = (totalUsage.input_cost ?? 0) + u.input_cost;
            }
            if (u.output_cost !== undefined) {
              totalUsage.output_cost = (totalUsage.output_cost ?? 0) + u.output_cost;
            }
            const byModel = (usageByModel[servedModel()] ??= {
              input_tokens: 0,
              output_tokens: 0,
              total_tokens: 0
            });
            byModel.input_tokens += u.input_tokens;
            byModel.output_tokens += u.output_tokens;
            byModel.total_tokens += u.total_tokens;
            if (u.cached_tokens)
              byModel.cached_tokens = (byModel.cached_tokens ?? 0) + u.cached_tokens;
            if (u.cost !== undefined) byModel.cost = (byModel.cost ?? 0) + u.cost;
            // A subagent's spending is its parents' too.
            addToParents(frame, u);
          }
        };

        // Start generation
        await runAllHandlers(newMessageHandlers);
        await this.beforeTreeRequest(frame);
        let requestStarted = Date.now();
        let response = await this.executor.executeChat(executeOptions, middlewareFallback);
        const firstLatency = Date.now() - requestStarted;
        let totalLatency = firstLatency;
        trackUsage(response.usage);
        await this.afterTreeResponse(frame, response.usage, firstLatency);

        assistantMessage = new ChatResponseString(
          response.content ?? "",
          response.usage ?? { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
          this.executor.servedBy?.model ?? this.model,
          (this.executor.servedBy?.provider ?? this.provider).id,
          response.thinking,
          response.reasoning,
          response.tool_calls,
          response.finish_reason,
          this.options.schema,
          response.metadata,
          response.attachments
        );
        assistantMessage.latency = firstLatency;
        assistantMessage.citations = response.citations;
        assistantMessage.webSources = response.webSources;
        const sources: WebSource[] = [...(response.webSources ?? [])];

        // --- Content Policy Hooks (Output - Turn 1) ---
        assistantMessage = await runChainHandlers(afterResponseHandlers, assistantMessage);

        // Add to history (temporary, might be rolled back on retry)
        this.messages.push({
          role: "assistant",
          content: assistantMessage?.toString() || null,
          tool_calls: response.tool_calls,
          usage: response.usage
        });

        if (!response.tool_calls || response.tool_calls.length === 0) {
          await runAllHandlers(endMessageHandlers, assistantMessage);
        }

        const maxToolCalls =
          options?.maxToolCalls ?? this.options.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
        let stepCount = 0;
        let haltTriggered = false;
        const stalls = stallWatch(this.options.stallGuard);

        // Tool Calling Loop
        while (response.tool_calls && response.tool_calls.length > 0 && !haltTriggered) {
          if (!ToolHandler.shouldExecuteTools(response.tool_calls, this.options.toolExecution)) {
            break;
          }

          stepCount++;
          if (stepCount > maxToolCalls) {
            this.messages.push(
              ...toolCallLimitResults(this.provider, response.tool_calls, maxToolCalls)
            );
            throw new ToolCallLimitError(maxToolCalls, totalUsage);
          }

          const maxCost = this.options.maxCost;
          if (maxCost !== undefined && (totalUsage.cost ?? 0) >= maxCost) {
            this.messages.push(
              ...unrunToolCallResults(
                this.provider,
                response.tool_calls,
                `the cost limit ($${maxCost}) was reached`
              )
            );
            throw new CostLimitError(maxCost, totalUsage);
          }
          // A subagent stops when an ask above it has reached its own limit.
          const overParent = parentOverLimit(frame);
          if (overParent) {
            this.messages.push(
              ...unrunToolCallResults(
                this.provider,
                response.tool_calls,
                `the cost limit ($${overParent.maxCost}) was reached`
              )
            );
            throw new CostLimitError(overParent.maxCost!, overParent.usage!);
          }

          const runConcurrently = shouldRunToolCallsConcurrently(
            this.options.toolConcurrency,
            this.options.toolExecution,
            response.tool_calls.length
          );

          const outcomes = await executeToolCallOutcomes(
            response.tool_calls,
            {
              ...this.options,
              tools: executableTools(this.options.tools as unknown as ToolDefinition[]),
              onToolCallStart: combinedToolCallStart,
              onToolCallEnd: combinedToolCallEnd,
              onConfirmToolCall: combinedConfirmToolCall,
              aroundToolCallHandlers
            },
            this.middlewares,
            context,
            runConcurrently,
            toolWorkerLimit(this.options.toolConcurrency)
          );

          for (const outcome of outcomes) {
            const toolCall = outcome.toolCall;

            if (outcome.kind === "cancelled") {
              this.messages.push(
                this.provider.formatToolResultMessage(toolCall.id, "Action cancelled by user.")
              );
              continue;
            }

            if (outcome.kind === "success") {
              const { toolResult } = outcome;
              this.messages.push(
                this.provider.formatToolResultMessage(
                  toolResult.tool_call_id,
                  cutToolResult(toolResult.content, budget)
                )
              );
              stalls?.record(toolCall, toolResult.content, false);

              if (toolResult.halted) {
                haltTriggered = true;
                assistantMessage = new ChatResponseString(
                  toolResult.content,
                  totalUsage,
                  this.executor.servedBy?.model ?? this.model,
                  (this.executor.servedBy?.provider ?? this.provider).id,
                  undefined,
                  undefined,
                  undefined,
                  "tool_halt"
                );
                await runAllHandlers(endMessageHandlers, assistantMessage);
                break;
              }
              continue;
            }

            let currentError: unknown = outcome.error;
            const middlewareDirective = await runMiddleware<ToolErrorDirective>(
              this.middlewares,
              "onToolCallError",
              context,
              toolCall,
              currentError
            );

            const directive =
              middlewareDirective ||
              (await runDirectiveHandlers(toolCallErrorHandlers, toolCall, currentError as Error));

            if (directive === "STOP") throw currentError;
            if (directive === "RETRY") {
              try {
                const toolResult = await runAroundToolCall(aroundToolCallHandlers, toolCall, () =>
                  ToolHandler.execute(
                    toolCall,

                    executableTools(this.options.tools as unknown as ToolDefinition[]),

                    combinedToolCallStart,

                    combinedToolCallEnd
                  )
                );

                if (!toolResult) {
                  this.messages.push(
                    this.provider.formatToolResultMessage(toolCall.id, "Action cancelled by user.")
                  );

                  continue;
                }
                const changed = await runToolCallEnd(
                  this.middlewares,
                  context,
                  toolCall,
                  toolResult.content
                );
                if (changed !== undefined) toolResult.content = changed;
                this.messages.push(
                  this.provider.formatToolResultMessage(
                    toolResult.tool_call_id,
                    cutToolResult(toolResult.content, budget)
                  )
                );
                stalls?.record(toolCall, toolResult.content, false);
                continue;
              } catch (retryError) {
                currentError = retryError;
                await runMiddleware(
                  this.middlewares,
                  "onToolCallError",
                  context,
                  toolCall,
                  currentError
                );
              }
            }

            let errorResult = `Fatal error executing tool '${toolCall.function.name}': ${toolErrorText(currentError)}`;
            errorResult =
              (await runToolResult(this.middlewares, context, toolCall, errorResult, true)) ??
              errorResult;
            this.messages.push(
              this.provider.formatToolResultMessage(toolCall.id, errorResult, { isError: true })
            );
            stalls?.record(toolCall, errorResult, true);

            if (directive === "CONTINUE") continue;

            const errorObj = currentError as { fatal?: boolean; status?: number };
            if (errorObj.fatal || errorObj.status === 401 || errorObj.status === 403)
              throw currentError;
            logger.error(`Tool execution failed:`, currentError as Error);
          }

          if (haltTriggered) break;

          const stalled = stalls?.error(totalUsage);
          if (stalled) throw stalled;

          await this.joinSteering(context);
          await this.compactor.compactWhenDue(this.compactionContext(options?.signal, frame));

          // Content policy hooks see every request in the loop, as they do when streaming.
          const followUpMessages = await runChainHandlers(
            beforeRequestHandlers,
            applyRequestBudget(
              windowToolResults(
                this.compactor.view([...this.systemMessages, ...this.messages], this.messages),
                this.options.keepToolResults
              ),
              budget
            )
          );

          await this.beforeTreeRequest(frame);
          turnModel = routedModel(this.options.routeModel, {
            turn: stepCount,
            toolCalls: response.tool_calls ?? [],
            messages: [...this.systemMessages, ...this.messages],
            model: this.model
          });
          requestStarted = Date.now();
          response = await this.executor.executeChat(
            {
              model: turnModel,
              messages: followUpMessages,
              tools: requestTools(this.options.tools as ToolDefinition[], [
                ...this.systemMessages,
                ...this.messages
              ]),
              temperature: requestTemperature(
                this.provider,
                turnModel,
                options?.temperature ?? this.options.temperature
              ),
              max_tokens: options?.maxTokens ?? this.options.maxTokens ?? config.maxTokens,
              headers: this.options.headers,
              response_format: responseFormat,
              tool_choice: this.options.toolChoice,
              parallel_tool_calls:
                this.options.toolCalls === "one" || this.options.toolCalls === 1
                  ? false
                  : undefined,
              requestTimeout:
                options?.requestTimeout ?? this.options.requestTimeout ?? config.requestTimeout,
              prediction: options?.prediction ?? this.options.prediction,
              promptCache: requestPromptCache(this.provider, turnModel, this.options.promptCache),
              ...(this.options.webSearch && { webSearch: this.options.webSearch }),
              signal: options?.signal,
              ...this.options.params
            },
            middlewareFallback
          );
          const latency = Date.now() - requestStarted;
          totalLatency += latency;
          trackUsage(response.usage);
          await this.afterTreeResponse(frame, response.usage, latency);

          assistantMessage = new ChatResponseString(
            response.content ?? "",
            response.usage ?? { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
            this.executor.servedBy?.model ?? this.model,
            (this.executor.servedBy?.provider ?? this.provider).id,
            response.thinking,
            response.reasoning,
            response.tool_calls,
            response.finish_reason,
            this.options.schema,
            response.metadata,
            response.attachments
          );
          assistantMessage.latency = latency;
          assistantMessage.citations = response.citations;
          assistantMessage.webSources = response.webSources;
          sources.push(...(response.webSources ?? []));

          assistantMessage = await runChainHandlers(afterResponseHandlers, assistantMessage);

          this.messages.push({
            role: "assistant",
            content: assistantMessage?.toString() || null,
            tool_calls: response.tool_calls,
            usage: response.usage
          });

          if (!response.tool_calls || response.tool_calls.length === 0) {
            await runAllHandlers(endMessageHandlers, assistantMessage);
          }
        }

        // A message that came while the model was answering is answered in the same ask.
        if (!haltTriggered && !response.tool_calls?.length && (await this.joinSteering(context))) {
          context.messages = [...this.systemMessages, ...this.messages];
          continue;
        }

        // A turn that should have ended with a tool is reminded once, then fails.
        if (
          endWith &&
          !haltTriggered &&
          !response.tool_calls?.length &&
          !calledTool(this.messages, askStart, endWith.tool)
        ) {
          if (endWithReminded) throw new EndToolNotCalledError(endWith.tool, totalUsage);
          endWithReminded = true;
          this.messages.push({ role: "user", content: endWith.reminder });
          context.messages = [...this.systemMessages, ...this.messages];
          continue;
        }

        finalResponse = new ChatResponseString(
          assistantMessage.toString() || "",
          totalUsage,
          this.executor.servedBy?.model ?? this.model,
          (this.executor.servedBy?.provider ?? this.provider).id,
          assistantMessage.thinking,
          assistantMessage.reasoning,
          response.tool_calls,
          assistantMessage.finish_reason,
          this.options.schema,
          assistantMessage.metadata,
          assistantMessage.attachments
        ) as unknown as ChatResponseString & { data: S };
        // What ask() returns covers every request in it, so its latency is their total.
        finalResponse.latency = totalLatency;
        finalResponse.citations = assistantMessage.citations;
        finalResponse.webSources = uniqueSources(sources);
        finalResponse.usageByModel = usageByModel;

        // 5. onResponse Hook
        const requestDirective = await runMiddleware<RequestDirective>(
          this.middlewares,
          "onResponse",
          context,
          finalResponse
        );

        if (requestDirective && typeof requestDirective === "object") {
          if (requestDirective.action === "RETRY") {
            const maxCorrections =
              options?.maxCorrections ?? this.options.maxCorrections ?? DEFAULT_MAX_CORRECTIONS;
            if (correctionAttempt >= maxCorrections) {
              throw new Error(
                `[NodeLLM] Maximum self-correction retries (${maxCorrections}) exceeded.`
              );
            }
            // Push feedback to history and try again
            this.messages.push({
              role: "user",
              content: requestDirective.message
            });
            correctionAttempt++;
            continue;
          }
          if (requestDirective.action === "REPLACE") {
            // The history keeps the answer that was returned, so a later ask sends that one.
            const replaced = requestDirective.response;
            const last = this.messages[this.messages.length - 1];
            if (last?.role === "assistant" && replaced instanceof ChatResponseString) {
              last.content = replaced.toString();
            }
            return replaced as ChatResponseString & { data: S };
          }
        }

        if (requestDirective === "STOP") {
          throw new Error("[NodeLLM] Execution stopped by middleware.");
        }

        return finalResponse;
      }
    } catch (err) {
      // 6. onError Hook
      const errorDirective = await runMiddleware<RequestDirective>(
        this.middlewares,
        "onError",
        context,
        err
      );
      if (
        errorDirective &&
        typeof errorDirective === "object" &&
        errorDirective.action === "RETRY"
      ) {
        // ... handled by retry loop?
        // For now, only onResponse triggers self-correction for simplicity.
      }
      throw err;
    } finally {
      // Calls counted after the ask ends go to the chat's total only.
      this.sideUsage.current = undefined;
    }
  }

  /**
   * Streams the model's response to a user question.
   */
  stream(content: string | ContentPart[], options: AskOptions = {}): Stream<ChatChunk> {
    const streamer = new ChatStream(
      this.provider,
      this.model,
      this.options,
      this.messages,
      this.systemMessages,
      this.sideUsage,
      this.compactor,
      this.messageQueue
    );
    return streamer.create(content, options);
  }

  /**
   * Normalizes a ToolResolvable into a ToolDefinition.
   */
  private normalizeTool(tool: ToolResolvable): ToolDefinition | null {
    let toolInstance: unknown;

    // An agent class (anything with a static toTool) becomes a subagent tool.
    if (typeof tool === "function" && typeof (tool as { toTool?: unknown }).toTool === "function") {
      return (tool as unknown as { toTool: () => ToolDefinition }).toTool();
    }

    // Handle class constructor
    if (typeof tool === "function") {
      try {
        toolInstance = new (tool as new () => unknown)();
      } catch (e: unknown) {
        logger.error(
          `Failed to instantiate tool class: ${(tool as { name?: string }).name}`,
          e as Error
        );
        return null;
      }
    } else {
      toolInstance = tool;
    }

    if (!toolInstance) return null;

    // Normalized to standard ToolDefinition interface if it's a Tool class instance
    if (typeof (toolInstance as { toLLMTool?: unknown }).toLLMTool === "function") {
      return (toolInstance as { toLLMTool: () => ToolDefinition }).toLLMTool();
    }

    const toolObj = toolInstance as {
      function?: { name?: string };
      type?: string;
      handler?: unknown;
    };

    if (!toolObj.function || !toolObj.function.name) {
      // 1. Validate structure
      throw new ConfigurationError(
        `[NodeLLM] Tool validation failed: 'function.name' is required for raw tool objects.`
      );
    }

    if (toolObj.type !== "function") {
      // 2. Ensure 'type: function' exists (standardize for providers)
      (toolObj as { type: string }).type = "function";
    }

    if (typeof toolObj.handler !== "function") {
      // 3. Validate handler existence
      throw new ConfigurationError(
        `[NodeLLM] Tool validation failed: Tool '${toolObj.function.name}' must have a 'handler' function. (Note: Only Tool subclasses use 'execute()')`
      );
    }

    return toolInstance as ToolDefinition;
  }
}
