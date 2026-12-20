import { ToolCall, ToolDefinition } from "./Tool.js";
import { ToolExecutionMode, ToolExecutionModeInput } from "../constants.js";
import { ToolHandler, ToolExecutionResult } from "./ToolHandler.js";
import { Middleware, MiddlewareContext } from "../types/Middleware.js";
import { runMiddleware } from "../utils/middleware-runner.js";
import { Provider } from "../providers/Provider.js";
import { Message } from "./Message.js";

export type ToolCallOutcome =
  | { kind: "cancelled"; toolCall: ToolCall }
  | { kind: "success"; toolCall: ToolCall; toolResult: ToolExecutionResult }
  | { kind: "error"; toolCall: ToolCall; error: unknown };

export interface ToolCallExecutionOptions {
  tools?: ToolDefinition[];
  toolExecution?: ToolExecutionModeInput;
  onConfirmToolCall?: (toolCall: ToolCall) => Promise<boolean> | boolean;
  onToolCallStart?: (toolCall: ToolCall) => void;
  onToolCallEnd?: (toolCall: ToolCall, result: unknown) => void;
  aroundToolCallHandlers?: AroundToolCall[];
}

/**
 * Wraps a tool run. Call `run` to run the tool inside your code, for example inside
 * `AsyncLocalStorage.run(...)` so tenant or request context reaches tools that run concurrently.
 * A handler that never calls `run` skips the call, and the model is told it was cancelled.
 */
export type AroundToolCall = (toolCall: ToolCall, run: () => Promise<void>) => unknown;

/**
 * Runs `execute` inside the `aroundToolCall` handlers, the first registered outermost.
 * Returns undefined when a handler skipped the call. An error the tool threw is rethrown even
 * when a handler swallowed it, so error handling sees every failure.
 */
export async function runAroundToolCall(
  handlers: AroundToolCall[] | undefined,
  toolCall: ToolCall,
  execute: () => Promise<ToolExecutionResult>
): Promise<ToolExecutionResult | undefined> {
  if (!handlers?.length) return execute();

  let result: ToolExecutionResult | undefined;
  let failure: { error: unknown } | undefined;
  let started: Promise<void> | undefined;
  const innermost = () =>
    (started ??= execute().then(
      (value) => {
        result = value;
      },
      (error: unknown) => {
        failure = { error };
        throw error;
      }
    ));

  const chain = handlers.reduceRight<() => Promise<void>>((next, handler) => {
    let layer: Promise<void> | undefined;
    return () => (layer ??= Promise.resolve(handler(toolCall, next)).then(() => undefined));
  }, innermost);

  try {
    await chain();
  } catch (error) {
    if (!failure) throw error;
  }
  // A handler that started the tool without awaiting it still gets the tool's own result.
  if (started) await started.catch(() => undefined);
  if (failure) throw failure.error;
  return result;
}

function isExclusive(toolCall: ToolCall, tools: ToolDefinition[] | undefined): boolean {
  return Boolean(tools?.find((tool) => tool.function.name === toolCall.function.name)?.exclusive);
}

/**
 * Runs a single tool call through confirmation + middleware + execution,
 * returning its outcome instead of mutating shared state or throwing.
 * Lets callers run several of these concurrently via Promise.all while still
 * applying halt/error/retry handling afterward in the original call order.
 */
async function executeToolCallOutcome(
  toolCall: ToolCall,
  options: ToolCallExecutionOptions,
  middlewares: Middleware[],
  context: MiddlewareContext
): Promise<ToolCallOutcome> {
  if (options.toolExecution === ToolExecutionMode.CONFIRM) {
    const approved = await ToolHandler.requestToolConfirmation(toolCall, options.onConfirmToolCall);
    if (!approved) {
      return { kind: "cancelled", toolCall };
    }
  }

  await runMiddleware(middlewares, "onToolCallStart", context, toolCall);

  try {
    const toolResult = await runAroundToolCall(options.aroundToolCallHandlers, toolCall, () =>
      ToolHandler.execute(toolCall, options.tools, options.onToolCallStart, options.onToolCallEnd)
    );
    if (!toolResult) return { kind: "cancelled", toolCall };

    const changed = await runToolCallEnd(middlewares, context, toolCall, toolResult.content);

    return {
      kind: "success",
      toolCall,
      toolResult: changed === undefined ? toolResult : { ...toolResult, content: changed }
    };
  } catch (error: unknown) {
    return { kind: "error", toolCall, error };
  }
}

/**
 * Confirm mode stays sequential since approval is interactive; concurrency
 * only kicks in for AUTO/DRY_RUN turns with more than one independent call.
 */
