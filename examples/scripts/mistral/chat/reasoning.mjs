import "dotenv/config";
import { NodeLLM } from "../../../../packages/core/dist/index.js";

async function main() {
  // Use longer timeout for reasoning models - they take more time to think
  const llm = NodeLLM.withProvider("mistral", { requestTimeout: 120000 });

  // Example 1: Math reasoning
  console.log("=== Example 1: Math Reasoning (mistral-medium-latest) ===");
  const mathResponse = await llm.chat("mistral-medium-latest").ask(
    "What is the sum of the first 100 prime numbers? Show your reasoning."
  );

  console.log("\n--- Response ---");
  console.log(mathResponse.content);

  const reasoning = mathResponse.thinking?.text;
  if (reasoning) {
    console.log("\n--- Reasoning Trace ---");
    console.log(reasoning);
  }

  // Example 2: Logic puzzle
  console.log("\n\n=== Example 2: Logic Puzzle (mistral-medium-latest) ===");
  const logicResponse = await llm.chat("mistral-medium-latest").ask(`
    Three friends - Alice, Bob, and Carol - each have a different pet: a cat, a dog, and a fish.
    - Alice doesn't have the fish.
    - Bob doesn't have the cat.
    - The person with the dog is not Carol.
    Who has which pet?
  `);

  console.log("\n--- Response ---");
  console.log(logicResponse.content);

  const logicReasoning = logicResponse.thinking?.text;
  if (logicReasoning) {
    console.log("\n--- Reasoning Trace (truncated) ---");
    console.log(logicReasoning.slice(0, 500) + "...");
  }

  // Example 3: Coding problem
  console.log("\n\n=== Example 3: Algorithm Design ===");
  const codingResponse = await llm.chat("mistral-medium-latest").ask(
    "Design an efficient algorithm to find the longest palindromic substring in a given string. Explain the time and space complexity."
  );

  console.log("\n--- Response ---");
  console.log(codingResponse.content);

  const codingReasoning = codingResponse.thinking?.text;
  if (codingReasoning) {
    console.log("\n--- Reasoning Trace (truncated) ---");
    console.log(codingReasoning.slice(0, 500) + "...");
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
