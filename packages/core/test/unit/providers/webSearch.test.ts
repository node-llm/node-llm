import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatChunk, ChatRequest, Provider } from "../../../src/providers/Provider.js";
import { AnthropicProvider } from "../../../src/providers/anthropic/AnthropicProvider.js";
import { AzureProvider } from "../../../src/providers/azure/AzureProvider.js";
import { BedrockProvider } from "../../../src/providers/bedrock/BedrockProvider.js";
import { DeepSeekProvider } from "../../../src/providers/deepseek/DeepSeekProvider.js";
import { GeminiProvider } from "../../../src/providers/gemini/GeminiProvider.js";
import { MistralProvider } from "../../../src/providers/mistral/MistralProvider.js";
import { OpenAIProvider } from "../../../src/providers/openai/OpenAIProvider.js";
import { OpenRouterProvider } from "../../../src/providers/openrouter/OpenRouterProvider.js";
import { XAIProvider } from "../../../src/providers/xai/XAIProvider.js";

const NODE = "https://nodejs.org/en";
const lookup = {
  type: "function" as const,
  function: { name: "lookup", description: "Look up", parameters: { type: "object" } }
};

const ask = (model: string, extra: Partial<ChatRequest> = {}): ChatRequest => ({
  model,
  messages: [{ role: "user", content: "What is new in Node?" }],
  webSearch: {},
  ...extra
});

function stub(...replies: unknown[]) {
  const fetch = vi.fn();
  for (const reply of replies) {
    fetch.mockResolvedValueOnce(
      reply instanceof Response ? reply : new Response(JSON.stringify(reply), { status: 200 })
    );
  }
  vi.stubGlobal("fetch", fetch);
  return {
    url: (n = 0) => String(fetch.mock.calls[n]![0]),
    body: (n = 0) => JSON.parse(String((fetch.mock.calls[n]![1] as RequestInit).body)),
    calls: () => fetch.mock.calls.length
  };
}

/** An event stream, cut in the middle of events as networks do. */
function sse(events: Record<string, unknown>[], end = ""): Response {
  const text =
    events
      .map((e) => `${e.type ? `event: ${e.type}\n` : ""}data: ${JSON.stringify(e)}\n\n`)
      .join("") + end;
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 37) controller.enqueue(bytes.slice(i, i + 37));
        controller.close();
      }
    }),
    { status: 200 }
  );
}

