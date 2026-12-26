import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";
import "dotenv/config";

async function main() {
  const llm = createLLM({
    provider: "openai",
    openaiApiKey: process.env.OPENAI_API_KEY
  });

  // OpenAI doesn't return the text of a model's reasoning here, only how many
  // tokens it took, in the usage.
  const model = "gpt-6.2-sol";
  const chat = llm.chat(model);

  console.log(`--- Reasoning with ${model} ---`);
  const response = await chat.ask(
    "Explain the logic puzzle: if every A is a B, and some B are C, is every A a C?"
  );

  console.log("\x1b[32m[ANSWER]\x1b[0m");
  console.log(response.content);
  console.log("---------------------------------");

  // Show reasoning tokens in usage
  console.log("\x1b[34m[USAGE METADATA]\x1b[0m");
  console.log(`Input Tokens: ${response.usage.input_tokens}`);
  console.log(`Output Tokens: ${response.usage.output_tokens}`);

  // Note: OpenAI includes reasoning tokens inside output_tokens, but some versions
  // might provide a specific reasoning_tokens field in the raw response.
  // NodeLLM tracks this if the provider reports it.
  if (response.usage.reasoning_tokens) {
    console.log(`Reasoning Tokens: ${response.usage.reasoning_tokens}`);
  }

  console.log(`Estimated Cost: $${response.usage.cost}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
