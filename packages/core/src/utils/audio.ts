import fs from "fs";
import path from "path";
import { config } from "../config.js";
import { checkLocalFile, FileSecurity, isHttpUrl, readRemoteChecked } from "./FileSecurity.js";

export interface AudioFileData {
  data: Uint8Array;
  fileName: string;
  duration?: number;
}

export class AudioUtils {
  /** Loads audio from a URL or path, checked like a chat's `files`. */
  static async load(
    filePath: string,
    rules: FileSecurity | undefined = config.fileSecurity
  ): Promise<AudioFileData> {
    let data: Uint8Array;
    let fileName: string;

    if (isHttpUrl(filePath)) {
      const { response, bytes } = await readRemoteChecked(filePath, rules);
      if (!bytes) {
        throw new Error(`Failed to fetch remote audio file: ${response.statusText}`);
      }
      data = new Uint8Array(bytes);
      const urlPath = new URL(filePath).pathname;
      fileName = path.basename(urlPath) || "audio.mp3";
    } else {
      const buffer = await fs.promises.readFile(await checkLocalFile(filePath, rules));
      data = new Uint8Array(buffer);
      fileName = path.basename(filePath);
    }

    const duration = this.estimateDuration(data, fileName);
    return { data, fileName, duration };
  }

  static estimateDuration(data: Uint8Array, fileName: string): number | undefined {
    try {
      const ext = path.extname(fileName).toLowerCase();
      if (ext === ".wav") {
        // Simple WAV duration: (DataSize / ByteRate)
        const view = new DataView(data.buffer, data.byteOffset, data.length);
        const { byteRate, dataSize } = this.readWavSizes(view);
        if (byteRate > 0) return dataSize / byteRate;
      } else if (ext === ".mp3") {
        // Very rough MP3 estimate (assume 128kbps)
        return data.length / (128000 / 8);
      }
    } catch {
      // Ignore estimation errors
    }
    return undefined;
  }

  /**
   * Reads the byte rate and the audio size of a WAV file. A RIFF file is walked chunk by chunk,
   * since encoders often put a `LIST` chunk between `fmt ` and `data`, which moves the fields
   * away from the 44-byte header's offsets. Anything else is read at those offsets.
   */
  private static readWavSizes(view: DataView): { byteRate: number; dataSize: number } {
    const tag = (offset: number) =>
      String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)));

    if (view.byteLength >= 12 && tag(0) === "RIFF" && tag(8) === "WAVE") {
      let byteRate = 0;
      let offset = 12;
      while (offset + 8 <= view.byteLength) {
        const id = tag(offset);
        const size = view.getUint32(offset + 4, true);
        const body = offset + 8;
        if (id === "fmt " && body + 12 <= view.byteLength) {
          byteRate = view.getUint32(body + 8, true);
        } else if (id === "data") {
          // A streamed file may leave the size at 0 or 0xFFFFFFFF; the bytes present are the audio.
          const present = view.byteLength - body;
          return { byteRate, dataSize: size === 0 || size > present ? present : size };
        }
        offset = body + size + (size % 2);
      }
      return { byteRate, dataSize: 0 };
    }

    return { byteRate: view.getUint32(28, true), dataSize: view.getUint32(40, true) };
  }
}