async function collect(provider: Provider, request: ChatRequest) {
  const chunks: ChatChunk[] = [];
  for await (const chunk of provider.stream!(request)) chunks.push(chunk);
  return {
    chunks,
    text: chunks.map((c) => c.content).join(""),
    citations: chunks.flatMap((c) => c.citations ?? []),
    sources: chunks.flatMap((c) => c.webSources ?? []),
    toolCalls: chunks.flatMap((c) => c.tool_calls ?? []),
    usage: chunks.filter((c) => c.usage).at(-1)?.usage
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Anthropic web search", () => {
  const provider = new AnthropicProvider({ apiKey: "k" });
  const model = "claude-opus-5-6";
  const search = {
    type: "server_tool_use",
    id: "s1",
    name: "web_search",
    input: { query: "node" }
  };
  const results = {
    type: "web_search_tool_result",
    tool_use_id: "s1",
    content: [
      { type: "web_search_result", url: NODE, title: "Node.js", encrypted_content: "secret" },
      { type: "web_search_result", url: "https://b.example", title: "B", encrypted_content: "x" }
    ]
  };
  const cited = {
    type: "text",
    text: "Node 26 is out.",
    citations: [
      {
        type: "web_search_result_location",
        url: NODE,
        title: "Node.js",
        cited_text: "Node 26 released",
        encrypted_index: "e"
      }
    ]
  };
  const reply = (content: unknown[], stop_reason = "end_turn", searches = 1) => ({
    content,
    stop_reason,
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      server_tool_use: { web_search_requests: searches }
    }
  });

  it("sends the search tool and reads citations and sources", async () => {
    const sent = stub(reply([{ type: "text", text: "I looked. " }, search, results, cited]));
    const answer = await provider.chat(
      ask(model, {
        webSearch: {
          allowedDomains: ["nodejs.org"],
          maxUses: 2,
          userLocation: { country: "IN" }
        }
      })
    );

    expect(sent.body().tools).toEqual([
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 2,
        allowed_domains: ["nodejs.org"],
        user_location: { type: "approximate", country: "IN" }
      }
    ]);
    expect(sent.body().webSearch).toBeUndefined();
    expect(answer.content).toBe("I looked. Node 26 is out.");
    expect(answer.citations).toEqual([
      {
        url: NODE,
        title: "Node.js",
        citedText: "Node 26 released",
        text: "Node 26 is out.",
        startIndex: 10,
        endIndex: 25
      }
    ]);
    expect(answer.webSources).toEqual([
      { url: NODE, title: "Node.js" },
      { url: "https://b.example", title: "B" }
    ]);
    expect(answer.usage?.web_search_requests).toBe(1);
    expect(answer.tool_calls).toBeUndefined();
  });

  it("continues a paused turn and adds up its usage", async () => {
    const sent = stub(reply([search, results], "pause_turn"), reply([cited]));
    const answer = await provider.chat(ask(model));

    expect(sent.calls()).toBe(2);
    expect(sent.body(1).messages[1]).toEqual({ role: "assistant", content: [search, results] });
    expect(answer.content).toBe("Node 26 is out.");
    expect(answer.finish_reason).toBe("end_turn");
    expect(answer.usage).toMatchObject({ input_tokens: 20, web_search_requests: 2 });
  });

  it("stops continuing a turn that never ends", async () => {
    const sent = stub(...Array.from({ length: 9 }, () => reply([search, results], "pause_turn")));
    expect((await provider.chat(ask(model))).finish_reason).toBe("pause_turn");
    expect(sent.calls()).toBe(9);
  });

  it("reads a failed search as no sources", async () => {
    stub(
      reply([
        search,
        {
          ...results,
          content: { type: "web_search_tool_result_error", error_code: "unavailable" }
        },
        { type: "text", text: "No luck." }
      ])
    );
    const answer = await provider.chat(ask(model));
    expect(answer.content).toBe("No luck.");
    expect(answer.webSources).toBeUndefined();
  });

  it("sends search results back with the tool call that followed them", async () => {
    const pending = { ...search, id: "s2" };
    const call = { type: "tool_use", id: "t1", name: "lookup", input: { a: 1 } };
    const sent = stub(reply([search, results, pending, call], "tool_use"), reply([cited]));
    const first = await provider.chat(ask(model, { tools: [lookup] }));

    const next = ask(model, {
      tools: [lookup],
      messages: [
        { role: "user", content: "What is new in Node?" },
        { role: "assistant", content: first.content, tool_calls: first.tool_calls },
        { role: "tool", tool_call_id: "t1", content: "ok" }
      ]
    });
    await provider.chat(next);
    // The search that never ran is left out: it has no result to go with it.
    expect(sent.body(1).messages[1].content).toEqual([search, results, call]);

    stub(reply([cited]));
    const reloaded = stub(reply([cited]));
    await provider.chat({ ...next, messages: JSON.parse(JSON.stringify(next.messages)) });
    expect(reloaded.body().messages[1].content).toEqual([call]);
  });

  const streamed = (
    blocks: [Record<string, unknown>, ...Record<string, unknown>[]][],
    stop: string
  ) =>
    sse([
      { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 1 } } },
      ...blocks.flatMap(([block, ...deltas], index) => [
        { type: "content_block_start", index, content_block: block },
        ...deltas.map((delta) => ({ type: "content_block_delta", index, delta })),
        { type: "content_block_stop", index }
      ]),
      {
        type: "message_delta",
        delta: { stop_reason: stop },
        usage: {
          input_tokens: 90,
          output_tokens: 7,
          server_tool_use: { web_search_requests: 1 }
        }
      },
      { type: "message_stop" }
    ]);
  const searchBlock: [Record<string, unknown>, Record<string, unknown>] = [
    { ...search, input: {} },
    { type: "input_json_delta", partial_json: '{"query":"node"}' }
  ];

  it("streams sources and citations, across a pause", async () => {
    const sent = stub(
      streamed(
        [
          [
            { type: "text", text: "" },
            { type: "text_delta", text: "Hm. " }
          ],
          searchBlock,
          [results]
        ],
        "pause_turn"
      ),
      streamed(
        [
          [
            { type: "text", text: "" },
            { type: "citations_delta", citation: cited.citations[0] },
            { type: "text_delta", text: "Node 26 " },
            { type: "text_delta", text: "is out." }
          ]
        ],
        "end_turn"
      )
    );
    const answer = await collect(provider, ask(model));

    expect(sent.body(1).messages[1].content).toEqual([
      { type: "text", text: "Hm. " },
      search,
      results
    ]);
    expect(answer.text).toBe("Hm. Node 26 is out.");
    expect(answer.citations).toMatchObject([
      { url: NODE, text: "Node 26 is out.", startIndex: 4, endIndex: 19 }
    ]);
    expect(answer.sources).toHaveLength(2);
    expect(answer.chunks.filter((c) => c.usage)).toHaveLength(1);
    expect(answer.usage).toMatchObject({
      input_tokens: 180,
      output_tokens: 14,
      web_search_requests: 2
    });
    expect(answer.chunks.map((c) => c.finish_reason).filter(Boolean)).toEqual(["end_turn"]);
  });

  it("runs tools in a stream, which ends with stop reason tool_use", async () => {
    stub(
      streamed(
        [
          [
            { type: "tool_use", id: "t1", name: "lookup", input: {} },
            { type: "input_json_delta", partial_json: '{"a":1}' }
          ],
          [{ type: "tool_use", id: "t2", name: "lookup", input: {} }]
        ],
        "tool_use"
      )
    );
    const { toolCalls } = await collect(provider, ask(model, { tools: [lookup] }));
    expect(toolCalls.map((c) => [c.id, c.function.arguments])).toEqual([
      ["t1", '{"a":1}'],
      ["t2", "{}"]
    ]);
  });

  it("leaves out a tool call cut off at the token limit", async () => {
    stub(
      streamed(
        [
          [
            { type: "tool_use", id: "t1", name: "lookup", input: {} },
            { type: "input_json_delta", partial_json: '{"a":' }
          ]
        ],
        "max_tokens"
      )
    );
    expect((await collect(provider, ask(model, { tools: [lookup] }))).toolCalls).toEqual([]);
  });
});

