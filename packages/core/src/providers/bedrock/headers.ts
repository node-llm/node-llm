import { signRequest } from "../../utils/AwsSigV4.js";
import { BedrockConfig } from "./config.js";

/** Headers for a Bedrock Runtime call: a bearer API key, or a SigV4 signature. */
export function bedrockHeaders(
  config: BedrockConfig,
  method: "GET" | "POST",
  url: string,
  body: string,
  additionalHeaders?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    ...additionalHeaders
  };
  const { apiKey, accessKeyId, secretAccessKey, sessionToken, region } = config;
  if (apiKey) return { ...headers, Authorization: `Bearer ${apiKey}` };
  if (!accessKeyId || !secretAccessKey || !region) return headers;
  const signed = signRequest({
    method,
    url,
    body,
    credentials: { accessKeyId, secretAccessKey, sessionToken },
    region,
    service: "bedrock"
  });
  return { ...headers, ...signed };
}
