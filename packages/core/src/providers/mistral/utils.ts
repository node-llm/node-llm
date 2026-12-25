import { Message } from "../../chat/Message.js";

/**
 * Mistral refuses a user message right after tool results ("Unexpected role 'user' after role
 * 'tool'"), as when a queued message joins a round. A short assistant message goes between them.
 */
export function answerToolResults(messages: Message[]): Message[] {
  return messages.flatMap((message, index) =>
    message.role === "user" && messages[index - 1]?.role === "tool"
      ? [{ role: "assistant", content: "Noted." } as Message, message]
      : [message]
  );
}
