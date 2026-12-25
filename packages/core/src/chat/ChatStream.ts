import type { SideUsage } from "./SideUsage.js";
import { Compactor } from "./Compaction.js";
import { MessageQueue, messageContent as readContent } from "./MessageQueue.js";
import { toolErrorText } from "./ToolErrorText.js";
import { windowToolResults } from "./ToolResultWindow.js";
import { applyRequestBudget, budgetLimits, cutToolResult } from "./ContextBudget.js";
import { Message } from "./Message.js";
import { ContentPart } from "./Content.js";
import { ChatOptions } from "./ChatOptions.js";
import { Provider, ChatChunk, Usage, ThinkingResult } from "../providers/Provider.js";
import { ChatResponseString } from "./ChatResponse.js";
import { routedModel } from "./ModelRoute.js";
import { Stream } from "../streaming/Stream.js";
import { config } from "../config.js";
import { ToolExecutionMode, DEFAULT_MAX_TOOL_CALLS } from "../constants.js";
import { AskOptions } from "./Chat.js";
import { toJsonSchema } from "../schema/to-json-schema.js";
import { ToolDefinition, ToolCall } from "./Tool.js";
import { ChatValidator } from "./Validation.js";
import { ToolHandler } from "./ToolHandler.js";
import { logger } from "../utils/logger.js";
import { CostLimitError, EndToolNotCalledError, ToolCallLimitError } from "../errors/index.js";
import { calledTool, endWithTool } from "./EndWith.js";
import { stallWatch } from "./StallGuard.js";
import { Citation, uniqueSources, validateWebSearch, WebSource } from "./WebSearch.js";
import { ResponseFormat } from "../providers/Provider.js";
import { ModelRegistry } from "../models/ModelRegistry.js";
import { Middleware, MiddlewareContext, ToolErrorDirective } from "../types/Middleware.js";
import { executableTools, requestTools } from "./ToolSearch.js";
import { streamWithFallbacks } from "../executor/Fallback.js";
import { runMiddleware } from "../utils/middleware-runner.js";
import { randomUUID } from "node:crypto";
import {
  shouldRunToolCallsConcurrently,
  toolWorkerLimit,
  executeToolCallOutcomes,
  runAroundToolCall,
  toolCallLimitResults,
  unrunToolCallResults,
  runToolCallEnd,
  runToolResult
} from "./ToolCallOutcome.js";
import {
  collectHandlers,
  runAllHandlers,
  runDirectiveHandlers,
  runConfirmHandlers,
  runChainHandlers
} from "../utils/handler-stacking.js";
import { requestTemperature } from "./Temperature.js";
import { requestPromptCache } from "./PromptCache.js";

/**
 * Internal handler for chat streaming logic.
 * Wraps the provider's stream with side effects like history updates and events.
 */
export class ChatStream {
  private messages: Message[];
  private systemMessages: Message[];

