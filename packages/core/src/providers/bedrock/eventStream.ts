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
  const empty = new Uint8Array(0);
  let pending = empty;
  let used = 0;

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;

      // Read complete frames in place. Only a frame spanning reads needs an assembly buffer.
      let bytes = value;
      if (used) {
        const needed = used + value.length;
        if (needed > pending.length) {
          const next = new Uint8Array(Math.max(needed, 2 * used));
          next.set(pending.subarray(0, used));
          pending = next;
        }
        pending.set(value, used);
        bytes = pending.subarray(0, needed);
      }

      let offset = 0;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      while (bytes.length - offset >= PRELUDE_BYTES) {
        const totalLength = view.getUint32(offset);
        const headersLength = view.getUint32(offset + 4);
        if (totalLength > MAX_MESSAGE_BYTES || headersLength + FRAME_BYTES > totalLength) {
          throw new Error(
            `Bedrock sent a stream message with impossible lengths (${totalLength} bytes, ${headersLength} of headers)`
          );
        }
        if (bytes.length - offset < totalLength) break;

        const headersStart = offset + PRELUDE_BYTES;
        const payloadStart = headersStart + headersLength;
        const headers = readHeaders(bytes.subarray(headersStart, payloadStart), decoder);
        offset += totalLength;
        const text = decoder.decode(bytes.subarray(payloadStart, offset - 4));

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

      // Copy only a new frame's unfinished tail. Further reads append to it rather than
      // copying it again, and a completed large frame need not stay allocated.
      if (offset || !used) {
        pending = offset < bytes.length ? new Uint8Array(bytes.subarray(offset)) : empty;
      }
      used = bytes.length - offset;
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
