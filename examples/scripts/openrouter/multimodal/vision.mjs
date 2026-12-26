import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "openrouter",
    openrouterApiKey: process.env.OPENROUTER_API_KEY
  });
  const chat = llm.chat("openai/gpt-6-luna");

  console.log("--- Vision Request ---");
  const response = await chat.ask("What's in this image?", {
    files: [
      "https://upload.wikimedia.org/wikipedia/commons/thumb/d/dd/Gfp-wisconsin-madison-the-nature-boardwalk.jpg/2560px-Gfp-wisconsin-madison-the-nature-boardwalk.jpg"
    ]
  });

  console.log(response.content);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
