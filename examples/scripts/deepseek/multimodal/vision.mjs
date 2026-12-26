import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "deepseek",
    deepseekApiKey: process.env.DEEPSEEK_API_KEY
  });
  const chat = llm.chat("deepseek-flash");

  const response = await chat.ask("What is in this image?", {
    images: [
      "https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png"
    ]
  });
  console.log(response.content);
}

main().catch(e => { console.error(e); process.exit(1); });
