import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "openai",
    openaiApiKey: process.env.OPENAI_API_KEY
  });
  // 1. Behavior Tuning with System Prompts
  console.log("--- System Instructions ---");
  const chat = llm
    .chat("gpt-6-luna")
    .withInstructions("You are a strictly professional assistant. Keep answers under 20 words.");

  const response1 = await chat.ask("What is the meaning of life?");
  console.log(`Assistant: ${response1.content}`);

  // 2. The same question, with other instructions
  // (OpenAI's reasoning models take no temperature, so tone comes from the instructions.)
  console.log("\n--- Plain vs Playful ---");

  const plain = llm.chat("gpt-6-luna").withInstructions("Be plain and literal.");
  const playful = llm.chat("gpt-6-luna").withInstructions("Be playful and surprising.");

  console.log("Plain:");
  console.log((await plain.ask("Suggest a name for a new coffee shop.")).content);

  console.log("\nPlayful:");
  console.log((await playful.ask("Suggest a name for a new coffee shop.")).content);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
