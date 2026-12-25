import { ChatRequest, ThinkingConfig, ToolChoice } from "../Provider.js";
import { checkSearchOptions, WebSearchOptions } from "../../chat/WebSearch.js";
import { ConfigurationError } from "../../errors/index.js";
import { Capabilities } from "./Capabilities.js";
import { GeminiChatUtils } from "./ChatUtils.js";

/** The body of a generateContent request, shared by streaming and non-streaming calls. */
export async function buildGenerateRequest(
  request: ChatRequest,
  options: { stream: boolean; searchExcludesDomains?: boolean }
): Promise<Record<string, any>> {
  const {
    model,
    messages,
    tools,
    temperature: _temperature,
    max_tokens,
    response_format,
    headers: _headers,
    tool_choice,
    parallel_tool_calls: _parallel,
    requestTimeout: _requestTimeout,
    signal: _signal,
    thinking,
    webSearch,
    promptCache: _promptCache,
    prediction: _prediction,
    generationConfig: extraConfig,
    ...rest
  } = request;

  const { contents, systemInstructionParts } = await GeminiChatUtils.convertMessages(
    messages,
    !!webSearch
  );

  const generationConfig: Record<string, unknown> = {
    temperature: Capabilities.normalizeTemperature(request.temperature, model) ?? undefined,
    maxOutputTokens: max_tokens
  };
  if (response_format) {
    generationConfig.responseMimeType =
      response_format.type === "text" ? undefined : "application/json";
    if (response_format.type === "json_schema" && response_format.json_schema?.schema) {
      generationConfig.responseJsonSchema = sanitizeSchema(
        response_format.json_schema.schema,
        options.stream
      );
    }
  }
  if (thinking) generationConfig.thinkingConfig = thinkingConfig(thinking, model);

  const payload: Record<string, any> = {
    contents,
    generationConfig: { ...generationConfig, ...((extraConfig as object) || {}) },
    ...rest
  };
  if (systemInstructionParts.length > 0) {
    payload.systemInstruction = { parts: systemInstructionParts };
  }

  const functions = tools?.length && !(options.stream && tool_choice === "none") ? tools : [];
  if (functions.length > 0) {
    payload.tools = [
      {
        functionDeclarations: functions.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          parametersJsonSchema: t.function.parameters
        }))
      }
    ];
    const functionCallingConfig = callingConfig(tool_choice);
    if (functionCallingConfig) payload.toolConfig = { functionCallingConfig };
  }

  if (webSearch && tool_choice !== "none") {
    payload.tools = [
      ...(payload.tools ?? []),
      { googleSearch: googleSearch(webSearch, options.searchExcludesDomains) }
    ];
    if (functions.length > 0) {
      if (!combinesSearchWithTools(model)) {
        throw new ConfigurationError(
          `${model} can't use web search and tools in one chat. Use a Gemini 3 or later model, or leave one out.`
        );
      }
      // With search beside functions, the reply holds the search too, to be sent back, and the
      // automatic mode is not accepted: "validated" is the same choice left to the model.
      const calling = payload.toolConfig?.functionCallingConfig;
      payload.toolConfig = {
        ...payload.toolConfig,
        functionCallingConfig:
          !calling || calling.mode === "AUTO" ? { mode: "VALIDATED" } : calling,
        includeServerSideToolInvocations: true
      };
    }
  }

  return payload;
}

function combinesSearchWithTools(model: string): boolean {
  const version = model.match(/^gemini-(\d+)/)?.[1];
  // Names without a version, such as gemini-flash-latest, are for current models.
  return version === undefined || Number(version) >= 3;
}

function googleSearch(options: WebSearchOptions, excludesDomains = false) {
  checkSearchOptions("Gemini", options, excludesDomains ? ["blockedDomains"] : []);
  return {
    ...(options.blockedDomains && { excludeDomains: options.blockedDomains }),
    ...options.providerOptions
  };
}

function thinkingConfig(thinking: ThinkingConfig, model: string): Record<string, unknown> {
  const levels = /^gemini-([3-9]|\d\d)/.test(model);
  return {
    includeThoughts: true,
    ...(thinking.budget !== undefined && { thinkingBudget: thinking.budget }),
    // Gemini 2.5 takes a budget only, and a request may not have both.
    ...(levels &&
      thinking.budget === undefined &&
      thinking.effort &&
      thinking.effort !== "none" && { thinkingLevel: thinking.effort })
  };
}

function callingConfig(choice: ToolChoice | undefined): Record<string, any> | undefined {
  if (!choice) return undefined;
  if (choice === "auto") return { mode: "AUTO" };
  if (choice === "required") return { mode: "ANY" };
  if (choice === "none") return { mode: "NONE" };
  if (typeof choice === "string") return { mode: "ANY", allowedFunctionNames: [choice] };
  return "function" in choice
    ? { mode: "ANY", allowedFunctionNames: [choice.function.name] }
    : undefined;
}

function sanitizeSchema(schema: unknown, dropAdditional: boolean): unknown {
  if (typeof schema !== "object" || schema === null) return schema;

  const sanitized = { ...(schema as Record<string, unknown>) };

  // Clean up internal metadata fields that Gemini definitely rejects
  if (dropAdditional) delete sanitized.additionalProperties;
  delete sanitized.$schema;
  delete sanitized.$id;
  delete sanitized.definitions;

  // Recursively sanitize
  if (sanitized.properties && typeof sanitized.properties === "object") {
    sanitized.properties = Object.fromEntries(
      Object.entries(sanitized.properties).map(([key, value]) => [
        key,
        sanitizeSchema(value, dropAdditional)
      ])
    );
  }
  if (sanitized.items) sanitized.items = sanitizeSchema(sanitized.items, dropAdditional);

  return sanitized;
}
