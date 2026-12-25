import fs from "fs/promises";
import { Readable } from "stream";
import {
  MediaUsage,
  MusicResponse,
  SpeechResponse,
  SpeechTimestamp,
  VideoResponse
} from "../providers/Provider.js";

/** A generated video, music track or speech recording. */
export class GeneratedMedia {
  constructor(protected readonly response: VideoResponse | MusicResponse | SpeechResponse) {}

  /** base64 bytes, when the provider returned them inline */
  get data(): string | undefined {
    return this.response.data;
  }

  get url(): string | undefined {
    return this.response.url;
  }

  get mimeType(): string | undefined {
    return this.response.mime_type;
  }

  /** What the request used: model, seconds, count and, when known, cost in US dollars */
  get usage(): MediaUsage | undefined {
    return this.response.usage;
  }

  get metadata(): Record<string, unknown> | undefined {
    return this.response.metadata;
  }

  async toBuffer(): Promise<Buffer> {
    if (this.response.data) return Buffer.from(this.response.data, "base64");
    throw new Error(
      this.response.url
        ? `The provider returned a link, not bytes: ${this.response.url}`
        : "No media data available"
    );
  }

  async toStream(): Promise<Readable> {
    return Readable.from(await this.toBuffer());
  }

  async save(path: string): Promise<string> {
    await fs.writeFile(path, await this.toBuffer());
    return path;
  }
}

export class GeneratedVideo extends GeneratedMedia {
  /** The provider's job or operation id */
  get id(): string | undefined {
    return (this.response as VideoResponse).id;
  }
}

export class GeneratedMusic extends GeneratedMedia {}

export class GeneratedSpeech extends GeneratedMedia {
  /** The voice that was used, when known */
  get voice(): string | undefined {
    return (this.response as SpeechResponse).voice;
  }

  /** When each word or character is spoken, if `timestamps` was asked for and is supported */
  get timestamps(): SpeechTimestamp[] | undefined {
    return (this.response as SpeechResponse).timestamps;
  }
}
