import { APIError } from "../../errors/index.js";
import { MediaJobError, MediaTimeoutError, pollUntilDone, timeLeft } from "../../media/MediaJob.js";
import { GoogleMediaClient } from "./MediaClient.js";

export interface InteractionContent {
  type: string;
  text?: string;
  data?: string;
  uri?: string;
  mime_type?: string;
}

interface InteractionError {
  code?: number | string;
  message?: string;
}

export interface Interaction {
  id?: string;
  status?: string;
  model?: string;
  error?: InteractionError;
  errors?: InteractionError[];
  usage?: Record<string, unknown>;
  steps?: Array<{ type?: string; content?: InteractionContent[] }>;
}

const RUNNING = new Set(["in_progress", "pending", "queued", "running"]);

/**
 * Google's interactions API, on the Gemini API and on Vertex AI, used by Gemini Omni (video) and
 * Lyria 3 (music). A background interaction is checked with GET .../interactions/{id} until it is
 * no longer in progress.
 */
export class GoogleInteractions {
  constructor(private readonly client: GoogleMediaClient) {}

  async run(
    url: string,
    body: Record<string, unknown>,
    options: {
      model: string;
      label: string;
      deadline: number;
      timeoutMs: number;
      pollIntervalMs: number;
      signal?: AbortSignal;
      headers?: Record<string, string>;
    }
  ): Promise<Interaction> {
    const { model, deadline, signal } = options;
    const provider = this.client.provider;
    const timedOut = (id?: string) =>
      new MediaTimeoutError(
        `${options.label} job ${id ?? ""} for ${model} did not finish within ${options.timeoutMs}ms. It may still finish and be charged; raise requestTimeout.`,
        provider,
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
        throw new APIError("Google returned no interaction id", 200, started, provider, model);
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

    const failure = finished.error ?? finished.errors?.[0];
    if (failure || (finished.status && finished.status !== "completed")) {
      throw new MediaJobError(
        `${options.label} job for ${model} ${finished.status ?? "failed"}: ${failure?.message ?? "no output"}`,
        provider,
        model,
        finished.id,
        failure?.code ?? finished.status,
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
