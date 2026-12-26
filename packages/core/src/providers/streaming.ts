import type { ToolCall } from "../chat/Tool.js";

interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string | Record<string, unknown> };
}

/**
 * Puts together the tool calls an OpenAI-style stream sends in pieces. Servers differ in how they
 * number them: some leave the index out, and some give every whole call the same one.
 */
export class StreamedToolCalls {
  private readonly calls: Array<{ id: string; name: string; arguments: string }> = [];
  private readonly byIndex = new Map<number, number>();

  add(deltas: ToolCallDelta[]): void {
    for (const delta of deltas) {
      const call = this.callFor(delta);
      if (delta.id) call.id = delta.id;
      // Some servers repeat the whole name with every piece.
      const name = delta.function?.name;
      if (name && name !== call.name) call.name += name;
      const args = delta.function?.arguments;
      if (args) call.arguments += typeof args === "string" ? args : JSON.stringify(args);
    }
  }

  /** The calls so far. A call without arguments gets `{}`, which is what tools read. */
  get result(): ToolCall[] {
    return this.calls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments.trim() ? call.arguments : "{}" }
    }));
  }

  private callFor(delta: ToolCallDelta) {
    const position =
      delta.index === undefined || delta.index === null
        ? this.calls.length - 1
        : this.byIndex.get(delta.index);
    const known = position === undefined ? undefined : this.calls[position];
    if (known && !startsAnother(known, delta)) return known;

    const call = { id: "", name: "", arguments: "" };
    this.calls.push(call);
    if (typeof delta.index === "number") this.byIndex.set(delta.index, this.calls.length - 1);
    return call;
  }
}

/** Whether a piece begins a new call although it is numbered like one that is already whole. */
function startsAnother(known: { id: string; arguments: string }, delta: ToolCallDelta): boolean {
  if (!delta.id || !known.id || delta.id === known.id || !delta.function?.name) return false;
  return isJson(known.arguments);
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** The HTTP status an error would have had, by the type or code providers name it with */
const STATUS_BY_NAME: Record<string, number> = {
  invalid_request_error: 400,
  context_length_exceeded: 400,
  authentication_error: 401,
  billing_error: 402,
  permission_error: 403,
  not_found_error: 404,
  request_too_large: 413,
  insufficient_quota: 429,
  rate_limit_error: 429,
  rate_limit_exceeded: 429,
  api_error: 500,
  server_error: 500,
  internal_server_error: 500,
  overloaded_error: 529
};

/**
 * A response standing in for an error a stream reported after it had started with a 200, so the
 * provider's own error handler can turn it into the same error the request would have failed with.
 * An error that says nothing about its kind keeps the stream's status.
 */
export function streamErrorResponse(error: unknown, status: number | undefined): Response {
  const detail = (
    error && typeof error === "object" ? { ...error } : { message: String(error) }
  ) as { message?: unknown; code?: unknown; type?: unknown };
  detail.message ||= "Stream error";

  const code = Number(detail.code);
  const known =
    code >= 400 && code <= 599
      ? code
      : (STATUS_BY_NAME[String(detail.type)] ?? STATUS_BY_NAME[String(detail.code)]);
  return new Response(JSON.stringify({ error: detail }), { status: known ?? status ?? 200 });
}
