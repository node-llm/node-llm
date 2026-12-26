import { logger } from "../../utils/logger.js";

/** One message of an AWS event stream: what its headers name it, and its JSON payload */
export interface EventStreamMessage {
  headers: Record<string, string>;
  payload: Record<string, any>;
}

/** Prelude (total length, headers length and their checksum), before the headers */
const PRELUDE_BYTES = 12;
/** The prelude and the checksum at the end */
const FRAME_BYTES = 16;
/** AWS allows 24 MB of payload and 128 kB of headers. */
const MAX_MESSAGE_BYTES = 24 * 1024 * 1024 + 128 * 1024 + FRAME_BYTES;

/** Reads AWS's binary event stream, which Bedrock streams its answers in. */
export async function* readEventStream(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<EventStreamMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = new Uint8Array(0);

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;

      const joined = new Uint8Array(buffer.length + value.length);
      joined.set(buffer);
      joined.set(value, buffer.length);
      buffer = joined;

      while (buffer.length >= PRELUDE_BYTES) {
        const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.length);
        const totalLength = view.getUint32(0);
        const headersLength = view.getUint32(4);
        if (totalLength > MAX_MESSAGE_BYTES || headersLength + FRAME_BYTES > totalLength) {
          throw new Error(
            `Bedrock sent a stream message with impossible lengths (${totalLength} bytes, ${headersLength} of headers)`
          );
        }
        if (buffer.length < totalLength) break;

        const payloadStart = PRELUDE_BYTES + headersLength;
        const headers = readHeaders(buffer.subarray(PRELUDE_BYTES, payloadStart), decoder);
        const text = decoder.decode(buffer.subarray(payloadStart, totalLength - 4));
        buffer = buffer.slice(totalLength);

        let payload: Record<string, any> = {};
        try {
          if (text) payload = JSON.parse(text);
        } catch (error) {
          logger.debug("Failed to parse Bedrock event payload", { text, error });
          // An error is still one when its details can't be read.
          if ((headers[":message-type"] ?? "event") === "event") continue;
        }
        yield { headers, payload };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/** Bytes of the value types with a fixed size; the others start with a two-byte length */
const FIXED_SIZES: Record<number, number> = { 0: 0, 1: 0, 2: 1, 3: 2, 4: 4, 5: 8, 8: 8, 9: 16 };
const STRING_TYPE = 7;

/** The text headers. Every name Bedrock gives a message is one. */
function readHeaders(bytes: Uint8Array, decoder: TextDecoder): Record<string, string> {
  const headers: Record<string, string> = {};
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 0;
  while (at < bytes.length) {
    const nameEnd = at + 1 + view.getUint8(at);
    const name = decoder.decode(bytes.subarray(at + 1, nameEnd));
    const type = view.getUint8(nameEnd);
    at = nameEnd + 1;
    const fixed = FIXED_SIZES[type];
    if (fixed !== undefined) {
      at += fixed;
      continue;
    }
    const length = view.getUint16(at);
    at += 2;
    if (type === STRING_TYPE) headers[name] = decoder.decode(bytes.subarray(at, at + length));
    at += length;
  }
  return headers;
}
