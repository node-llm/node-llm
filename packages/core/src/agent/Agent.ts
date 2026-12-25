import type { ContentPart } from "../chat/Content.js";
import type { CompactionEvent, CompactionOptions, CompactionState } from "../chat/Compaction.js";
import type { QueuedMessage, QueueOptions } from "../chat/MessageQueue.js";
import type { WebSearchOptions } from "../chat/WebSearch.js";
import type { AroundToolCall } from "../chat/ToolCallOutcome.js";
import type { RouteModel } from "../chat/ModelRoute.js";
import { Chat, AskOptions } from "../chat/Chat.js";
import { askFrames, type SubagentResponse } from "../chat/AskFrame.js";
import { ChatOptions } from "../chat/ChatOptions.js";
import type { ContextBudget } from "../chat/ContextBudget.js";
import type { EndWith } from "../chat/EndWith.js";
import type { StallGuard } from "../chat/StallGuard.js";
import { ChatResponseString } from "../chat/ChatResponse.js";
import { ToolResolvable, ToolCall, ToolDefinition } from "../chat/Tool.js";
import { ConfigurationError } from "../errors/index.js";
import { ThinkingConfig, ThinkingResult, Usage } from "../providers/Provider.js";
import { Schema } from "../schema/Schema.js";
import type { ZodSchema } from "../schema/zod.js";
import { NodeLLM, NodeLLMCore } from "../llm.js";
import { Middleware } from "../types/Middleware.js";

/**
 * A value that can be a static T or a function that returns T based on inputs.
 */
export type LazyValue<T, I = Record<string, any>> = T | ((inputs: I) => T);

/**
 * Configuration options for Agent.
 */
export interface AgentConfig<I = Record<string, any>> {
  /**
   * The tool name when this agent is used as a subagent. Defaults to the class
   * name in snake_case (`ResearchAgent` -> `research_agent`).
   */
  name?: string;

  /** What the agent does, for a model deciding whether to hand it a task. */
  description?: string;

  /** The model ID to use (e.g., "gpt-4o") */
  model?: string;

  /** The provider to use (e.g., "openai") */
  provider?: string;

  /** System instructions for the agent (can be lazy) */
  instructions?: LazyValue<string, I>;

  /** Tools available to the agent (can be lazy) */
  tools?: LazyValue<ToolResolvable[], I>;

  /** Temperature for response generation (0.0 - 1.0) */
  temperature?: number;

  /** Extended thinking configuration */
  thinking?: ThinkingConfig;

  /** Output schema for structured responses */
  schema?: ZodSchema | Schema | Record<string, unknown>;

  /** Provider-specific parameters */
  params?: Record<string, unknown>;

  /** Custom headers for requests */
  headers?: Record<string, string>;

  /** Maximum tokens in response */
  maxTokens?: number;

  /** Maximum tool call iterations */
  maxToolCalls?: number;

  /** A tool the model must call before its turn ends; see ChatOptions.endWith */
  endWith?: EndWith | null;

  /** Send only the most recent N tool results in full; see ChatOptions.keepToolResults */
  keepToolResults?: number;

  /** The most an ask may spend, in US dollars; see ChatOptions.maxCost */
  maxCost?: number;

  /** Stops a tool loop that is going nowhere; see ChatOptions.stallGuard */
  stallGuard?: StallGuard | null;

  /** Run independent tool calls within the same turn concurrently */
  toolConcurrency?: boolean | number;

  /** Wraps every tool run; see Chat.aroundToolCall */
  aroundToolCall?: AroundToolCall;

  /** Retry without a parameter the model rejects; see Chat.withDropUnsupported */
  dropUnsupported?: boolean;

  contextBudget?: ContextBudget | null;

  /** Cache the repeated start of each request on providers that need asking to */
  promptCache?: boolean;

  /** Let the model search the web; see Chat.withWebSearch */
  webSearch?: WebSearchOptions;

  /** Summarize older messages before they outgrow the model; see Chat.withCompaction */
  compaction?: CompactionOptions;

  /** Chooses the model for each request; see ChatOptions.routeModel */
  routeModel?: RouteModel;