describe("web search through the Responses API", () => {
  const text = "🚀 Node 26 is out.";
  const response = {
    output: [
      {
        type: "web_search_call",
        action: {
          type: "search",
          sources: [{ type: "url", url: NODE }, { url: "https://b.example" }]
        }
      },
      { type: "web_search_call", action: { type: "open_page", url: NODE } },
      {
        type: "message",
        content: [
          { type: "output_text", text: "Yes. " },
          {
            type: "output_text",
            text,
            // Positions count characters, so the emoji is one.
            annotations: [
              { type: "url_citation", url: NODE, title: "Node.js", start_index: 2, end_index: 9 }
            ]
          }
        ]
      }
    ],
    usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }
  };
  const openai = new OpenAIProvider({ apiKey: "k" });

  it("asks OpenAI for sources and reads them", async () => {
    const sent = stub(response);
    const answer = await openai.chat(
      ask("gpt-5.6", {
        tools: [lookup],
        webSearch: {
          blockedDomains: ["spam.example"],
          maxUses: 3,
          providerOptions: { search_context_size: "low" }
        }
      })
    );

    expect(sent.url()).toBe("https://api.openai.com/v1/responses");
    expect(sent.body()).toMatchObject({
      include: ["web_search_call.action.sources"],
      max_tool_calls: 3,
      store: false
    });
    expect(sent.body().tools).toEqual([
      expect.objectContaining({ type: "function", name: "lookup" }),
      {
        type: "web_search",
        filters: { blocked_domains: ["spam.example"] },
        search_context_size: "low"
      }
    ]);
    expect(answer.content).toBe(`Yes. ${text}`);
    const [citation] = answer.citations!;
    expect(citation).toMatchObject({ url: NODE, title: "Node.js", text: "Node 26" });
    expect(answer.content!.slice(citation!.startIndex, citation!.endIndex)).toBe("Node 26");
    expect(answer.webSources).toEqual([
      { url: NODE, title: "Node.js" },
      { url: "https://b.example" }
    ]);
    expect(answer.usage?.web_search_requests).toBe(1);
  });

  it("streams the text as it comes, then what the whole reply has", async () => {
    const sent = stub(
      sse([
        { type: "response.output_text.delta", delta: "Yes. " },
        { type: "response.output_text.delta", delta: text },
        { type: "response.completed", response }
      ])
    );
    const answer = await collect(openai, ask("gpt-5.6"));
    expect(sent.body().stream).toBe(true);
    expect(answer.chunks.map((c) => c.content)).toEqual(["Yes. ", text, ""]);
    expect(answer.citations).toHaveLength(1);
    expect(answer.usage).toMatchObject({ input_tokens: 10, web_search_requests: 1 });
  });

  it("fails when the stream reports a failure", async () => {
    stub(sse([{ type: "response.failed", response: { error: { message: "overloaded" } } }]));
    await expect(collect(openai, ask("gpt-5.6"))).rejects.toThrow("overloaded");
  });

  it("uses the deployment and key of an Azure resource", async () => {
    const sent = stub(response);
    const azure = new AzureProvider({
      apiKey: "k",
      baseUrl: "https://res.openai.azure.com/openai/deployments/my-gpt",
      deployments: { "my-gpt": "gpt-5.4" }
    });
    expect(azure.capabilities.supportsWebSearch("my-gpt")).toBe(true);
    await azure.chat(ask("my-gpt"));
    expect(sent.url()).toBe("https://res.openai.azure.com/openai/v1/responses");
    expect(sent.body().model).toBe("my-gpt");
  });

  it("names xAI's excluded domains its way, and its errors as xAI's", async () => {
    const xai = new XAIProvider({ apiKey: "k" });
    const sent = stub({
      ...response,
      usage: { ...response.usage, server_side_tool_usage_details: { web_search_calls: 4 } }
    });
    const answer = await xai.chat(
      ask("grok-4.7", { webSearch: { blockedDomains: ["spam.example"], maxUses: 1 } })
    );
    expect(sent.url()).toBe("https://api.x.ai/v1/responses");
    expect(sent.body().tools).toEqual([
      { type: "web_search", filters: { excluded_domains: ["spam.example"] } }
    ]);
    expect(sent.body().max_tool_calls).toBeUndefined();
    expect(sent.body().include).toBeUndefined();
    expect(answer.usage?.web_search_requests).toBe(4);

    stub(new Response('{"error":{"message":"bad"}}', { status: 400 }));
    await expect(xai.chat(ask("grok-4.7"))).rejects.toMatchObject({ provider: "xai" });
  });

  it("searches with DeepSeek V4 Pro", async () => {
    const sent = stub({
      ...response,
      usage: { ...response.usage, server_tool_use: { tool_search: 2 } }
    });
    const answer = await new DeepSeekProvider({ apiKey: "k" }).chat(ask("deepseek-v4-pro"));
    expect(sent.url()).toBe("https://api.deepseek.com/responses");
    expect(answer.usage?.web_search_requests).toBe(2);
  });
});

