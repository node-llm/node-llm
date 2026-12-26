import type { UrlCitation } from "../../chat/WebSearch.js";
import { Message } from "../../chat/Message.js";

export interface OpenAIChatRequest {
  model: string;
  messages: Message[];
}

export interface OpenAIChatResponse {
  choices: Array<{
    message: {
      role: string;
      content: string | null;
      reasoning_content?: string | null;
      /** What OpenRouter, Ollama and newer vLLM call reasoning_content */
      reasoning?: string | null;
      annotations?: UrlCitation[] | null;
      tool_calls?: Array<{
        id: string;
        type: "function";
        function: {
          name: string;
          arguments: string;
        };
      }>;
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
    };
    server_tool_use_details?: { web_search_requests?: number | null } | null;
    completion_tokens_details?: {
      reasoning_tokens?: number;
    };
  };
}