  /** Assume model exists without validation */
  assumeModelExists?: boolean;

  /** Optional LLM instance to use instead of global NodeLLM */
  llm?: NodeLLMCore;

  /** Optional initial inputs to resolve lazy config immediately */
  inputs?: I;

  /** Middlewares for the agent's chat instance */
  middlewares?: Middleware[];
}

/**
 * Base class for creating reusable, class-configured agents.
 */
export abstract class Agent<
  I extends Record<string, any> = Record<string, any>,
  S extends Record<string, unknown> = Record<string, unknown>
> {
  // Static configuration properties - override these in subclasses
  static model?: string;
  static provider?: string;
  static instructions?: LazyValue<string, Record<string, any>>;
  static tools?: LazyValue<ToolResolvable[], Record<string, any>>;
  static temperature?: number;
  static thinking?: ThinkingConfig;
  static schema?: ZodSchema | Schema | Record<string, unknown>;
  static params?: Record<string, unknown>;
  static headers?: Record<string, string>;
  static maxTokens?: number;
  static maxToolCalls?: number;

  /** A tool the model must call before its turn ends; see ChatOptions.endWith */
  static endWith?: EndWith | null;

  /** Send only the most recent N tool results in full; see ChatOptions.keepToolResults */
  static keepToolResults?: number;

  /** The most an ask may spend, in US dollars; see ChatOptions.maxCost */
  static maxCost?: number;
  static toolConcurrency?: boolean | number;
  /** Wraps every tool run; see Chat.aroundToolCall */
  static aroundToolCall?: AroundToolCall;
  /** Retry without a parameter the model rejects; see Chat.withDropUnsupported */
  static dropUnsupported?: boolean;
  static contextBudget?: ContextBudget | null;

  /** Stops a tool loop that is going nowhere; see ChatOptions.stallGuard */
  static stallGuard?: StallGuard | null;
  static promptCache?: boolean;
  static webSearch?: WebSearchOptions;
  static compaction?: CompactionOptions;
  /** Chooses the model for each request; see ChatOptions.routeModel */
  static routeModel?: RouteModel;
  static assumeModelExists?: boolean;
  static middlewares?: Middleware[];

  /**
   * Explicitly declare which inputs this agent expects.
   * Useful for introspection and validation.
   */
  static inputs?: string[];

  /** Tool name when used as a subagent. Defaults to the class name in snake_case. */
  static agentName?: string;

  /** What the agent does: the tool description when used as a subagent. */
  static description?: string;

  /**
   * This agent as a tool, so another chat or agent can hand it a task. Each
   * call runs a fresh instance of the agent in its own conversation and
   * returns the content of its final answer, so the work it does (searches,
   * pages read) never enters the calling conversation.
   *
   * The model calls it with a `task` and any declared `inputs` not fixed
   * here. Passing the agent class itself where a tool goes is the same as
   * `toTool()`.
   *
   * @example
   * class ResearchAgent extends Agent {
   *   static model = "gpt-4.1-mini";
   *   static description = "Researches a question across the help center";
   *   static tools = [SearchDocs];
   * }
   * class SupportAgent extends Agent {
   *   static model = "gpt-4.1";
   *   static tools = [LookupOrder, ResearchAgent];
   * }
   */
  static toTool<I extends Record<string, any>>(
    this: (new (overrides?: Partial<AgentConfig<I> & ChatOptions>) => Agent<I, any>) &
      Omit<typeof Agent, "prototype">,
    inputs: Partial<I> = {},
    options: { name?: string; description?: string; llm?: NodeLLMCore } = {}
  ): ToolDefinition {
    const name = options.name ?? this.agentName ?? snakeCase(this.name);
    if (!name) {
      throw new ConfigurationError(
        "[Agent] A subagent needs a tool name: set `name` in defineAgent, `static agentName`, or pass `name` to toTool()."
      );
    }
    const open = (this.inputs ?? []).filter((input) => !(input in inputs));
    const properties: Record<string, unknown> = {
      task: {
        type: "string",
        description:
          "The task for this agent, written to stand on its own: it can't see this conversation."
      }
    };
    for (const input of open) properties[input] = { type: "string" };

    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the handler runs later, as a plain function
    const AgentClass = this;
    return {
      type: "function",
      function: {
        name,
        description:
          options.description ??
          this.description ??
          `Hands a task to the ${name} agent, which works on it in its own conversation and reports back.`,
        parameters: {
          type: "object",
          properties,
          required: ["task"],
          additionalProperties: false
        }
      },
      handler: async (args: Record<string, unknown>) => {
        const { task, ...rest } = args ?? {};
        const given = Object.fromEntries(
          Object.entries(rest).filter(([key]) => open.includes(key))
        );
        const agentInputs = { ...inputs, ...given } as I;
        const agent = new AgentClass({
          ...(options.llm ? { llm: options.llm } : {}),
          ...(Object.keys(agentInputs).length ? { inputs: agentInputs } : {})
        });
        // Started from the parent's ask: nesting is limited, and its spending counts there too.
        const response = await agent.ask(String(task ?? ""), {
          parentAsk: askFrames.getStore()
        });
        return response.content ?? "";
      }
    };
  }

  /**
   * Hook called when the agent starts a new session (ask/stream).
   */
  static onStart(_context: { messages: unknown[] }): void | Promise<void> {
    // Override in subclass
  }

  static onThinking(_thinking: ThinkingResult, _result: ChatResponseString): void | Promise<void> {
    // Override in subclass
  }

  static onToolStart(_toolCall: ToolCall): void | Promise<void> {
    // Override in subclass
  }

  static onToolEnd(_toolCall: ToolCall, _result: unknown): void | Promise<void> {
    // Override in subclass
  }

  static onToolError(_toolCall: ToolCall, _error: Error): void | Promise<void> {
    // Override in subclass
  }

  static onComplete(_result: ChatResponseString): void | Promise<void> {
    // Override in subclass
  }

  // --- Static Execution API ---

  /**
   * Run the agent immediately with a prompt.
   */
  static async ask<I extends Record<string, any>, S extends Record<string, any>>(
    this: new (overrides?: Partial<AgentConfig<I> & ChatOptions>) => Agent<I, S>,
    message: string,
    options?: AskOptions & { inputs?: I }
  ): Promise<ChatResponseString & { data: S }> {
    const agent = new this({ ...options });
    return agent.ask(message, options);
  }

  /**
   * Stream the agent response immediately.
   */
  static stream<I extends Record<string, any>, S extends Record<string, any>>(
    this: new (overrides?: Partial<AgentConfig<I> & ChatOptions>) => Agent<I, S>,
    message: string,
    options?: AskOptions & { inputs?: I }
  ) {
    const agent = new this({ ...options });
    return agent.stream(message, options);
  }

  /** The underlying Chat instance */
  protected readonly chat: Chat<S>;
  private readonly llm: NodeLLMCore;

  /** Private reference to configuration overrides for lazy resolution */
  private readonly config: Partial<AgentConfig<I> & ChatOptions>;

  /**
   * Create a new agent instance.
   * @param overrides - Optional configuration to override static properties
   */
  constructor(overrides: Partial<AgentConfig<I> & ChatOptions> = {}) {
    this.config = overrides;
    const ctor = this.constructor as typeof Agent;

    // Build chat options from static properties + overrides
    const chatOptions: ChatOptions = {
      provider: overrides.provider ?? ctor.provider,
      assumeModelExists: overrides.assumeModelExists ?? ctor.assumeModelExists,
      temperature: overrides.temperature ?? ctor.temperature,
      maxTokens: overrides.maxTokens ?? ctor.maxTokens,
      maxToolCalls: overrides.maxToolCalls ?? ctor.maxToolCalls,
      endWith: overrides.endWith !== undefined ? overrides.endWith : ctor.endWith,
      keepToolResults: overrides.keepToolResults ?? ctor.keepToolResults,
      maxCost: overrides.maxCost ?? ctor.maxCost,
      stallGuard: overrides.stallGuard !== undefined ? overrides.stallGuard : ctor.stallGuard,
      toolConcurrency: overrides.toolConcurrency ?? ctor.toolConcurrency,
      aroundToolCallHandlers: [ctor.aroundToolCall, overrides.aroundToolCall].filter(
        (handler): handler is AroundToolCall => typeof handler === "function"
      ),
      dropUnsupported: overrides.dropUnsupported ?? ctor.dropUnsupported,
      contextBudget:
        overrides.contextBudget !== undefined ? overrides.contextBudget : ctor.contextBudget,
      promptCache: overrides.promptCache ?? ctor.promptCache,
      webSearch: overrides.webSearch ?? ctor.webSearch,
      compaction: overrides.compaction ?? ctor.compaction,
      routeModel: overrides.routeModel ?? ctor.routeModel,
      headers: { ...ctor.headers, ...overrides.headers },
      params: { ...ctor.params, ...overrides.params },
      thinking: overrides.thinking ?? ctor.thinking,
      messages: overrides.messages,
      middlewares: [...(ctor.middlewares || []), ...(overrides.middlewares || [])]
    };

    // Determine model
    const model = overrides.model ?? ctor.model;
    if (!model) {
      throw new Error(
        `[Agent] No model specified. Set static model property or pass model in constructor.`
      );
    }

    const llm = overrides.llm ?? NodeLLM;
    this.llm = llm;
    this.chat = llm.chat(model, chatOptions) as Chat<S>;

    // Initial resolution if inputs are provided in constructor
    if (overrides.inputs) {
      this.resolveLazyConfig(overrides.inputs);
    } else {
      // Fallback: apply static/direct instructions immediately if they aren't functions
      const instructions = overrides.instructions ?? ctor.instructions;
      if (instructions && typeof instructions !== "function") {
        this.chat.withInstructions(instructions);
      }

      const tools = overrides.tools ?? ctor.tools;
      if (tools && typeof tools !== "function" && tools.length > 0) {
        this.chat.withTools(this.withSubagentLlm(tools));
      }
    }

    // Apply schema
    const schema = overrides.schema ?? ctor.schema;
    if (schema) {
      this.chat.withSchema(schema as ZodSchema<S>);
    }

    // Wire up telemetry hooks
    if (ctor.onStart) {
      this.chat.beforeRequest(async (messages) => {
        if (ctor.onStart) await ctor.onStart({ messages });
      });
    }

    if (ctor.onToolStart) {
      this.chat.onToolCallStart(async (toolCall) => {
        if (ctor.onToolStart) await ctor.onToolStart(toolCall);
      });
    }

    if (ctor.onToolEnd) {
      this.chat.onToolCallEnd(async (toolCall, result) => {
        if (ctor.onToolEnd) await ctor.onToolEnd(toolCall, result);
      });
    }

    if (ctor.onToolError) {
      this.chat.onToolCallError(async (toolCall, error) => {
        if (ctor.onToolError) await ctor.onToolError(toolCall, error);
      });
    }

    if (ctor.onComplete || ctor.onThinking) {
      this.chat.onEndMessage(async (msg) => {
        if (msg.thinking && ctor.onThinking) {
          await ctor.onThinking(msg.thinking, msg);
        }
        if (ctor.onComplete) {
          await ctor.onComplete(msg);
        }
      });
    }
  }

  /**
   * Helper to resolve lazy instructions and tools based on inputs.
   */
  private resolveLazyConfig(inputs?: I) {
    if (!inputs) return;

    const ctor = this.constructor as typeof Agent;

    // 1. Resolve Instructions
    let instructions = this.config.instructions ?? ctor.instructions;
    if (typeof instructions === "function") {
      instructions = (instructions as (i: I) => string)(inputs);
    }
    if (typeof instructions === "string") {
      this.chat.withInstructions(instructions as string, { replace: true });
    }

    // 2. Resolve Tools
    let tools = this.config.tools ?? ctor.tools;
    if (typeof tools === "function") {
      tools = (tools as (i: I) => ToolResolvable[])(inputs);
    }
    if (Array.isArray(tools)) {
      this.chat.withTools(this.withSubagentLlm(tools as ToolResolvable[]), { replace: true });
    }
  }

  // --- Fluent Configuration ---

  /**
   * Add instructions to the agent (replaces or appends).
   */
  withInstructions(instructions: string, options?: { replace?: boolean }): this {
    this.chat.withInstructions(instructions, options);
    return this;
  }

  /**
   * Add tools to the agent.
   */
  /** Subagent classes run on this agent's `llm` instance (its keys and settings). */
  private withSubagentLlm(tools: ToolResolvable[]): ToolResolvable[] {
    return tools.map((tool) =>
      typeof tool === "function" && typeof (tool as { toTool?: unknown }).toTool === "function"
        ? (tool as unknown as typeof Agent).toTool.call(tool as never, {}, { llm: this.llm })
        : tool
    );
  }

  withTools(tools: ToolResolvable[], options?: { replace?: boolean }): this {
    this.chat.withTools(this.withSubagentLlm(tools), options);
    return this;
  }

  /**
   * Alias for withTools([tool]).
   */
  use(tool: ToolResolvable): this {
    return this.withTools([tool]);
  }

  /**
   * Send a message to the agent and get a response.
   */
  // Typed by the agent's schema type S, as Chat#ask is by its schema.
  async ask(
    message: string,
    options?: AskOptions & { inputs?: I }
  ): Promise<ChatResponseString & { data: S }> {
    if (options?.inputs) {
      this.resolveLazyConfig(options.inputs);
    }
    return this.chat.ask(message, options) as Promise<ChatResponseString & { data: S }>;
  }

  /**
   * Hook called when a tool call starts.
   */
  onToolCallStart(handler: (toolCall: ToolCall) => void | Promise<void>): this {
    this.chat.onToolCallStart(handler);
    return this;
  }

  /**
   * Hook called when a tool call ends.
   */
  onToolCallEnd(handler: (toolCall: ToolCall, result: unknown) => void | Promise<void>): this {
    this.chat.onToolCallEnd(handler);
    return this;
  }

  /**
   * Hook called when a tool call errors.
   */
  onToolCallError(
    handler: (
      toolCall: ToolCall,
      error: Error
    ) => "STOP" | "CONTINUE" | "RETRY" | void | Promise<"STOP" | "CONTINUE" | "RETRY" | void>
  ): this {
    this.chat.onToolCallError(handler);
    return this;
  }

  /**
   * Hook called before a request.
   */
  beforeRequest(handler: (messages: unknown[]) => Promise<unknown[] | void>): this {
    this.chat.beforeRequest(handler as any);
    return this;
  }

  /**
   * Hook called before each request of any subagent started below this agent's asks, such as
   * a worker of runAgents(); see Chat.beforeSubagentRequest.
   */
  beforeSubagentRequest(handler: () => void | Promise<void>): this {
    // Optional: a chat stand-in (a test double) may not have it.
    this.chat.beforeSubagentRequest?.(handler);
    return this;
  }

  /**
   * Hook called after each response of any subagent started below this agent's asks, with its
   * usage and model; see Chat.afterSubagentResponse.
   */
  afterSubagentResponse(handler: (response: SubagentResponse) => void | Promise<void>): this {
    this.chat.afterSubagentResponse?.(handler);
    return this;
  }

  /**
   * Hook called after a response.
   */
  afterResponse(
    handler: (response: ChatResponseString) => Promise<ChatResponseString | void>
  ): this {
    this.chat.afterResponse(handler);
    return this;
  }

  /**
   * Alias for ask()
   */
  async say(
    message: string,
    options?: AskOptions & { inputs?: I }
  ): Promise<ChatResponseString & { data: S }> {
    return this.ask(message, options);
  }

  /**
   * Stream a response from the agent.
   */
  stream(message: string, options?: AskOptions & { inputs?: I }) {
    if (options?.inputs) {
      this.resolveLazyConfig(options.inputs);
    }
    return this.chat.stream(message, options);
  }

  /**
   * Get the conversation history.
   */
  get history() {
    return this.chat.history;
  }

  /**
   * Get the model ID being used.
   */
  get modelId(): string {
    return this.chat.modelId;
  }

  /**
   * Get aggregate token usage across the conversation.
   */
  get totalUsage() {
    return this.chat.totalUsage;
  }

  /**
   * Counts a call made outside the agent's own requests, such as a tool asking another model;
   * see Chat.countUsage.
   */
  countUsage(usage: Usage): this {
    this.chat.countUsage(usage);
    return this;
  }

  /** Adds a user message while the agent is working; see Chat.queue. */
  queue(content: string | ContentPart[], options?: QueueOptions): QueuedMessage {
    return this.chat.queue(content, options);
  }

  /** The messages still waiting, oldest first; see Chat.queuedMessages. */
  get queuedMessages(): readonly QueuedMessage[] {
    return this.chat.queuedMessages;
  }

  /** Takes the oldest waiting message out of the queue, to ask it on its own. */
  takeQueued(): QueuedMessage | undefined {
    return this.chat.takeQueued();
  }

  /** Called after each summary; see Chat.onCompaction. */
  onCompaction(handler: (event: CompactionEvent) => void | Promise<void>): this {
    this.chat.onCompaction?.(handler);
    return this;
  }

  /** The summary in use when `compaction` is set; see Chat.compaction. */
  get compaction(): CompactionState | undefined {
    return this.chat.compaction;
  }

  /**
   * Access the underlying Chat instance for advanced operations.
   */
  get underlyingChat(): Chat<S> {
    return this.chat;
  }
}

