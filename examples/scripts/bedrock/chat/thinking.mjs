import "dotenv/config";
import { createLLM } from "../../../../packages/core/dist/index.js";

/**
 * Bedrock Extended Thinking Example
 * 
 * Shows a Claude model's reasoning on Bedrock, with .withThinking().
 */
async function main() {
  const llm = createLLM({
    provider: "bedrock",
    bedrockRegion: process.env.AWS_REGION || "us-east-1",
  });

  const modelId = "us.anthropic.claude-haiku-4-5-20251001-v1:0";

  console.log(`--- Requesting with Extended Thinking (${modelId}) ---`);
  console.log("(Note: This requires model access in your AWS Bedrock console)\n");
  
  try {
    const response = await llm.chat(modelId)
      .withThinking({ budget: 1024 }) // a budget in tokens
      .ask("Research and explain the mathematical relationship between prime number distribution and the Riemann Hypothesis.");

    console.log("--- Thinking Process ---");
    console.log(response.thinking?.text || "No reasoning returned or model doesn't support the requested thinking parameters.");
    
    console.log("\n--- Final Answer ---");
    console.log(response.content);
    
    console.log("\nUsage:", response.usage);
  } catch (error) {
    if (error.message.includes("UnrecognizedClientException") || error.message.includes("AccessDenied")) {
      console.log("\n[Note] This example failed due to credentials or model access. This is expected if the model is not enabled in your region.");
    } else {
      console.error("Error:", error.message);
    }
  }
}

main().catch(e => { console.error(e); process.exit(1); });
