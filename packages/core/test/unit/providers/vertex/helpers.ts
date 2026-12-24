import { generateKeyPairSync } from "node:crypto";
import { vi } from "vitest";

export const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" }
});

export const KEY = {
  type: "service_account",
  project_id: "shop-project",
  private_key_id: "key-1",
  private_key: privateKey,
  client_email: "renderer@shop-project.iam.gserviceaccount.com",
  token_uri: "https://evil.example.com/token"
};

export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GLOBAL = "https://aiplatform.googleapis.com";
export const REGIONAL = "https://us-central1-aiplatform.googleapis.com";

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });
}

type Route = (url: string, init: RequestInit) => Response | Promise<Response> | undefined;

/** A fetch mock: Google's token endpoint answers with a token; `route` answers the rest. */
export function mockGoogle(route: Route) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    if (url === TOKEN_URL) return json({ access_token: "ya29.token", expires_in: 3600 });
    const answer = await route(url, init);
    return answer ?? json({ error: { message: `unexpected ${init.method} ${url}` } }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

export function callsTo(fetchMock: ReturnType<typeof vi.fn>, match: string) {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes(match));
}

export function bodyOf(call: unknown[]): Record<string, any> {
  return JSON.parse(String((call[1] as RequestInit).body));
}
