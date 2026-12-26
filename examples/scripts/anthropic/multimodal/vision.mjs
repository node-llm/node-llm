import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "anthropic",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY
  });
  const chat = llm.chat("claude-haiku-5-5");

  console.log("Analyzing image...");

  // A small 1x1 transparent GIF base64
  const base64Image = "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

  try {
    const response = await chat.ask([
      { type: "text", text: "What is in this image?" },
      { type: "image_url", image_url: { url: `data:image/gif;base64,${base64Image}` } }
    ]);

    console.log("Response:", response.content);
  } catch (error) {
    console.error("Error:", error);
  }
}

main();
