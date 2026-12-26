import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";
import "dotenv/config";

async function main() {
  const llm = createLLM({
    provider: "deepseek",
    deepseekApiKey: process.env.DEEPSEEK_API_KEY
  });
  const chat = llm.chat("deepseek-v4-pro");

  console.log("--- Reasoning (Non-Streaming) ---");
  const response = await chat.ask(
    "What is heavier: 1kg of feathers or 1kg of lead? Explain your reasoning."
  );

  if (response.thinking?.text) {
    console.log("\x1b[33m[REASONING]\x1b[0m");
    console.log(response.thinking?.text);
    console.log("\x1b[33m--- end of reasoning ---\x1b[0m\n");
  }

  console.log("\x1b[32m[ANSWER]\x1b[0m");
  console.log(response.content);
  console.log("---------------------------------\n");

  console.log("--- Reasoning (Streaming) ---");
  let fullReasoning = "";
  let fullContent = "";

  for await (const chunk of chat.stream(
    "If I have 3 oranges and eat 1, how many do I have left?"
  )) {
    if (chunk.thinking?.text) {
      process.stdout.write(`\x1b[33m${chunk.thinking.text}\x1b[0m`);
      fullReasoning += chunk.thinking.text;
    }
    if (chunk.content) {
      if (fullReasoning && !fullContent) {
        process.stdout.write("\n\n\x1b[32m[ANSWER]\x1b[0m\n");
      }
      process.stdout.write(chunk.content);
      fullContent += chunk.content;
    }
  }
  console.log("\n-----------------------------");
}

main().catch(e => { console.error(e); process.exit(1); });
