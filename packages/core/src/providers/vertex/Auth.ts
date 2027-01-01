import { createSign } from "node:crypto";
import fs from "node:fs";
import { AuthenticationError, ConfigurationError } from "../../errors/index.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { logger } from "../../utils/logger.js";
import { MediaRetryOptions, withMediaRetry } from "../../media/MediaRetry.js";
import { handleGeminiError } from "../gemini/Errors.js";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const CLOUD_PLATFORM_SCOPE = "https://www.googleapis.com/auth/cloud-platform";

/** The fields of a Google service-account JSON key that sign-in needs. */
export interface ServiceAccountKey {
  type?: string;
  project_id?: string;
  private_key_id?: string;
  private_key: string;
  client_email: string;
  token_uri?: string;
}

/**
 * How to sign in to Vertex AI:
 * - a service-account key: its JSON text, the parsed object, or a path to the key file;
 * - an OAuth access token, or a function that returns one (for example from google-auth-library);
 * - a Google Cloud API key, such as one bound to a service account. It needs `project`.
 */
export type VertexCredentials =
  | string
  | ServiceAccountKey
  | { accessToken: string | (() => Promise<string> | string) }
  | { apiKey: string };

/** Refresh this long before the token expires. */
const REFRESH_MARGIN_MS = 5 * 60 * 1000;
const TOKEN_LIFETIME_S = 3600;

/**
 * Signs in to Google Cloud as a service account: a JWT signed with the key (RS256) is exchanged
 * for an access token at Google's token endpoint. The token is cached until shortly before it
 * expires. Keys and tokens are never logged.
 */
export class VertexAuth {
  private readonly key?: ServiceAccountKey;
  private readonly tokenSource?: () => Promise<string> | string;
  private readonly apiKey?: string;
  private cached?: { token: string; expiresAt: number };
  private pending?: Promise<string>;

  constructor(
    credentials: VertexCredentials,
    private readonly options: {
      scope?: string;
      requestTimeout?: number;
      retry?: MediaRetryOptions;
      /** Clock, for tests */
      now?: () => number;
    } = {}
  ) {
    if (typeof credentials === "object" && "accessToken" in credentials) {
      const source = credentials.accessToken;
      this.tokenSource = typeof source === "function" ? source : () => source;
    } else if (typeof credentials === "object" && "apiKey" in credentials) {
      if (!credentials.apiKey) throw new ConfigurationError("The Vertex AI API key is empty");
      this.apiKey = credentials.apiKey;
    } else {
      this.key = readKey(credentials);
    }
  }

  /** The project named in the service-account key, if any */
  get projectId(): string | undefined {
    return this.key?.project_id;
  }

  /** Whether signing in again can give a different answer; an API key cannot change. */
  get renewable(): boolean {
    return this.apiKey === undefined;
  }

  /** The header that signs one request. */
  async headers(): Promise<Record<string, string>> {
    if (this.apiKey) return { "x-goog-api-key": this.apiKey };
    return { Authorization: `Bearer ${await this.accessToken()}` };
  }

  async accessToken(): Promise<string> {
    if (this.apiKey) {
      throw new ConfigurationError(
        "This Vertex AI model needs an access token, which an API key does not give. Use a service-account key or an access token for it."
      );
    }
    if (this.tokenSource) return this.tokenSource();

    const now = this.now();
    if (this.cached && now < this.cached.expiresAt - REFRESH_MARGIN_MS) return this.cached.token;

    // Requests that arrive while a token is being fetched share that fetch.
    this.pending ??= this.fetchToken().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  /** Forgets the cached token, so the next request signs in again (after a 401). */
  reset(): void {
    this.cached = undefined;
  }

  private async fetchToken(): Promise<string> {
    const key = this.key!;
    const issuedAt = Math.floor(this.now() / 1000);
    const assertion = signJwt(key, {
      iss: key.client_email,
      scope: this.options.scope ?? CLOUD_PLATFORM_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: issuedAt,
      exp: issuedAt + TOKEN_LIFETIME_S
    });

    logger.debug(`Vertex AI: signing in as ${key.client_email}`);
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    });
    const json = await withMediaRetry(async () => {
      const response = await fetchWithTimeout(
        GOOGLE_TOKEN_URL,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body
        },
        this.options.requestTimeout ?? 30_000
      );
      if (response.status === 400 || response.status === 401) {
        const detail = (await response.json().catch(() => ({}))) as {
          error?: string;
          error_description?: string;
        };
        throw new AuthenticationError(
          `Vertex AI sign-in failed for ${key.client_email}: ${detail.error_description ?? detail.error ?? response.statusText}`,
          response.status,
          { error: detail.error, error_description: detail.error_description },
          "vertex"
        );
      }
      if (!response.ok) await handleGeminiError(response, undefined, "vertex");
      return (await response.json()) as { access_token?: string; expires_in?: number };
    }, this.options.retry);

    if (!json.access_token) {
      throw new AuthenticationError(
        "Google's token endpoint returned no access_token",
        500,
        {},
        "vertex"
      );
    }
    this.cached = {
      token: json.access_token,
      expiresAt: this.now() + (json.expires_in ?? TOKEN_LIFETIME_S) * 1000
    };
    return json.access_token;
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }
}

function readKey(credentials: string | ServiceAccountKey): ServiceAccountKey {
  let key: unknown = credentials;
  if (typeof credentials === "string") {
    const text = credentials.trim().startsWith("{") ? credentials : readKeyFile(credentials);
    try {
      key = JSON.parse(text);
    } catch {
      throw new ConfigurationError("The Vertex AI service-account key is not valid JSON");
    }
  }
  const k = key as Partial<ServiceAccountKey>;
  if (!k || !k.private_key || typeof k.private_key !== "string" || !k.client_email) {
    throw new ConfigurationError(
      "The Vertex AI service-account key needs client_email and private_key. Download a JSON key for the service account from the Google Cloud console."
    );
  }
  return k as ServiceAccountKey;
}

function readKeyFile(path: string): string {
  try {
    return fs.readFileSync(path, "utf8");
  } catch (error) {
    throw new ConfigurationError(
      `Could not read the Vertex AI service-account key file at ${path}: ${(error as NodeJS.ErrnoException).code ?? "unreadable"}`
    );
  }
}

function signJwt(key: ServiceAccountKey, claims: Record<string, unknown>): string {
  const header: Record<string, string> = { alg: "RS256", typ: "JWT" };
  if (key.private_key_id) header.kid = key.private_key_id;
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  let signature: string;
  try {
    signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key, "base64url");
  } catch {
    // The error text can include parts of the key, so it is not passed on.
    throw new ConfigurationError(
      "Could not sign with the Vertex AI service-account private_key. Check the key file is complete."
    );
  }
  return `${unsigned}.${signature}`;
}

function base64url(text: string): string {
  return Buffer.from(text).toString("base64url");
}
