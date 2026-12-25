import { ChatChunk, ChatRequest, ChatResponse, Provider } from "../../../src/providers/Provider.js";

type Reply = ChatResponse | ((request: ChatRequest) => ChatResponse | Promise<ChatResponse>);

/** A provider that answers from a list, and keeps each request as it was sent. */
export function fakeProvider(replies: Reply[], window: number | null = 1000) {
  const requests: ChatRequest[] = [];
  const next = async (request: ChatRequest) => {
    requests.push({ ...request, messages: [...request.messages] });
    const reply = replies[requests.length - 1];
    if (!reply) throw new Error(`No reply for request ${requests.length}`);
    return typeof reply === "function" ? reply(request) : reply;
  };
  const provider = {
    id: "fake",
    capabilities: {
      supportsTools: () => true,
      supportsVision: () => true,
      supportsStructuredOutput: () => true,
      supportsReasoning: () => true,
      getContextWindow: () => window
    },
    defaultModel: () => "m",
    formatToolResultMessage: (id: string, content: string) => ({
      role: "tool",
      tool_call_id: id,
      content
    }),
    chat: next,
    async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
      const { content, tool_calls, usage } = await next(request);
      if (content) yield { content };
      yield { content: "", tool_calls, usage };
    }
  } as unknown as Provider;
  return { provider, requests };
}

export const answer = (content: string, input = 10): ChatResponse => ({
  content,
  usage: { input_tokens: input, output_tokens: 5, total_tokens: input + 5 }
});

export const callTool = (id: string, input = 10): ChatResponse => ({
  ...answer("", input),
  content: null,
  tool_calls: [{ id, type: "function", function: { name: "lookup", arguments: "{}" } }]
});

export const lookup = (handler: () => string | Promise<string> = () => "found") => ({
  type: "function" as const,
  function: { name: "lookup", description: "Look up", parameters: { type: "object" } },
  handler: async () => handler()
});

export const texts = (request: ChatRequest) =>
  request.messages.map((message) => `${message.role}: ${String(message.content ?? "")}`);
