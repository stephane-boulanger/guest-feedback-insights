// Model access: live calls (record mode), recorded responses (replay mode, the default) and the error policy.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { MaskedText } from "./mask.ts";
import { costOf, type TokenUsage } from "./pricing.ts";
import { PROMPT_VERSION, retryMessage, reviewMessage, SYSTEM_PROMPT } from "./prompt.ts";
import { ClassificationSchema } from "./schema.ts";

export type Effort = "low" | "medium" | "high";

// Chosen by measurement: the cheapest model that passes every threshold (docs/model-choice.md, `npm run compare`).
export const DEFAULT_MODEL = "claude-haiku-5-5";
export const DEFAULT_EFFORT: Effort = "low";
export const MAX_OUTPUT_TOKENS = 4096;

/** Models that take the server-side refusal fallback; Claude Haiku 5.5 has none (a list there returns 400). */
const SERVER_FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);
export const usesServerFallback = (model: string) => SERVER_FALLBACK_MODELS.has(model);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export interface ModelRequest {
  reviewId: string;
  text: MaskedText;
  /** 1 for the first call, 2 for the single retry after an invalid output. */
  attempt: number;
  /** On the retry: the output the validator rejected and its errors, sent back to the model. */
  retry?: { rejected: string; errors: string[] };
}

/** The user message exactly as sent: the review alone, or on a retry the review with the rejected output and errors. */
export const requestMessage = (request: ModelRequest): string =>
  request.retry ? retryMessage(request.text, request.retry.rejected, request.retry.errors) : reviewMessage(request.text);

export interface ModelResponse {
  stop_reason: string | null;
  refusal_category: string | null;
  /** Concatenated text blocks; null on a refusal. */
  text: string | null;
  served_model: string;
  /** Tokens per model that actually ran (a fallback can add a second model). */
  usage: Record<string, TokenUsage>;
  cost_usd: number;
  /** End to end, SDK retries included. */
  latency_ms: number;
}

export interface ModelClient {
  readonly model: string;
  readonly effort: Effort;
  call(request: ModelRequest): Promise<ModelResponse>;
  /** False when the request will be replayed, so it costs nothing now. Absent means every call is live. */
  isLive?(request: ModelRequest): boolean;
}

export interface Recording {
  key: string;
  model: string;
  effort: Effort;
  prompt_version: string;
  review_id: string;
  attempt: number;
  recorded_at: string;
  /** The user message exactly as sent (masked), kept so the absence of personal data can be audited. */
  request_message: string;
  response: ModelResponse;
}

/**
 * The review id is part of the key: two reviews with the same text keep their own recording and measures. The key
 * hashes the message as sent, so a retry that carries the validator's errors never replays a plain retry.
 */
export function replayKey(model: string, effort: Effort, reviewId: string, message: string, attempt: number): string {
  return createHash("sha256").update(JSON.stringify([model, effort, PROMPT_VERSION, reviewId, attempt, message])).digest("hex");
}

const keyOf = (client: { model: string; effort: Effort }, request: ModelRequest) =>
  replayKey(client.model, client.effort, request.reviewId, requestMessage(request), request.attempt);

export class ReplayMissingError extends Error {
  override name = "ReplayMissingError";
  readonly reviewId: string;
  constructor(reviewId: string, path: string) {
    super(`No recording for ${reviewId} (${path}). Run in record mode, or check model, effort and prompt version.`);
    this.reviewId = reviewId;
  }
}

/** Errors that will not go away by retrying the next review: stop the run and report. */
export class PersistentApiError extends Error {
  override name = "PersistentApiError";
}

export function isPersistentApiError(error: unknown): boolean {
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.NotFoundError ||
    error instanceof Anthropic.BadRequestError ||
    (error instanceof Anthropic.APIError && error.status === 402)
  ) {
    return true;
  }
  if (error instanceof Anthropic.RateLimitError) {
    // The monthly spend cap also answers 429; it does not reset in seconds.
    return JSON.stringify(error.error ?? {}).includes("enforced_spend_limit_reached");
  }
  return false;
}

export function recordingPath(dir: string, model: string, key: string): string {
  return `${dir}/${model}/${key}.json`;
}

