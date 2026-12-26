import "dotenv/config";
import { createLLM, NodeLLM, Tool, z } from "../../../../packages/core/dist/index.js";

async function main() {
  const llm = createLLM({
    provider: "anthropic",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY
  });
  const chat = llm.chat("claude-haiku-5-5");

  // --- Example 1: Using Zod (Recommended) ---
  const bookSchema = z.object({
    title: z.string(),
    author: z.string(),
    chapters: z.array(
      z.object({
        number: z.number(),
        title: z.string()
      })
    ),
    summary: z.string()
  });

  console.log("--- Structured Output (Zod) ---");
  const response = await chat
    .withSchema(bookSchema)
    .ask("Generate a concept for a short sci-fi book.");

  console.log("Parsed Book Title:", response.data.title);
  console.log("JSON:", JSON.stringify(response.data, null, 2));

  // --- Example 2: Using Manual JSON Schema ---
  const manualSchema = {
    type: "object",
    properties: {
      hero_name: { type: "string" },
      superpower: { type: "string" },
      origin_story: { type: "string" }
    },
    required: ["hero_name", "superpower", "origin_story"]
  };

  console.log("\n--- Structured Output (Manual JSON Schema) ---");
  const response2 = await chat.withSchema(manualSchema).ask("Generate a superhero character.");

  console.log("Parsed Hero Name:", response2.data.hero_name);
  console.log("JSON:", JSON.stringify(response2.data, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
