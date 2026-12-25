import { describe, expect, it } from "vitest";
import { Chat } from "../../../src/chat/Chat.js";
import { ChatChunk, ChatRequest, ChatResponse, Provider } from "../../../src/providers/Provider.js";
import { ConfigurationError, UnsupportedFeatureError } from "../../../src/errors/index.js";
import { requestForFallback } from "../../../src/executor/Fallback.js";
import { checkSearchOptions } from "../../../src/chat/WebSearch.js";

const A = { url: "https://a.example", title: "A" };
const B = { url: "https://b.example" };
const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, web_search_requests: 1 };
const lookup = {
  type: "function" as const,
  function: { name: "lookup", description: "Look up", parameters: { type: "object" } },
  handler: async () => "ok"
};
const call = { id: "c1", type: "function" as const, function: { name: "lookup", arguments: "{}" } };

function searching(supports: ((model: string) => boolean) | undefined = () => true) {
  const requests: ChatRequest[] = [];
  const replies: ChatResponse[] = [
    { content: null, tool_calls: [call], usage, webSources: [A] },
    {
      content: "Fine.",
      usage,
      webSources: [A, B],
      citations: [{ ...A, text: "Fine.", startIndex: 0, endIndex: 5 }]
    }
  ];
  const provider = {
    id: "fake",
    capabilities: {
      supportsTools: () => true,
      supportsVision: () => true,
      supportsStructuredOutput: () => true,
      supportsReasoning: () => true,
      getContextWindow: () => null,
      ...(supports && { supportsWebSearch: supports })
    },
    defaultModel: () => "m",
    formatToolResultMessage: (id: string, content: string) => ({
      role: "tool",
      tool_call_id: id,
      content
    }),
    async chat(request: ChatRequest) {
      requests.push(request);
      return replies[requests.length - 1]!;
    },
    async *stream(request: ChatRequest): AsyncGenerator<ChatChunk> {
      requests.push(request);
      const { content, tool_calls, webSources, citations } = replies[requests.length - 1]!;
      if (content) yield { content };
      yield { content: "", webSources, citations, metadata: { searchSuggestions: "<p>" } };
      yield { content: "", tool_calls, usage };
    }
  } as unknown as Provider;
  return { provider, requests };
}

describe("withWebSearch", () => {
  it("searches on every request of an ask, and gathers its sources", async () => {
    const { provider, requests } = searching();
    const chat = new Chat(provider, "m").withTool(lookup).withWebSearch({ maxUses: 1 });
    const answer = await chat.ask("Well?");

    expect(requests.map((r) => r.webSearch)).toEqual([{ maxUses: 1 }, { maxUses: 1 }]);
    expect(answer.citations).toHaveLength(1);
    expect(answer.webSources).toEqual([A, B]);
    expect(answer.meta.webSources).toEqual([A, B]);
    expect(answer.usage.web_search_requests).toBe(2);
    expect(chat.totalUsage.web_search_requests).toBe(2);
  });

  it("leaves the request alone when it is off", async () => {
    const { provider, requests } = searching();
    const chat = new Chat(provider, "m").withTool(lookup).withWebSearch().withWebSearch(false);
    await chat.ask("Well?");
    expect("webSearch" in requests[0]!).toBe(false);
  });

  it("streams citations, sources and metadata", async () => {
    const { provider } = searching();
    const chunks: ChatChunk[] = [];
    let last: unknown;
    const chat = new Chat(provider, "m")
      .withTool(lookup)
      .withWebSearch()
      .afterResponse((response) => {
        last = response.meta;
      });
    for await (const chunk of chat.stream("Well?")) chunks.push(chunk);
    expect(chunks.flatMap((c) => c.citations ?? [])).toHaveLength(1);
    expect(last).toMatchObject({
      webSources: [A, B],
      citations: [A],
      metadata: { searchSuggestions: "<p>" }
    });
  });

  it("fails before any request when the provider or model can't search", async () => {
    for (const supports of [undefined, () => false]) {
      const { provider, requests } = searching(supports);
      if (!supports) delete provider.capabilities!.supportsWebSearch;
      const chat = new Chat(provider, "m").withWebSearch();
      await expect(chat.ask("Well?")).rejects.toThrow(UnsupportedFeatureError);
      await expect(chat.stream("Well?").toArray()).rejects.toThrow(UnsupportedFeatureError);
      expect(requests).toHaveLength(0);
    }
  });

  it("keeps a changed answer's sources but not where they were quoted", async () => {
    const { provider } = searching();
    const answer = await new Chat(provider, "m").withTool(lookup).withWebSearch().ask("Well?");
    expect(answer.withContent("Changed").citations).toEqual([A]);
  });

  it("drops the search for a fallback model without one", () => {
    const { provider } = searching(() => false);
    const request = { model: "m", messages: [], webSearch: {} };
    expect(requestForFallback(provider, request, "m2").webSearch).toBeUndefined();
  });

  it("refuses a site filter the provider can't apply, but not a hint", () => {
    expect(() => checkSearchOptions("X", { blockedDomains: ["a"] }, [])).toThrow(
      ConfigurationError
    );
    expect(() => checkSearchOptions("X", { maxUses: 1 }, [])).not.toThrow();
  });
});
