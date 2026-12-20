import { APIError } from "../../errors/index.js";
import { MediaJobError, MediaTimeoutError, pollUntilDone, timeLeft } from "../../media/MediaJob.js";
import { VertexClient } from "./VertexClient.js";

export interface InteractionContent {
  type: string;
  text?: string;
  data?: string;
  uri?: string;
  mime_type?: string;
}

export interface Interaction {
  id?: string;
  status?: string;
  model?: string;
  error?: { code?: number | string; message?: string };
  usage?: Record<string, unknown>;
  steps?: Array<{ type?: string; content?: InteractionContent[] }>;
}

const RUNNING = new Set(["in_progress", "pending", "queued", "running"]);

/**
 * Vertex AI's interactions API, used by Gemini Omni (video) and Lyria 3 (music). A background
 * interaction is checked with GET .../interactions/{id} until it is no longer in progress.
 */
export class VertexInteractions {
  constructor(private readonly client: VertexClient) {}

  async run(
    location: string,
    body: Record<string, unknown>,
    options: {
      model: string;
      version: string;
      label: string;
      deadline: number;
      timeoutMs: number;
      pollIntervalMs: number;
      signal?: AbortSignal;
      headers?: Record<string, string>;
    }
  ): Promise<Interaction> {
    const { model, deadline, signal } = options;
    const url = this.client.projectUrl(location, "interactions", options.version);
    const timedOut = (id?: string) =>
      new MediaTimeoutError(
        `${options.label} job ${id ?? ""} for ${model} did not finish within ${options.timeoutMs}ms. It may still finish and be charged; raise requestTimeout.`,
        "vertex",
        model,
        id
      );
    const inTime = async <T>(call: () => Promise<T>, id?: string): Promise<T> => {
      try {
        return await call();
      } catch (error) {
        if (Date.now() >= deadline && !signal?.aborted) throw timedOut(id);
        throw error;
      }
    };
    const send = <T>(method: "GET" | "POST", target: string, payload?: unknown) =>
      this.client.send<T>(method, target, payload, {
        model,
        timeoutMs: timeLeft(deadline),
        signal,
        headers: options.headers
      });

    const started = await inTime(() => send<Interaction>("POST", url, body));
    let finished = started;
    if (started.status && RUNNING.has(started.status)) {
      const id = started.id;
      if (!id || !/^[A-Za-z0-9_.-]+$/.test(id)) {
        throw new APIError("Vertex AI returned no interaction id", 200, started, "vertex", model);
      }
      finished = await pollUntilDone(
        async () => {
          const current = await inTime(
            () => send<Interaction>("GET", `${url}/${encodeURIComponent(id)}`),
            id
          );
          return current.status && RUNNING.has(current.status) ? undefined : current;
        },
        { intervalMs: options.pollIntervalMs, deadline, signal },
        () => timedOut(id)
      );
    }

    if (finished.error || (finished.status && finished.status !== "completed")) {
      throw new MediaJobError(
        `${options.label} job for ${model} ${finished.status ?? "failed"}: ${finished.error?.message ?? "no output"}`,
        "vertex",
        model,
        finished.id,
        finished.error?.code ?? finished.status,
        finished
      );
    }
    return finished;
  }

  /** The output parts of a finished interaction, in order */
  static outputs(interaction: Interaction): InteractionContent[] {
    return (interaction.steps ?? [])
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? []);
  }
}