  constructor(
    private readonly provider: Provider,
    private readonly model: string,
    private readonly options: ChatOptions = {},
    messages?: Message[],
    systemMessages?: Message[],
    private readonly sideUsage?: SideUsage,
    private readonly compactor = new Compactor(),
    private readonly queue = new MessageQueue()
  ) {
    this.messages = messages ?? [];
    this.systemMessages = systemMessages ?? [];

    if (this.messages.length === 0 && this.systemMessages.length === 0) {
      if (options.systemPrompt) {
        this.systemMessages.push({
          role: "system",
          content: options.systemPrompt
        });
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
  }

  get history(): readonly Message[] {
    return [...this.systemMessages, ...this.messages];
  }

  create(content: string | ContentPart[], options: AskOptions = {}): Stream<ChatChunk> {
    // Taken now, not when reading starts: what is queued from here on follows this question.
    const waiting = this.queue.waiting;
    const controller = new AbortController();
    // Link the caller's signal (e.g. a client disconnect) so it stops the stream too.
    const callerSignal = options.signal;
    if (callerSignal) {
      if (callerSignal.aborted) controller.abort(callerSignal.reason);
      else
        callerSignal.addEventListener("abort", () => controller.abort(callerSignal.reason), {
          once: true,
          signal: controller.signal
        });
    }

    const sideEffectGenerator = async function* (
      self: ChatStream,
      provider: Provider,
      model: string,
      messages: Message[],
      systemMessages: Message[],
      baseOptions: ChatOptions,
      abortController: AbortController,
      content: string | ContentPart[],
      requestOptions: AskOptions
    ) {
      const options = {
        ...baseOptions,
        ...requestOptions,
        headers: { ...baseOptions.headers, ...requestOptions.headers }
      };

      const requestId = randomUUID();
      const state: Record<string, unknown> = {};
      const middlewares = options.middlewares || [];

      const newMessageHandlers = collectHandlers(
        options.onNewMessage,
        options.onNewMessageHandlers
      );
      const endMessageHandlers = collectHandlers(
        options.onEndMessage,
        options.onEndMessageHandlers
      );
      const beforeRequestHandlers = collectHandlers(
        options.onBeforeRequest,
        options.onBeforeRequestHandlers
      );
      const afterResponseHandlers = collectHandlers(
        options.onAfterResponse,
        options.onAfterResponseHandlers
      );
      const toolCallStartHandlers = collectHandlers(
        options.onToolCallStart,
        options.onToolCallStartHandlers
      );
      const toolCallEndHandlers = collectHandlers(
        options.onToolCallEnd,
        options.onToolCallEndHandlers
      );
      const toolCallErrorHandlers = collectHandlers(
        options.onToolCallError,
        options.onToolCallErrorHandlers
      );
      const confirmToolCallHandlers = collectHandlers(
        options.onConfirmToolCall,
        options.onConfirmToolCallHandlers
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
        options.aroundToolCall,
        options.aroundToolCallHandlers
      );

      // Process Multimodal Content
      const files = [...(requestOptions.images ?? []), ...(requestOptions.files ?? [])];
      const queueTarget = { provider, model, options };
      const messageContent = await readContent(content, files, queueTarget);

      if (options.tools && options.tools.length > 0) {
        ChatValidator.validateTools(provider, model, true, options);
      }

      validateWebSearch(provider, model, options);

      await self.queue.joinTo(messages, queueTarget, waiting);
      messages.push({ role: "user", content: messageContent });
      const askStart = messages.length;
      const endWith = endWithTool(options.endWith);
      let endWithReminded = false;

      // Prepare Middleware Context
      const context: MiddlewareContext = {
        requestId,
        provider: provider.id,
        model: model,
        messages: [...systemMessages, ...messages],
        options: options,
        state
      };

      try {
        // Messages that steer join once middleware has seen each one.
        const joinSteering = () =>
          self.queue.joinTo(messages, queueTarget, self.queue.steering, (message) =>
            runMiddleware(middlewares, "onQueuedMessage", context, message)
          );

        // 1. onRequest Hook
        await runMiddleware(middlewares, "onRequest", context);

        if (!provider.stream) {
          throw new Error("Streaming not supported by provider");
        }

        // Process Schema/Structured Output
        let responseFormat: ResponseFormat | undefined = options.responseFormat;
        if (!responseFormat && options.schema) {
          ChatValidator.validateStructuredOutput(provider, model, true, options);

          const jsonSchema = toJsonSchema(options.schema.definition.schema);
          responseFormat = {
            type: "json_schema",
            json_schema: {
              name: options.schema.definition.name,
              description: options.schema.definition.description,
              strict: options.schema.definition.strict ?? true,
              schema: jsonSchema
            }
          };
        }

        let isFirst = true;
        const maxToolCalls = options.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
        let stepCount = 0;
        const stalls = stallWatch(options.stallGuard);

        const totalUsage: Usage = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };
        if (self.sideUsage) self.sideUsage.current = totalUsage;
        // The model of the request running now, chosen by options.routeModel.
        let turnModel = model;
        let answeredCalls: ToolCall[] = [];
        const trackUsage = (u?: Usage) => {
          if (u) {
            // Fallback cost calculation if provider didn't return it
            if (u.cost === undefined) {
              const withCost = ModelRegistry.calculateCost(
                u,
                provider.registryModel?.(turnModel) ?? turnModel,
                provider.id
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
          }
        };

        let assistantResponse: ChatResponseString | undefined;
        const budget = budgetLimits(options.contextBudget, provider, model);

        while (true) {
          let fullContent = "";
          let fullReasoning = "";
          const thinking: ThinkingResult = { text: "" };
          let toolCalls: ToolCall[] | undefined;
          let finishReason: string | null | undefined;
          let currentTurnUsage: Usage | undefined;
          const citations: Citation[] = [];
          const webSources: WebSource[] = [];
          let metadata: Record<string, unknown> | undefined;

          await self.compactor.compactWhenDue({
            provider,
            model,
            options,
            systemMessages,
            messages,
            signal: abortController.signal,
            beforeRequest: (list) => runChainHandlers(beforeRequestHandlers, list),
            onUsage: (usage) => self.sideUsage?.count(usage)
          });
          context.messages = [...systemMessages, ...messages];
          let requestMessages = applyRequestBudget(
            windowToolResults(
              self.compactor.view(context.messages, messages),
              options.keepToolResults
            ),
            budget
          );
          requestMessages = await runChainHandlers(beforeRequestHandlers, requestMessages);
          turnModel = routedModel(options.routeModel, {
            turn: stepCount,
            toolCalls: answeredCalls,
            messages: context.messages,
            model
          });

          const streamRequest: any = {
            model: turnModel,
            messages: requestMessages,
            tools: requestTools(options.tools as ToolDefinition[], context.messages),
            temperature: requestTemperature(provider, turnModel, options.temperature),
            max_tokens: options.maxTokens ?? config.maxTokens,
            response_format: responseFormat,
            headers: options.headers,
            tool_choice: options.toolChoice,
            parallel_tool_calls:
              options.toolCalls === "one" || options.toolCalls === 1 ? false : undefined,
            requestTimeout: options.requestTimeout ?? config.requestTimeout,
            thinking: options.thinking,
            prediction: options.prediction,
            promptCache: requestPromptCache(provider, turnModel, options.promptCache),
            ...(options.webSearch && { webSearch: options.webSearch }),
            signal: abortController.signal,
            ...options.params
          };

          if (streamRequest.prediction && !provider.capabilities?.supportsPrediction?.(turnModel)) {
            delete streamRequest.prediction;
          }

          for await (const chunk of streamWithFallbacks(
            provider,
            streamRequest,
            options.fallbacks,
            options.resolveProvider,
            async (event) => {
              for (const handler of options.onFallbackHandlers ?? []) await handler(event);
              await runMiddleware(middlewares, "onFallback", context, event);
            },
            options.dropUnsupported
          )) {
            if (isFirst) {
              await runAllHandlers(newMessageHandlers);
              isFirst = false;
            }

            if (chunk.content) {
              fullContent += chunk.content;
              yield chunk;
            }

            if (chunk.reasoning) {
              fullReasoning += chunk.reasoning;
              yield { content: "", reasoning: chunk.reasoning };
            }

            if (chunk.thinking) {
              if (chunk.thinking.text) {
                thinking.text += chunk.thinking.text;
              }
              if (chunk.thinking.signature) {
                thinking.signature = chunk.thinking.signature;
              }
              if (chunk.thinking.tokens) {
                thinking.tokens = (thinking.tokens ?? 0) + chunk.thinking.tokens;
              }
              yield chunk;
            }

            if (chunk.metadata) metadata = { ...metadata, ...chunk.metadata };

            if (chunk.citations || chunk.webSources) {
              citations.push(...(chunk.citations ?? []));
              webSources.push(...(chunk.webSources ?? []));
              if (!chunk.content && !chunk.thinking) yield chunk;
            }

            if (chunk.tool_calls) {
              toolCalls = chunk.tool_calls;
            }

            if (chunk.finish_reason) {
              finishReason = chunk.finish_reason;
            }

            if ((chunk as { usage?: Usage }).usage) {
              currentTurnUsage = (chunk as { usage: Usage }).usage;
              trackUsage(currentTurnUsage);
            }
          }

          assistantResponse = new ChatResponseString(
            fullContent || "",
            currentTurnUsage || { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
            turnModel,
            provider.id,
            thinking.text || thinking.signature ? thinking : undefined,
            fullReasoning || undefined,
            toolCalls,
            finishReason,
            options.schema,
            metadata
          );
          if (citations.length) assistantResponse.citations = citations;
          assistantResponse.webSources = uniqueSources(webSources);

          assistantResponse = await runChainHandlers(afterResponseHandlers, assistantResponse);

          messages.push({
            role: "assistant",
            content: assistantResponse || null,
            tool_calls: toolCalls,
            reasoning: fullReasoning || undefined,
            usage: currentTurnUsage
          });

          // Aborted mid-turn: keep the partial reply, but run no tools and start no new turn.
          if (abortController.signal.aborted) break;

          if (!toolCalls || toolCalls.length === 0) {
            await runAllHandlers(endMessageHandlers, assistantResponse);
            // A message that came while the model was answering is answered in the same stream.
            if (await joinSteering()) continue;
            // A turn that should have ended with a tool is reminded once, then fails.
            if (endWith && !calledTool(messages, askStart, endWith.tool)) {
              if (endWithReminded) throw new EndToolNotCalledError(endWith.tool, totalUsage);
              endWithReminded = true;
              messages.push({ role: "user", content: endWith.reminder });
              continue;
            }
            break;
          }

          if (!ToolHandler.shouldExecuteTools(toolCalls, options.toolExecution)) {
            break;
          }

          stepCount++;
          answeredCalls = toolCalls;
          if (stepCount > maxToolCalls) {
            messages.push(...toolCallLimitResults(provider, toolCalls, maxToolCalls));
            throw new ToolCallLimitError(maxToolCalls, totalUsage);
          }

          if (options.maxCost !== undefined && (totalUsage.cost ?? 0) >= options.maxCost) {
            messages.push(
              ...unrunToolCallResults(
                provider,
                toolCalls,
                `the cost limit ($${options.maxCost}) was reached`
              )
            );
            throw new CostLimitError(options.maxCost, totalUsage);
          }

          const runConcurrently = shouldRunToolCallsConcurrently(
            options.toolConcurrency,
            options.toolExecution,
            toolCalls.length
          );

          const outcomes = await executeToolCallOutcomes(
            toolCalls,
            {
              ...options,
              tools: executableTools(options.tools as unknown as ToolDefinition[]),
              onToolCallStart: combinedToolCallStart,
              onToolCallEnd: combinedToolCallEnd,
              onConfirmToolCall: combinedConfirmToolCall,
              aroundToolCallHandlers
            },
            middlewares,
            context,
            runConcurrently,
            toolWorkerLimit(options.toolConcurrency)
          );

          for (const outcome of outcomes) {
            const toolCall = outcome.toolCall;

            if (outcome.kind === "cancelled") {
              messages.push(
                provider.formatToolResultMessage(toolCall.id, "Action cancelled by user.")
              );
              continue;
            }

            if (outcome.kind === "success") {
              const { toolResult } = outcome;
              messages.push(
                provider.formatToolResultMessage(
                  toolResult.tool_call_id,
                  cutToolResult(toolResult.content, budget)
                )
              );
              stalls?.record(toolCall, toolResult.content, false);
              continue;
            }

            let currentError = outcome.error as Error & { fatal?: boolean; status?: number };

            // 4. onToolCallError Hook
            const middlewareDirective = await runMiddleware<ToolErrorDirective>(
              middlewares,
              "onToolCallError",
              context,
              toolCall,
              currentError
            );

            const directive =
              middlewareDirective ||
              (await runDirectiveHandlers(toolCallErrorHandlers, toolCall, currentError));

            if (directive === "STOP") {
              throw currentError;
            }

            if (directive === "RETRY") {
              try {
                const toolResult = await runAroundToolCall(aroundToolCallHandlers, toolCall, () =>
                  ToolHandler.execute(
                    toolCall,

                    executableTools(options.tools as unknown as ToolDefinition[]),

                    combinedToolCallStart,

                    combinedToolCallEnd
                  )
                );

                if (!toolResult) {
                  messages.push(
                    provider.formatToolResultMessage(toolCall.id, "Action cancelled by user.")
                  );

                  continue;
                }
                const changed = await runToolCallEnd(
                  middlewares,
                  context,
                  toolCall,
                  toolResult.content
                );
                if (changed !== undefined) toolResult.content = changed;
                messages.push(
                  provider.formatToolResultMessage(
                    toolResult.tool_call_id,
                    cutToolResult(toolResult.content, budget)
                  )
                );
                stalls?.record(toolCall, toolResult.content, false);
                continue;
              } catch (retryError) {
                currentError = retryError as Error & { fatal?: boolean; status?: number };
                await runMiddleware(
                  middlewares,
                  "onToolCallError",
                  context,
                  toolCall,
                  currentError
                );
              }
            }

            let errorResult = `Fatal error executing tool '${toolCall.function.name}': ${toolErrorText(currentError)}`;
            errorResult =
              (await runToolResult(middlewares, context, toolCall, errorResult, true)) ??
              errorResult;
            messages.push(
              provider.formatToolResultMessage(toolCall.id, errorResult, { isError: true })
            );
            stalls?.record(toolCall, errorResult, true);

            if (directive === "CONTINUE") {
              continue;
            }

            const isFatal =
              currentError.fatal === true ||
              currentError.status === 401 ||
              currentError.status === 403;
            if (isFatal) {
              throw currentError;
            }

            logger.error(
              `Tool execution failed for '${toolCall.function.name}':`,
              currentError as Error
            );
          }
          const stalled = stalls?.error(totalUsage);
          if (stalled) throw stalled;
          await joinSteering();
          // Loop continues -> streaming next chunk
        }

        // 5. onResponse Hook
        if (assistantResponse) {
          await runMiddleware(middlewares, "onResponse", context, assistantResponse!);
        }
      } catch (err) {
        // 6. onError Hook
        await runMiddleware(middlewares, "onError", context, err);

        if (err instanceof Error && err.name === "AbortError") {
          // Aborted, still maybe want onError? Middleware logic says "onError".
          // But rethrow for sure.
        }
        throw err;
      } finally {
        if (self.sideUsage) self.sideUsage.current = undefined;
      }
    };

    return new Stream(
      () =>
        sideEffectGenerator(
          this,
          this.provider,
          this.model,
          this.messages,
          this.systemMessages,
          this.options,
          controller,
          content,
          options
        ),
      controller
    );
  }
}
