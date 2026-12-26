import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "deepseek",
    deepseekApiKey: process.env.DEEPSEEK_API_KEY
  });
  // 1. Behavior Tuning with System Prompts
  console.log("--- System Instructions ---");
  const chat = llm
    .chat("deepseek-flash")
    .withInstructions("You are a strictly professional assistant. Keep answers under 20 words.");

  const response1 = await chat.ask("What is the meaning of life?");
  console.log(`Assistant: ${response1.content}`);

  // 2. Creativity Control with Temperature
  console.log("\n--- Creative vs Deterministic ---");

  const factual = llm.chat("deepseek-flash").withTemperature(0.1);
  const creative = llm.chat("deepseek-flash").withTemperature(0.9);

  console.log("Factual (Temp 0.1):");
  console.log((await factual.ask("Suggest a Name for a new Coffee Shop.")).content);

  console.log("\nCreative (Temp 0.9):");
  console.log((await creative.ask("Suggest a Name for a new Coffee Shop.")).content);
}

main().catch(e => { console.error(e); process.exit(1); });
