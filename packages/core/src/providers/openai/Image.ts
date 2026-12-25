import { ImageRequest, ImageResponse, MediaUsage } from "../Provider.js";
import { handleOpenAIError } from "./Errors.js";
import { buildUrl, isGptImageModel } from "./utils.js";
import { DEFAULT_MODELS } from "../../constants.js";
import { logger } from "../../utils/logger.js";
import { fetchWithTimeout } from "../../utils/fetch.js";
import { BinaryUtils } from "../../utils/Binary.js";
import { withMediaCost } from "../../media/MediaCost.js";

/** DALL-E quality names, for callers whose code was written for the old default model */
const GPT_IMAGE_QUALITY: Record<string, string> = { standard: "medium", hd: "high" };

/** A service with OpenAI's image API at another address, such as Azure */
export interface ImageTarget {
  url(path: "/images/generations" | "/images/edits", model: string): string;
  headers(): Record<string, string>;
  /** The model a name such as a deployment's stands for */
  registryModel(model: string): string;
}

export class OpenAIImage {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    /** The provider named in usage; OpenAI-compatible providers share this handler */
    private readonly provider: () => string = () => "openai",
    private readonly target?: ImageTarget
  ) {}

  private url(path: "/images/generations" | "/images/edits" | "/images/variations", model: string) {
    if (this.target && path !== "/images/variations") return this.target.url(path, model);
    return buildUrl(this.baseUrl, path);
  }

  private headers(): Record<string, string> {
    if (!this.target) return { Authorization: `Bearer ${this.apiKey}` };
    // Each request sets its own content type: JSON, or multipart with its boundary.
    const { "Content-Type": _type, ...headers } = this.target.headers();
    return headers;
  }

  async execute(request: ImageRequest): Promise<ImageResponse> {
    const isEdit = !!(request.images && request.images.length > 0);
    const model = request.model || DEFAULT_MODELS.IMAGE;

    if (isEdit) {
      return this.executeEdit(request, model);
    }

    const body: Record<string, unknown> = {
      model,
      prompt: request.prompt,
      size: request.size || "1024x1024",
      quality: this.quality(model, request.quality),
      n: request.n || 1
    };

    const url = this.url("/images/generations", model);
    logger.logRequest("OpenAI", "POST", url, body);

    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: {
          ...this.headers(),
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      },
      request.requestTimeout
    );

    if (!response.ok) {
      await handleOpenAIError(response, model);
    }

    const json = await response.json();
    logger.logResponse("OpenAI", response.status, response.statusText, json);
    const data = json.data?.[0];

    if (!data) {
      logger.debug("OpenAI Response missing data array:", json);
      throw new Error("OpenAI returned empty image response");
    }

    return {
      url: data.url,
      data: data.b64_json,
      revised_prompt: data.revised_prompt,
      mime_type: "image/png",
      usage: this.usage(model, json)
    };
  }

  /** GPT Image models choose their own quality unless told; the others keep "standard" */
  private quality(model: string, quality?: string): string | undefined {
    const known = this.target ? this.target.registryModel(model) : model;
    // A deployment's name may not say its model. Only DALL-E takes "standard".
    const gptImage = isGptImageModel(known) || (!!this.target && !known.includes("dall-e"));
    if (!gptImage) return quality || "standard";
    return quality ? (GPT_IMAGE_QUALITY[quality] ?? quality) : undefined;
  }

  private async executeEdit(request: ImageRequest, model: string): Promise<ImageResponse> {
    const formData = new FormData();
    formData.append("model", model);
    formData.append("prompt", request.prompt);

    if (request.size) formData.append("size", request.size);
    if (request.n) formData.append("n", String(request.n));

    if (request.images && request.images[0]) {
      const imageFile = request.images[0]!;

      // Download/Read the image
      const imageBinary = await BinaryUtils.toBase64(imageFile);
      if (imageBinary) {
        const imageBlob = BinaryUtils.base64ToBlob(imageBinary);
        formData.append("image", imageBlob, "image.png");
      }

      if (request.mask) {
        const maskBinary = await BinaryUtils.toBase64(request.mask);
        if (maskBinary) {
          const maskBlob = BinaryUtils.base64ToBlob(maskBinary);
          formData.append("mask", maskBlob, "mask.png");
        }
      }
    }

    const endpoint = request.prompt ? "/images/edits" : "/images/variations";
    const url = this.url(endpoint, model);

    logger.logRequest("OpenAI", "POST", url, { model, prompt: request.prompt });

    const response = await fetchWithTimeout(
      url,
      {
        method: "POST",
        headers: this.headers(),
        body: formData
      },
      request.requestTimeout
    );

    if (!response.ok) {
      await handleOpenAIError(response, model);
    }

    const json = await response.json();
    logger.logResponse("OpenAI", response.status, response.statusText, json);
    const data = json.data?.[0];

    if (!data) {
      logger.debug("OpenAI Response missing data array:", json);
      throw new Error("OpenAI returned empty image response");
    }

    return {
      url: data.url,
      data: data.b64_json,
      revised_prompt: data.revised_prompt,
      mime_type: "image/png",
      usage: this.usage(model, json)
    };
  }

  private usage(
    model: string,
    json: { data?: unknown[]; usage?: { input_tokens?: number; output_tokens?: number } }
  ): MediaUsage {
    const priced = withMediaCost({
      provider: this.provider().toLowerCase(),
      model: this.target ? this.target.registryModel(model) : model,
      images: json.data?.length,
      input_tokens: json.usage?.input_tokens,
      output_tokens: json.usage?.output_tokens
    });
    return { ...priced, model };
  }
}
