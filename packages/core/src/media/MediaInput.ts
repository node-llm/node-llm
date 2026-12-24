import { MediaInput } from "../providers/Provider.js";
import { BinaryUtils } from "../utils/Binary.js";

/** Reads a picture given as a path, URL, data URL or base64 bytes into base64 and a media type. */
export async function readMediaInput(
  input: MediaInput,
  what = "image"
): Promise<{ data: string; mimeType: string }> {
  if (typeof input === "object") {
    if (!input.data || !input.mimeType) {
      throw new Error(`The ${what} needs both data (base64) and mimeType`);
    }
    return { data: input.data, mimeType: input.mimeType };
  }
  const binary = await BinaryUtils.toBase64(input);
  if (!binary) throw new Error(`Could not read the ${what}: ${describe(input)}`);
  return binary;
}

function describe(input: string): string {
  return input.startsWith("data:") ? "data URL" : input.slice(0, 200);
}