/**
 * Helper function to define an agent inline without creating a class.
 */
/**
 * The class defineAgent returns: constructible like any agent, and carrying the
 * static configuration and one-liner API (`model`, `instructions`, `ask`,
 * `stream`, ...) that a hand-written subclass has. Previously only the
 * constructor was typed, so `MyAgent.ask(...)` did not compile.
 */
export type DefinedAgent<
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- matches Agent's own constraint
  I extends Record<string, any> = Record<string, any>,
  S extends Record<string, unknown> = Record<string, unknown>
> = (new (overrides?: Partial<AgentConfig<I> & ChatOptions>) => Agent<I, S>) &
  Omit<typeof Agent, "prototype">;

export function defineAgent<
  I extends Record<string, any> = Record<string, any>,
  S extends Record<string, unknown> = Record<string, unknown>
>(config: AgentConfig<I> & { schema: ZodSchema<S> }): DefinedAgent<I, S>;
export function defineAgent<
  I extends Record<string, any> = Record<string, any>,
  S extends Record<string, unknown> = Record<string, unknown>
>(config: AgentConfig<I>): DefinedAgent<I, S>;
export function defineAgent<
  I extends Record<string, any> = Record<string, any>,
  S extends Record<string, unknown> = Record<string, unknown>
>(config: AgentConfig<I>): DefinedAgent<I, S> {
  return class extends Agent<I, S> {
    static override model = config.model;
    static override agentName = config.name;
    static override description = config.description;
    static override provider = config.provider;
    static override instructions = config.instructions as LazyValue<string, any>;
    static override tools = config.tools as LazyValue<ToolResolvable[], any>;
    static override temperature = config.temperature;
    static override thinking = config.thinking;
    static override schema = config.schema;
    static override params = config.params;
    static override headers = config.headers;
    static override maxTokens = config.maxTokens;
    static override maxToolCalls = config.maxToolCalls;
    static override endWith = config.endWith;
    static override keepToolResults = config.keepToolResults;
    static override maxCost = config.maxCost;
    static override stallGuard = config.stallGuard;
    static override toolConcurrency = config.toolConcurrency;
    static override aroundToolCall = config.aroundToolCall;
    static override dropUnsupported = config.dropUnsupported;
    static override contextBudget = config.contextBudget;
    static override promptCache = config.promptCache;
    static override webSearch = config.webSearch;
    static override compaction = config.compaction;
    static override routeModel = config.routeModel;
    static override assumeModelExists = config.assumeModelExists;
    static override middlewares = config.middlewares;
  };
}

function snakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}
