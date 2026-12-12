import { vi } from "vitest";

export const QUEUE = "https://queue.fal.run";

type Route = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

/** A fetch mock that answers fal's queue for one request id, after `pending` status checks. */
export function mockFalQueue(options: {
  app: string;
  model?: string;
  result: unknown;
  pending?: number;
  requestId?: string;
  statusExtra?: Record<string, unknown>;
  extra?: Route;
}) {
  const id = options.requestId ?? "req-123";
  const base = `${QUEUE}/${options.app}/requests/${id}`;
  let checks = 0;
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const extra = await options.extra?.(url, init);
    if (extra) return extra;
    if (init.method === "POST" && url === `${QUEUE}/${options.model ?? options.app}`) {
      return json({
        request_id: id,
        status_url: `${base}/status`,
        response_url: base,
        cancel_url: `${base}/cancel`,
        queue_position: 0
      });
    }
    if (url === `${base}/status`) {
      checks++;
      if (checks <= (options.pending ?? 0)) {
        return json({ status: checks === 1 ? "IN_QUEUE" : "IN_PROGRESS", queue_position: 0 }, 202);
      }
      return json({
        status: "COMPLETED",
        response_url: base,
        metrics: { inference_time: 1.5 },
        ...options.statusExtra
      });
    }
    if (url === base && init.method === "GET") return json(options.result);
    if (url === `${base}/cancel`) return json({ status: "OK" });
    return json({ detail: `unexpected ${init.method} ${url}` }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function bodyOf(fetchMock: ReturnType<typeof vi.fn>, index = 0): Record<string, unknown> {
  const init = fetchMock.mock.calls[index]![1] as RequestInit;
  return JSON.parse(init.body as string);
}
