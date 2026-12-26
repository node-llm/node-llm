import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "gemini",
    geminiApiKey: process.env.GEMINI_API_KEY
  });
  // 1. Behavior Tuning with System Prompts
  console.log("--- System Instructions ---");
  const chat = llm
    .chat("gemini-flash-latest")
    .withInstructions("You are a poetic assistant. Reply in rhymes.");

  const response1 = await chat.ask("Hello!");
  console.log(`Assistant: ${response1.content}`);

  // 2. Creativity Control with Temperature
  console.log("\n--- Creative vs Deterministic ---");
  const factual = llm.chat("gemini-flash-latest").withTemperature(0.1);
  console.log("Factual (Temp 0.1):");
  console.log((await factual.ask("What is the capital of France?")).content);
}

main().catch(e => { console.error(e); process.exit(1); });