describe("web search through Chat Completions", () => {
  const citation = {
    type: "url_citation",
    url_citation: {
      url: NODE,
      title: "Node.js",
      content: "Node 26 released",
      start_index: 0,
      end_index: 7
    }
  };
  const expected = {
    url: NODE,
    title: "Node.js",
    citedText: "Node 26 released",
    text: "Node 26",
    startIndex: 0,
    endIndex: 7
  };
  const usage = {
    prompt_tokens: 1,
    completion_tokens: 1,
    total_tokens: 2,
    server_tool_use_details: { web_search_requests: 2 }
  };
  const completion = {
    choices: [
      { message: { content: "Node 26 is out.", annotations: [citation] }, finish_reason: "stop" }
    ],
    usage
  };
  const chunks = () =>
    sse(
      [
        { choices: [{ delta: { content: "Node 26 " } }] },
        { choices: [{ delta: { annotations: [citation] } }] },
        { choices: [{ delta: { content: "is out." }, finish_reason: "stop" }] },
        { choices: [], usage }
      ],
      "data: [DONE]\n\n"
    );

  it("runs OpenRouter's search, for OpenAI's models too", async () => {
    const provider = new OpenRouterProvider({ apiKey: "k" });
    const sent = stub(completion, chunks());
    const request = ask("openai/gpt-5.6", {
      tools: [lookup],
      webSearch: { blockedDomains: ["spam.example"], maxUses: 2 }
    });
    const answer = await provider.chat(request);
    const stream = await collect(provider, request);

    for (const n of [0, 1]) {
      expect(sent.url(n)).toMatch(/\/chat\/completions$/);
      expect(sent.body(n).tools).toEqual([
        lookup,
        {
          type: "openrouter:web_search",
          parameters: { excluded_domains: ["spam.example"], max_uses: 2 }
        }
      ]);
      expect(sent.body(n).webSearch).toBeUndefined();
    }
    expect(answer.citations).toEqual([expected]);
    expect(answer.usage?.web_search_requests).toBe(2);
    expect(stream.text).toBe("Node 26 is out.");
    expect(stream.citations).toEqual([expected]);
    expect(stream.sources).toEqual([{ url: NODE, title: "Node.js" }]);
    expect(stream.usage?.web_search_requests).toBe(2);
  });

  it("runs DeepSeek Flash's search, which can't filter sites", async () => {
    const provider = new DeepSeekProvider({ apiKey: "k" });
    const sent = stub(completion, chunks());
    expect((await provider.chat(ask("deepseek-flash"))).citations).toEqual([expected]);
    expect((await collect(provider, ask("deepseek-flash"))).citations).toEqual([expected]);
    expect(sent.body(0).tools).toEqual([{ type: "deepseek_web_search" }]);
    expect(sent.body(1).tools).toEqual([{ type: "deepseek_web_search" }]);
    await expect(
      provider.chat(ask("deepseek-flash", { webSearch: { allowedDomains: ["a.example"] } }))
    ).rejects.toThrow("does not take allowedDomains");
  });
});