export function shouldRunToolCallsConcurrently(
  toolConcurrency: boolean | number | undefined,
  toolExecution: ToolExecutionModeInput | undefined,
  callCount: number
): boolean {
  return Boolean(toolConcurrency) && toolExecution !== ToolExecutionMode.CONFIRM && callCount > 1;
}

/** The worker cap a numeric `toolConcurrency` sets, if any. */
export function toolWorkerLimit(toolConcurrency: boolean | number | undefined): number | undefined {
  return typeof toolConcurrency === "number" && toolConcurrency > 0 ? toolConcurrency : undefined;
}

export async function executeToolCallOutcomes(
  toolCalls: ToolCall[],
  options: ToolCallExecutionOptions,
  middlewares: Middleware[],
  context: MiddlewareContext,
  concurrent: boolean,
  /** With `concurrent`, the most calls to run at once. Every call still runs. */
  limit?: number
): Promise<ToolCallOutcome[]> {
  if (concurrent) {
    const run = (toolCall: ToolCall) =>
      executeToolCallOutcome(toolCall, options, middlewares, context);
    const outcomes: ToolCallOutcome[] = new Array(toolCalls.length);
    // Exclusive tools share state (a browser page, say), so each runs alone once the rest are done.
    const shared: number[] = [];
    const exclusive: number[] = [];
    toolCalls.forEach((toolCall, index) =>
      (isExclusive(toolCall, options.tools) ? exclusive : shared).push(index)
    );

    if (!limit || limit >= shared.length) {
      const results = await Promise.all(shared.map((index) => run(toolCalls[index]!)));
      shared.forEach((index, i) => (outcomes[index] = results[i]!));
    } else {
      // A fixed number of workers, each taking the next call; results stay in call order.
      let next = 0;
      const worker = async () => {
        while (next < shared.length) {
          const index = shared[next++]!;
          outcomes[index] = await run(toolCalls[index]!);
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, Math.floor(limit)) }, worker));
    }

    for (const index of exclusive) outcomes[index] = await run(toolCalls[index]!);
    return outcomes;
  }

  const outcomes: ToolCallOutcome[] = [];
  for (const toolCall of toolCalls) {
    outcomes.push(await executeToolCallOutcome(toolCall, options, middlewares, context));
  }
  return outcomes;
}

/**
 * Error results for the tool calls a chat stopped before running because it reached
 * `maxToolCalls`, so its history stays valid for the next request.
 */
export function toolCallLimitResults(
  provider: Provider,
  toolCalls: ToolCall[],
  limit: number
): Message[] {
  return unrunToolCallResults(provider, toolCalls, `the tool call limit (${limit}) was reached`);
}

/**
 * Answers tool calls a loop stopped before running, so the history stays valid for the next ask:
 * every tool call a model makes needs a result.
 */
export function unrunToolCallResults(
  provider: Provider,
  toolCalls: ToolCall[],
  reason: string
): Message[] {
  return toolCalls.map((toolCall) =>
    provider.formatToolResultMessage(toolCall.id, `Not run: ${reason}.`, { isError: true })
  );
}

/**
 * Runs the onToolCallEnd hooks, each seeing the result as the ones before it left it, then the
 * onToolResult hooks, and returns the changed result, or undefined when no hook changed it.
 */
export async function runToolCallEnd(
  middlewares: Middleware[],
  context: MiddlewareContext,
  toolCall: ToolCall,
  content: string
): Promise<string | undefined> {
  let current = content;
  let changed = false;
  for (const middleware of [...(middlewares ?? [])].reverse()) {
    if (typeof middleware.onToolCallEnd !== "function") continue;
    const result = await middleware.onToolCallEnd(context, toolCall, current);
    if (result && typeof result === "object" && typeof result.content === "string") {
      current = result.content;
      changed = true;
    }
  }
  const final = await runToolResult(middlewares, context, toolCall, current, false);
  if (final !== undefined) return final;
  return changed ? current : undefined;
}

/**
 * Runs the onToolResult hooks on a result the model is about to be sent, and returns the changed
 * result, or undefined when no hook changed it.
 */
export async function runToolResult(
  middlewares: Middleware[],
  context: MiddlewareContext,
  toolCall: ToolCall,
  content: string,
  isError: boolean
): Promise<string | undefined> {
  let current = content;
  let changed = false;
  for (const middleware of [...(middlewares ?? [])].reverse()) {
    if (typeof middleware.onToolResult !== "function") continue;
    const result = await middleware.onToolResult(context, toolCall, current, { isError });
    if (result && typeof result === "object" && typeof result.content === "string") {
      current = result.content;
      changed = true;
    }
  }
  return changed ? current : undefined;
}
