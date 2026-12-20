import fs from "fs/promises";
import { Readable } from "stream";
import { ImageResponse, MediaUsage } from "../providers/Provider.js";
import { config } from "../config.js";
import { readRemoteChecked } from "../utils/FileSecurity.js";

export class GeneratedImage extends String {
  constructor(private readonly response: ImageResponse) {
    super(response.url || "");
  }

  get url(): string | undefined {
    return this.response.url;
  }

  get data(): string | undefined {
    return this.response.data;
  }

  get revisedPrompt(): string | undefined {
    return this.response.revised_prompt;
  }

  get mimeType(): string | undefined {
    return this.response.mime_type;
  }

  /** Provider details, such as fal's request_id and seed */
  get metadata(): Record<string, unknown> | undefined {
    return this.response.metadata;
  }

  /** What the request used: model, pictures and, when known, cost in US dollars */
  get usage(): MediaUsage | undefined {
    return this.response.usage;
  }

  get isBase64(): boolean {
    return !!this.data;
  }

  /**
   * Returns the raw binary image data as a Buffer.
   */
  async toBuffer(): Promise<Buffer> {
    if (this.data) {
      return Buffer.from(this.data, "base64");
    }

    if (this.url) {
      const { response, bytes } = await readRemoteChecked(this.url, config.fileSecurity);
      if (!bytes) {
        throw new Error(`Failed to download image from ${this.url}: ${response.statusText}`);
      }
      return Buffer.from(bytes);
    }

    throw new Error("No image data or URL available");
  }

  /**
   * Returns a Readable stream of the image data.
   */
  async toStream(): Promise<Readable> {
    const buffer = await this.toBuffer();
    return Readable.from(buffer);
  }

  /**
   * Saves the image to the specified local path.
   */
  async save(path: string): Promise<string> {
    const buffer = await this.toBuffer();
    await fs.writeFile(path, buffer);
    return path;
  }

  toString() {
    return this.valueOf();
  }
}