describe("Gemini web search", () => {
  const provider = new GeminiProvider({ apiKey: "k" });
  const text = "Käse is old. Node 26 is out.";
  const grounding = {
    webSearchQueries: ["node", "node", ""],
    groundingChunks: [{ web: { uri: NODE, title: "nodejs.org" } }],
    // Bytes, so the umlaut counts as two.
    groundingSupports: [
      {
        segment: { startIndex: 14, endIndex: 29, text: "Node 26 is out." },
        groundingChunkIndices: [0]
      }
    ],
    searchEntryPoint: { renderedContent: "<div>node</div>" }
  };
  const usageMetadata = { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 };
  const expected = {
    url: NODE,
    title: "nodejs.org",
    text: "Node 26 is out.",
    startIndex: 13,
    endIndex: 28
  };

  it("grounds an answer with Google Search", async () => {
    const sent = stub({
      candidates: [{ content: { parts: [{ text }] }, groundingMetadata: grounding }],
      usageMetadata
    });
    const answer = await provider.chat(ask("gemini-2.5-flash"));
    expect(sent.body().tools).toEqual([{ googleSearch: {} }]);
    expect(sent.body().toolConfig).toBeUndefined();
    expect(sent.body().webSearch).toBeUndefined();
    expect(answer.citations).toEqual([expected]);
    expect(answer.webSources).toEqual([{ url: NODE, title: "nodejs.org" }]);
    expect(answer.metadata).toEqual({ searchSuggestions: "<div>node</div>" });
    expect(answer.usage?.web_search_requests).toBe(1);
  });

  it("streams a grounded answer", async () => {
    stub(
      sse([
        { type: "x", candidates: [{ content: { parts: [{ text: text.slice(0, 15) }] } }] },
        {
          type: "x",
          candidates: [
            { content: { parts: [{ text: text.slice(15) }] }, groundingMetadata: grounding }
          ],
          usageMetadata
        }
      ])
    );
    const answer = await collect(provider, ask("gemini-3.5-flash"));
    expect(answer.text).toBe(text);
    expect(answer.citations).toEqual([expected]);
    expect(answer.usage?.web_search_requests).toBe(1);
    expect(answer.chunks.at(-1)?.metadata).toEqual({ searchSuggestions: "<div>node</div>" });
  });

  it("combines search with tools on Gemini 3, sending the search back", async () => {
    const parts = [
      { toolCall: { toolType: "GOOGLE_SEARCH_WEB", id: "s" }, thoughtSignature: "a" },
      { toolResponse: { toolType: "GOOGLE_SEARCH_WEB", id: "s" }, thoughtSignature: "b" },
      { functionCall: { id: "f1", name: "lookup", args: {} }, thoughtSignature: "c" }
    ];
    const sent = stub(
      { candidates: [{ content: { parts } }] },
      { candidates: [{ content: { parts: [{ text }] } }] }
    );
    const request = ask("gemini-3.5-flash", { tools: [lookup] });
    const first = await provider.chat(request);
    await provider.chat({
      ...request,
      messages: [
        ...request.messages,
        { role: "assistant", content: null, tool_calls: first.tool_calls },
        { role: "tool", tool_call_id: "lookup", content: "ok" }
      ]
    });

    expect(sent.body().toolConfig).toEqual({
      functionCallingConfig: { mode: "VALIDATED" },
      includeServerSideToolInvocations: true
    });
    expect(sent.body(1).contents[1].parts).toEqual(parts);
    expect(sent.body(1).contents[2].parts[0].functionResponse).toMatchObject({
      id: "f1",
      name: "lookup"
    });
    await expect(provider.chat(ask("gemini-2.5-flash", { tools: [lookup] }))).rejects.toThrow(
      "can't use web search and tools"
    );
  });

  it("puts thinking settings where Gemini takes them", async () => {
    const reply = {
      candidates: [{ content: { parts: [{ text: "hm", thought: true }, { text }] } }]
    };
    const sent = stub(reply, reply);
    const plain = { webSearch: undefined };
    const answer = await provider.chat(
      ask("gemini-3.5-flash", { ...plain, thinking: { effort: "low" } })
    );
    await provider.chat(ask("gemini-2.5-flash", { ...plain, thinking: { budget: 100 } }));
    expect(sent.body().generationConfig.thinkingConfig).toEqual({
      includeThoughts: true,
      thinkingLevel: "low"
    });
    expect(sent.body().thinking).toBeUndefined();
    expect(sent.body(1).generationConfig.thinkingConfig).toEqual({
      includeThoughts: true,
      thinkingBudget: 100
    });
    expect(answer).toMatchObject({ content: text, thinking: { text: "hm" } });
  });
});

