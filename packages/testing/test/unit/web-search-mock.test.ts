import { afterEach, expect, it } from "vitest";
import { createLLM } from "@node-llm/core";
import { mockLLM } from "../../src/index.js";

const mocker = mockLLM();
afterEach(() => mocker.clear());

it("mocks what a web search answer cites", async () => {
  const url = "https://nodejs.org/en";
  mocker.chat(/node/i).respond({
    content: "Node 26 is out.",
    citations: [{ url, text: "Node 26", startIndex: 0, endIndex: 7 }],
    webSources: [{ url }]
  });
  const answer = await createLLM({ provider: "openai", openaiApiKey: "k" })
    .chat("gpt-5-mini")
    .withWebSearch()
    .ask("What is new in Node?");
  expect(answer.citations?.[0]?.url).toBe(url);
  expect(answer.webSources).toEqual([{ url }]);
});
