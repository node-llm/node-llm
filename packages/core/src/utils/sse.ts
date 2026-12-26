/**
 * Server-sent events may end lines with CRLF, LF or CR, so an event boundary can be "\r\n\r\n" as
 * well as "\n\n". Streams split events on "\n\n", so line endings are made LF first.
 *
 * A trailing "\r" is kept as it is: its "\n" may arrive in the next read, and turning it into "\n"
 * now would make one line ending into two.
 */
export function normalizeSseBuffer(buffer: string): string {
  const tail = buffer.endsWith("\r") ? "\r" : "";
  const body = tail ? buffer.slice(0, -1) : buffer;
  return body.replace(/\r\n?/g, "\n") + tail;
}

/**
 * The most a stream may send without an event boundary. Events are a few kilobytes; a server or
 * gateway that never ends one would otherwise grow the buffer until the process runs out of memory.
 */
export const MAX_SSE_BUFFER_CHARS = 8 * 1024 * 1024;

/**
 * Adds a read to the unsplit part of the stream, with line endings made LF. Only the new read (and a
 * "\r" left waiting from the last one) is normalized, so a long event costs one pass, not one pass
 * per read. Throws when the stream sends more than MAX_SSE_BUFFER_CHARS without an event boundary.
 */
export function appendSseChunk(
  buffer: string,
  chunk: string,
  maxChars: number = MAX_SSE_BUFFER_CHARS
): string {
  const waiting = buffer.endsWith("\r");
  const kept = waiting ? buffer.slice(0, -1) : buffer;
  const next = kept + normalizeSseBuffer((waiting ? "\r" : "") + chunk);
  if (next.length > maxChars) {
    throw new Error(
      `The stream sent more than ${maxChars} characters without an event boundary, so it was stopped`
    );
  }
  return next;
}

/**
 * Reads a server-sent event stream: each event's data, with its name when it has one. Reading
 * stops at a `[DONE]` event or the end of the stream.
 */
export async function* readSse(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<{ event?: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (value) buffer = appendSseChunk(buffer, decoder.decode(value, { stream: true }));
    // The last event may end with the stream, not a blank line.
    if (done) buffer = normalizeSseBuffer(buffer + "\n") + "\n\n";

    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";
    for (const text of events) {
      let event: string | undefined;
      const data: string[] = [];
      for (const line of text.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (data.length === 0) continue;
      const joined = data.join("\n").trim();
      if (joined === "[DONE]") return;
      yield { event, data: joined };
    }
    if (done) return;
  }
}

/**
 * Reads the JSON events of a stream, leaving out any that is not JSON. Gemini and servers like it
 * may send one event per line with no blank line between, so an event that is not JSON as a whole
 * is read line by line.
 */
export async function* readJsonEvents<T = any>(
  body: ReadableStream<Uint8Array>
): AsyncGenerator<T> {
  for await (const { data } of readSse(body)) {
    const whole = parseJson<T>(data);
    if (whole !== undefined) {
      yield whole;
      continue;
    }
    for (const line of data.split("\n")) {
      if (line.trim() === "[DONE]") return;
      const event = parseJson<T>(line);
      if (event !== undefined) yield event;
    }
  }
}

function parseJson<T>(text: string): T | undefined {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : undefined;
  } catch {
    return undefined;
  }
}