describe("Mistral web search", () => {
  const provider = new MistralProvider({ apiKey: "k" });
  const reference = { type: "tool_reference", tool: "web_search", title: "Node.js", url: NODE };
  const usage = {
    prompt_tokens: 10,
    completion_tokens: 5,
    total_tokens: 115,
    connector_tokens: 100,
    connectors: { web_search: 1 }
  };
  const expected = {
    url: NODE,
    title: "Node.js",
    text: "Node 26 is out.",
    startIndex: 0,
    endIndex: 15
  };

  it("sends the conversation to the Conversations API", async () => {
    const sent = stub({
      outputs: [
        { type: "tool.execution", name: "web_search" },
        {
          type: "message.output",
          content: [
            { type: "text", text: "Node 26 is out." },
            reference,
            { type: "text", text: " Try it." }
          ]
        }
      ],
      usage
    });
    const answer = await provider.chat(
      ask("mistral-large-latest", {
        tools: [lookup],
        max_tokens: 50,
        messages: [
          { role: "system", content: "Be brief." },
          { role: "user", content: "Hi" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              { id: "c1", type: "function", function: { name: "lookup", arguments: "{}" } }
            ]
          },
          { role: "tool", tool_call_id: "c1", content: "ok" }
        ]
      })
    );

    expect(sent.url()).toBe("https://api.mistral.ai/v1/conversations");
    expect(sent.body()).toMatchObject({
      instructions: "Be brief.",
      inputs: [
        { type: "message.input", role: "user", content: "Hi" },
        { type: "function.call", tool_call_id: "c1", name: "lookup", arguments: "{}" },
        { type: "function.result", tool_call_id: "c1", result: "ok" }
      ],
      completion_args: { max_tokens: 50 },
      tools: [lookup, { type: "web_search" }],
      store: false
    });
    expect(answer.content).toBe("Node 26 is out. Try it.");
    expect(answer.citations).toEqual([expected]);
    expect(answer.usage).toMatchObject({ input_tokens: 110, web_search_requests: 1 });
  });

  it("streams text, citations and tool calls", async () => {
    stub(
      sse([
        { type: "conversation.response.started" },
        { type: "message.output.delta", content: "Node 26 " },
        { type: "message.output.delta", content: { type: "text", text: "is out." } },
        { type: "message.output.delta", content: reference },
        { type: "function.call.delta", tool_call_id: "c1", name: "lookup", arguments: '{"a"' },
        { type: "function.call.delta", tool_call_id: "c1", name: "lookup", arguments: ":1}" },
        { type: "conversation.response.done", usage }
      ])
    );
    const answer = await collect(provider, ask("mistral-large-latest"));
    expect(answer.text).toBe("Node 26 is out.");
    expect(answer.citations).toEqual([expected]);
    expect(answer.toolCalls[0]).toMatchObject({
      id: "c1",
      function: { name: "lookup", arguments: '{"a":1}' }
    });
  });

  it("lists the pages found, cited or not", async () => {
    const other = "https://endoflife.date/nodejs";
    // As the live API answers: the pages come as JSON text, and nothing in the answer cites them.
    const found = (type: string) => ({
      type,
      name: "web_search",
      info: {
        result: JSON.stringify({
          a1: { url: other, title: "Node.js | endoflife.date", source: "brave" },
          b2: { url: NODE, title: "Node.js", source: "brave" },
          c3: { title: "No address" }
        })
      }
    });
    const pages = [
      { url: other, title: "Node.js | endoflife.date" },
      { url: NODE, title: "Node.js" }
    ];

    stub({
      outputs: [found("tool.execution"), { type: "message.output", content: "Node 26 is out." }],
      usage
    });
    const answer = await provider.chat(ask("mistral-small-2603"));
    expect(answer.webSources).toEqual(pages);
    expect(answer.citations).toBeUndefined();

    stub(
      sse([
        { type: "tool.execution.started", name: "web_search", arguments: "{" },
        found("tool.execution.done"),
        { type: "message.output.delta", content: "Node 26 is out." },
        { type: "message.output.delta", content: reference },
        { type: "conversation.response.done", usage }
      ])
    );
    const chunks = [];
    for await (const chunk of provider.stream(ask("mistral-small-2603"))) chunks.push(chunk);
    expect(chunks.flatMap((chunk) => chunk.webSources ?? [])).toEqual(pages);
    expect(chunks.flatMap((chunk) => chunk.citations ?? [])).toEqual([expected]);
  });

  it("answers without sources when the search result can't be read", async () => {
    for (const info of [undefined, { result: "no results" }, { result: "null" }, { result: "7" }]) {
      stub({
        outputs: [
          { type: "tool.execution", name: "web_search", info },
          { type: "message.output", content: "Hi" }
        ],
        usage
      });
      const answer = await provider.chat(ask("mistral-small-2603"));
      expect(answer.content).toBe("Hi");
      expect(answer.webSources).toBeUndefined();
    }
  });

  it("fails when the stream reports a failure", async () => {
    stub(sse([{ type: "conversation.response.error", code: 500, message: "broken" }]));
    await expect(collect(provider, ask("mistral-large-latest"))).rejects.toThrow("broken");
  });
});

