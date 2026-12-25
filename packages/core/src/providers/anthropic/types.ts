export interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | Array<AnthropicContentBlock>;
}

export interface AnthropicCitation {
  type: string;
  url?: string;
  title?: string | null;
  document_title?: string | null;
  cited_text?: string;
  /** Sent back as it came, to continue a turn */
  encrypted_index?: string;
}

export interface AnthropicContentBlock {
  type:
    | "text"
    | "image"
    | "tool_use"
    | "tool_result"
    | "document"
    | "thinking"
    | "redacted_thinking"
    | "tool_reference"
    | "server_tool_use"
    | "web_search_tool_result"
    | "web_search_result";
  text?: string;
  source?: {
    type: "base64";
    media_type: string;
    data: string;
  };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string | Array<AnthropicContentBlock>;
  is_error?: boolean;
  thinking?: string;
  signature?: string;
  tool_name?: string;
  citations?: AnthropicCitation[] | null;
  /** A web search result's page */
  url?: string;
  title?: string;
}

export interface AnthropicMessageRequest {
  model: string;
  messages: AnthropicMessage[];
  max_tokens: number;
  /** The instructions: text, or text blocks when one is marked as a cache breakpoint */
  system?: string | Array<{ type: "text"; text: string; cache_control?: { type: "ephemeral" } }>;
  metadata?: Record<string, unknown>;
  stop_sequences?: string[];
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  top_k?: number;
  tools?: Array<{
    name: string;
    description?: string;
    input_schema?: Record<string, unknown>;
    defer_loading?: boolean;
    /** Tools the API runs itself, such as web search, name their type and take other fields */
    type?: string;
    [key: string]: unknown;
  }>;
  tool_choice?: { type: string; name?: string };
  cache_control?: { type: "ephemeral" };
  thinking?: AnthropicThinking;
  /** The code execution container a paused turn goes on in */
  container?: string;
  output_config?: {
    effort?: string;
    [key: string]: unknown;
  };
}

export type AnthropicThinking =
  | { type: "enabled"; budget_tokens: number; display?: "summarized" | "omitted" }
  | { type: "adaptive"; display?: "summarized" | "omitted" }
  | { type: "disabled" };

export interface AnthropicUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  server_tool_use?: { web_search_requests?: number } | null;
}

export interface AnthropicMessageResponse {
  id: string;
  type: "message";
  role: "assistant";
  content: AnthropicContentBlock[];
  model: string;
  stop_reason: "end_turn" | "max_tokens" | "stop_sequence" | "tool_use" | "pause_turn" | null;
  stop_sequence: string | null;
  usage: AnthropicUsage;
  container?: { id: string } | null;
}

export interface AnthropicErrorResponse {
  type: "error";
  error: {
    type: string;
    message: string;
  };
}