export class ReplayClient implements ModelClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly dir: string;

  constructor(dir: string, model = DEFAULT_MODEL, effort: Effort = DEFAULT_EFFORT) {
    this.dir = dir;
    this.model = model;
    this.effort = effort;
  }

  async call(request: ModelRequest): Promise<ModelResponse> {
    const path = recordingPath(this.dir, this.model, keyOf(this, request));
    if (!existsSync(path)) throw new ReplayMissingError(request.reviewId, path);
    return (JSON.parse(readFileSync(path, "utf8")) as Recording).response;
  }

  has(request: ModelRequest): boolean {
    return existsSync(recordingPath(this.dir, this.model, keyOf(this, request)));
  }
}

export function tokenUsageByModel(message: Anthropic.Beta.BetaMessage, requestModel: string): Record<string, TokenUsage> {
  const byModel: Record<string, TokenUsage> = {};
  const add = (model: string, u: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) => {
    const t = (byModel[model] ??= { input: 0, output: 0, cache_read: 0, cache_write: 0 });
    t.input += u.input_tokens;
    t.output += u.output_tokens;
    t.cache_read += u.cache_read_input_tokens ?? 0;
    t.cache_write += u.cache_creation_input_tokens ?? 0;
  };
  // Per-iteration usage when present (a fallback adds entries for another model); never add the top level too.
  const iterations = message.usage.iterations ?? [];
  const billable = iterations.filter((i) => i.type === "message" || i.type === "fallback_message");
  if (billable.length > 0) {
    for (const i of billable) add(("model" in i && i.model) || requestModel, i);
  } else {
    add(message.model || requestModel, message.usage);
  }
  return byModel;
}

/** Live calls. Only used in record mode, with a key or a sign-in in the environment. */
export class AnthropicClient implements ModelClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly client: Anthropic;

  constructor(model = DEFAULT_MODEL, effort: Effort = DEFAULT_EFFORT, client = new Anthropic({ maxRetries: 2 })) {
    this.model = model;
    this.effort = effort;
    this.client = client;
  }

  async call(request: ModelRequest): Promise<ModelResponse> {
    const withFallback = usesServerFallback(this.model);
    const started = performance.now();
    const message = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: requestMessage(request) }],
      output_config: { effort: this.effort, format: betaZodOutputFormat(ClassificationSchema) },
      ...(withFallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
    });
    const latency_ms = Math.round(performance.now() - started);
    const usage = tokenUsageByModel(message, this.model);
    const refused = message.stop_reason === "refusal";
    const text = refused
      ? null
      : message.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("");
    return {
      stop_reason: message.stop_reason,
      refusal_category: refused ? (message.stop_details?.category ?? null) : null,
      text,
      served_model: message.model,
      usage,
      cost_usd: costOf(usage),
      latency_ms,
    };
  }
}

/** Wraps a live client and writes every response under recordings/, for offline replay. */
export class RecordingClient implements ModelClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly inner: ModelClient;
  private readonly dir: string;

  constructor(inner: ModelClient, dir: string) {
    this.inner = inner;
    this.dir = dir;
    this.model = inner.model;
    this.effort = inner.effort;
  }

  async call(request: ModelRequest): Promise<ModelResponse> {
    const response = await this.inner.call(request);
    const key = keyOf(this, request);
    const path = recordingPath(this.dir, this.model, key);
    mkdirSync(`${this.dir}/${this.model}`, { recursive: true });
    const recording: Recording = {
      key,
      model: this.model,
      effort: this.effort,
      prompt_version: PROMPT_VERSION,
      review_id: request.reviewId,
      attempt: request.attempt,
      recorded_at: new Date().toISOString(),
      request_message: requestMessage(request),
      response,
    };
    writeFileSync(path, JSON.stringify(recording, null, 2) + "\n");
    return response;
  }
}

/**
 * Resumes a run: replays what is recorded and calls the API only for what is missing, such as a retry whose message
 * changed. `live` reports whether the last request went to the API, so only those count against the cap.
 */
export class FillClient implements ModelClient {
  readonly model: string;
  readonly effort: Effort;
  private readonly replay: ReplayClient;
  private readonly recording: ModelClient;
  liveCalls = 0;

  constructor(replay: ReplayClient, recording: ModelClient) {
    this.replay = replay;
    this.recording = recording;
    this.model = recording.model;
    this.effort = recording.effort;
  }

  isLive(request: ModelRequest): boolean {
    return !this.replay.has(request);
  }

  async call(request: ModelRequest): Promise<ModelResponse> {
    if (!this.isLive(request)) return this.replay.call(request);
    this.liveCalls++;
    return this.recording.call(request);
  }
}
