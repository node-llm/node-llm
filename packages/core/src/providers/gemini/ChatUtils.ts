import { Message } from "../../chat/Message.js";
import { GeminiContent, GeminiPart } from "./types.js";
import { searchedParts } from "./Grounding.js";
import { BinaryUtils } from "../../utils/Binary.js";

export class GeminiChatUtils {
  static async convertMessages(
    messages: Message[],
    webSearch = false
  ): Promise<{ contents: GeminiContent[]; systemInstructionParts: GeminiPart[] }> {
    const contents: GeminiContent[] = [];
    const systemInstructionParts: GeminiPart[] = [];
    // The ids of the calls in a searched turn, which their results must name.
    let calls: { id?: string; name: string }[] = [];

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (!msg) continue;

      if (msg.role === "system" || msg.role === "developer") {
        if (msg.content) {
          systemInstructionParts.push({ text: String(msg.content) });
        }
      } else if (msg.role === "tool") {
        const parts: GeminiPart[] = [];
        let j = i;
        while (j < messages.length) {
          const toolMsg = messages[j];
          if (!toolMsg || toolMsg.role !== "tool") break;

          const name = toolMsg.tool_call_id || "unknown";
          const answered = calls.findIndex((call) => call.name === name);
          const id = answered < 0 ? undefined : calls.splice(answered, 1)[0]!.id;
          parts.push({
            functionResponse: {
              ...(id && { id }),
              name,
              response: { result: toolMsg.content }
            }
          });
          j++;
        }
        contents.push({ role: "user", parts });
        i = j - 1;
      } else if (msg.role === "user" || msg.role === "assistant") {
        const parts: GeminiPart[] = [];
        const role = msg.role === "assistant" ? "model" : "user";

        const searched =
          webSearch && msg.role === "assistant"
            ? searchedParts(msg.tool_calls, String(msg.content || ""))
            : undefined;
        calls = searched?.flatMap((part) => part.functionCall ?? []) ?? [];
        if (searched) {
          contents.push({ role, parts: searched });
          continue;
        }

        if (msg.content && (typeof msg.content === "string" || msg.content instanceof String)) {
          parts.push({ text: String(msg.content) });
        } else if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part.type === "text") {
              parts.push({ text: part.text });
            } else if (part.type === "image_url") {
              const binary = await BinaryUtils.toBase64(part.image_url.url);
              if (binary) {
                parts.push({
                  inlineData: {
                    mimeType: binary.mimeType,
                    data: binary.data
                  }
                });
              }
            } else if (part.type === "input_audio") {
              parts.push({
                inlineData: {
                  mimeType: `audio/${part.input_audio.format}`,
                  data: part.input_audio.data
                }
              });
            } else if (part.type === "video_url") {
              const binary = await BinaryUtils.toBase64(part.video_url.url);
              if (binary) {
                parts.push({
                  inlineData: {
                    mimeType: binary.mimeType,
                    data: binary.data
                  }
                });
              }
            }
          }
        }

        if (msg.role === "assistant" && msg.tool_calls) {
          for (const call of msg.tool_calls) {
            parts.push({
              functionCall: {
                name: call.function.name,
                args: JSON.parse(call.function.arguments || "{}")
              },
              ...(call.thought_signature && { thoughtSignature: call.thought_signature })
            });
          }
        }

        if (parts.length > 0) {
          contents.push({ role, parts });
        }
      }
    }

    return { contents, systemInstructionParts };
  }
}
