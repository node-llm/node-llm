import { NodeLLM } from "../../../../packages/core/dist/index.js";
import "dotenv/config";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Gemini Inline Image Support ("Nano Banana")
 * 
 * Shows that a Gemini image model's pictures come back as attachments in a chat.
 */

async function main() {
  const model = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-3";
  
  const llm = NodeLLM.withProvider("gemini", {
    geminiApiKey: process.env.GEMINI_API_KEY
  });

  const chat = llm.chat(model);

  try {
    console.log(`🎨 Requesting image from ${model}...`);
    const reply = await chat.ask("Sketch a Nano Banana wearing aviators. Return the image inline.");

    if (reply.attachments && reply.attachments.length > 0) {
      const image = reply.attachments[0];
      const filename = "nano-banana.png";
      const filepath = path.resolve(__dirname, filename);
      
      fs.writeFileSync(filepath, Buffer.from(image.data, "base64"));
      
      console.log(`✅ Success! Attachment found.`);
      console.log(`MimeType: ${image.mimeType}`);
      console.log(`Saved to: ${filepath}`);
    } else {
      console.log("⚠️ No inline attachments found in the response.");
      console.log("Content received:", reply.content);
    }

  } catch (error) {
    console.error("❌ Gemini Image Fetch failed:", error.message);
  }
}

main();
