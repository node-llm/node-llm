import "dotenv/config";
import { NodeLLM, z } from "../../../../packages/core/dist/index.js";

// PREREQUISITE:
// Ensure you have Ollama running and reachable, then pull the model:
//   ollama pull llama3.2
//
// Structured output works on Ollama, so this example needs no API key.
// Set OLLAMA_API_BASE when Ollama is not on http://localhost:11434/v1
// (for example OLLAMA_API_BASE=http://192.168.1.10:11434/v1).

async function main() {
  const llm = NodeLLM.withProvider("ollama");
  const chat = llm.chat("llama3.2");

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

  console.log("🦙 Running Ollama Structured Output Example");

  try {
    const response = await chat
      .withSchema(bookSchema)
      .ask("Generate a concept for a short sci-fi book.");

    console.log("Parsed Book Title:", response.data.title);
    console.log("JSON:", JSON.stringify(response.data, null, 2));
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") {
      console.error(
        "❌ Link Error: Could not connect to Ollama at http://localhost:11434"
      );
    } else {
      console.error("❌ Error:", error.message);
      console.error("Hint: Did you run 'ollama pull llama3.2'?");
    }
  }
}

main();
