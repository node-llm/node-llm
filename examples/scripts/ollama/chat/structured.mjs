import "dotenv/config";
import { createLLM } from "../../../../packages/core/dist/index.js";
import { z } from "zod";

// PREREQUISITE:
// Ensure you have Ollama running and reachable.
// And have pulled the model: `ollama pull llama3.2`

// OLLAMA_API_BASE overrides the default http://localhost:11434/v1
const baseUrl = process.env.OLLAMA_API_BASE || "http://localhost:11434/v1";

async function main() {
  const llm = createLLM({
    provider: "ollama",
    ollamaApiBase: baseUrl,
  });
  // The model registry has no Ollama entries, so skip the capability check:
  // the schema travels through the OpenAI-compatible `response_format` field.
  const chat = llm.chat("llama3.2", { assumeModelExists: true });

  console.log("🦙 Running Ollama Structured Output Example");

  // --- Structured Output (Zod) ---
  // The provider sends the schema through the OpenAI-compatible `response_format`
  // field, and the reply is validated against it here.
  const recipeSchema = z.object({
    name: z.string(),
    servings: z.number(),
    ingredients: z.array(z.string()),
  });

  console.log("--- Structured Output (Zod) ---");
  const response = await chat
    .withSchema(recipeSchema)
    .ask(
      "Invent a simple recipe for tomato soup. Give it a name, a serving count and an ingredient list."
    );

  console.log("Parsed Recipe:", JSON.stringify(response.data, null, 2));
}

main().catch((error) => {
  if (error.cause?.code === "ECONNREFUSED") {
    console.error(`❌ Link Error: Could not connect to Ollama at ${baseUrl}`);
  } else {
    console.error("❌ Error:", error.message);
    console.error("Hint: Did you run 'ollama pull llama3.2'?");
  }
  process.exit(1);
});