describe("Bedrock web search", () => {
  const provider = new BedrockProvider({ region: "us-east-1", apiKey: "k" });
  const model = "us.amazon.nova-2-lite-v1:0";
  const citation = { location: { web: { url: NODE, domain: "nodejs.org" } } };
  const grounding = {
    toolUse: { toolUseId: "g", name: "nova_grounding", type: "server_tool_use", input: {} }
  };
  const usage = { inputTokens: 1, outputTokens: 1, totalTokens: 2 };

  it("turns on Nova's grounding, and doesn't hand its call to the chat", async () => {
    const sent = stub({
      output: {
        message: {
          content: [
            grounding,
            { text: "Yes. " },
            { citationsContent: { content: [{ text: "Node 26 is out." }], citations: [citation] } }
          ]
        }
      },
      stopReason: "end_turn",
      usage
    });
    const answer = await provider.chat(ask(model, { tools: [lookup] }));
    expect(sent.body().toolConfig.tools[1]).toEqual({ systemTool: { name: "nova_grounding" } });
    expect(answer).toMatchObject({
      content: "Yes. Node 26 is out.",
      citations: [{ url: NODE, text: "Node 26 is out.", startIndex: 5, endIndex: 20 }],
      webSources: [{ url: NODE }],
      usage: { web_search_requests: 1 }
    });
    expect(answer.tool_calls).toBeUndefined();
  });

  it("streams citations with the text they back", async () => {
    const frame = (event: unknown) => {
      const payload = new TextEncoder().encode(JSON.stringify(event));
      const bytes = new Uint8Array(payload.length + 16);
      new DataView(bytes.buffer).setUint32(0, bytes.length);
      bytes.set(payload, 12);
      return bytes;
    };
    const events = [
      { contentBlockStart: { contentBlockIndex: 0, start: grounding } },
      { contentBlockDelta: { contentBlockIndex: 0, delta: { toolUse: { input: "{}" } } } },
      { contentBlockStop: { contentBlockIndex: 0 } },
      { contentBlockDelta: { contentBlockIndex: 1, delta: { text: "Yes. " } } },
      { contentBlockStop: { contentBlockIndex: 1 } },
      { contentBlockDelta: { contentBlockIndex: 2, delta: { citation } } },
      { contentBlockDelta: { contentBlockIndex: 2, delta: { text: "Node 26 is out." } } },
      { contentBlockStop: { contentBlockIndex: 2 } },
      { messageStop: { stopReason: "end_turn" } },
      { metadata: { usage } }
    ];
    stub(
      new Response(
        new ReadableStream({
          start(controller) {
            for (const event of events) controller.enqueue(frame(event));
            controller.close();
          }
        })
      )
    );
    const answer = await collect(provider, ask(model));
    expect(answer.text).toBe("Yes. Node 26 is out.");
    expect(answer.toolCalls).toEqual([]);
    expect(answer.citations).toEqual([
      { url: NODE, text: "Node 26 is out.", startIndex: 5, endIndex: 20 }
    ]);
    expect(answer.usage?.web_search_requests).toBe(1);
  });
});
