import { createVerify } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VertexAuth } from "../../../../src/providers/vertex/Auth.js";
import { AuthenticationError, ConfigurationError } from "../../../../src/errors/index.js";
import { KEY, TOKEN_URL, json, publicKey } from "./helpers.js";

function mockTokenEndpoint(
  answer: () => Response = () => json({ access_token: "ya29.a", expires_in: 3600 })
) {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => answer());
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function assertionOf(init: RequestInit): string {
  return new URLSearchParams(String(init.body)).get("assertion")!;
}

describe("VertexAuth", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("signs an RS256 JWT for the cloud-platform scope and exchanges it at Google's token URL", async () => {
    const fetchMock = mockTokenEndpoint();
    const auth = new VertexAuth(KEY);

    await expect(auth.accessToken()).resolves.toBe("ya29.a");

    const [url, init] = fetchMock.mock.calls[0]!;
    // The key file's token_uri is not trusted: the JWT goes only to Google.
    expect(url).toBe(TOKEN_URL);
    const form = new URLSearchParams(String(init!.body));
    expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");

    const [header, claims, signature] = assertionOf(init!).split(".");
    expect(JSON.parse(Buffer.from(header!, "base64url").toString())).toEqual({
      alg: "RS256",
      typ: "JWT",
      kid: "key-1"
    });
    const payload = JSON.parse(Buffer.from(claims!, "base64url").toString());
    expect(payload).toMatchObject({
      iss: KEY.client_email,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      aud: TOKEN_URL
    });
    expect(payload.exp - payload.iat).toBe(3600);
    const valid = createVerify("RSA-SHA256")
      .update(`${header}.${claims}`)
      .verify(publicKey, signature!, "base64url");
    expect(valid).toBe(true);
  });

  it("caches the token until five minutes before it expires", async () => {
    const fetchMock = mockTokenEndpoint();
    let now = 1_000_000;
    const auth = new VertexAuth(KEY, { now: () => now });

    await auth.accessToken();
    now += 54 * 60 * 1000;
    await auth.accessToken();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now += 2 * 60 * 1000;
    await auth.accessToken();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shares one sign-in between requests that arrive together", async () => {
    const fetchMock = mockTokenEndpoint();
    const auth = new VertexAuth(KEY);
    await Promise.all([auth.accessToken(), auth.accessToken(), auth.accessToken()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reads the key from a file path or JSON text", async () => {
    mockTokenEndpoint();
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "vertex-")), "key.json");
    fs.writeFileSync(file, JSON.stringify(KEY));

    expect(new VertexAuth(file).projectId).toBe("shop-project");
    expect(new VertexAuth(JSON.stringify(KEY)).projectId).toBe("shop-project");
  });

  it("refuses an incomplete key", () => {
    expect(() => new VertexAuth({ ...KEY, private_key: "" })).toThrow(ConfigurationError);
    expect(() => new VertexAuth("{ not json")).toThrow(ConfigurationError);
    expect(() => new VertexAuth("/no/such/key.json")).toThrow(/Could not read/);
  });

  it("does not put the key in a signing error", async () => {
    mockTokenEndpoint();
    const auth = new VertexAuth({ ...KEY, private_key: "not-a-pem-secretstuff" });
    const error = await auth.accessToken().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConfigurationError);
    expect(String(error)).not.toContain("secretstuff");
  });

  it("throws AuthenticationError when Google refuses the key", async () => {
    mockTokenEndpoint(() =>
      json({ error: "invalid_grant", error_description: "Invalid JWT Signature." }, 400)
    );
    const error = await new VertexAuth(KEY).accessToken().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthenticationError);
    expect((error as Error).message).toContain("Invalid JWT Signature.");
    expect(JSON.stringify((error as AuthenticationError).body)).not.toContain("BEGIN");
  });

  it("uses an access token or token function as given", async () => {
    const fetchMock = mockTokenEndpoint();
    await expect(new VertexAuth({ accessToken: "given" }).accessToken()).resolves.toBe("given");
    await expect(new VertexAuth({ accessToken: async () => "fresh" }).accessToken()).resolves.toBe(
      "fresh"
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
