// One review through the pipeline, and a bounded-concurrency run over many.

import type { ReviewRecord } from "../data/types.ts";
import { SUPPORTED_LANGUAGES } from "../taxonomy.ts";
import { detectInjection, precheck } from "./guards.ts";
import { mask, type MaskedText, type PiiKind } from "./mask.ts";
import {
  isPersistentApiError,
  MAX_OUTPUT_TOKENS,
  PersistentApiError,
  ReplayMissingError,
  usesServerFallback,
  type ModelClient,
} from "./model.ts";
import { maxRequestCost, type Budget } from "./pricing.ts";
import { SYSTEM_PROMPT } from "./prompt.ts";
import type { Classification } from "./schema.ts";
import { validateOutput } from "./validate.ts";

export const QUEUE_REASONS = [
  "invalid_output",
  "refusal",
  "possible_injection",
  "unsupported_language",
  "off_topic",
  "empty_or_noise",
  "too_long",
  "pii_residual",
  "api_error",
  "low_confidence",
] as const;
export type QueueReason = (typeof QUEUE_REASONS)[number];

export type ResultStatus = "classified" | "queued" | "skipped" | "error";

export interface ReviewResult {
  id: string;
  hotel_id: string;
  date: string;
  rating: number;
  status: ResultStatus;
  /** The masked text: the only form of the review stored or displayed downstream. */
  masked_text: MaskedText;
  pii_counts: Partial<Record<PiiKind, number>>;
  /** Validated model output, kept even when the review is queued; null when there is none. */
  classification: Classification | null;
  queue_reasons: QueueReason[];
  injection_detected: boolean;
  attempts: number;
  /** Whether the first model output passed validation (null when the model was not called). */
  first_attempt_valid: boolean | null;
  validation_errors: string[];
  served_model: string | null;
  cost_usd: number;
  latency_ms: number;
  error: string | null;
}

export interface PipelineOptions {
  client: ModelClient;
  budget?: Budget;
  /** Set by runPipeline when the run stops: a review in flight sends no further attempt. */
  halt?: { stopped: boolean };
}

/** A review abandoned because the run stopped; it gets no result line. */
export class RunHaltedError extends Error {
  override name = "RunHaltedError";
}

// Upper bound on input tokens for the budget reservation: a token is at least one UTF-8 byte, so the byte length of
// the system prompt and the review bounds their token count; the margin covers the message wrapper and the output
// schema the API adds.
const SCHEMA_AND_WRAPPER_MARGIN = 2000;
const SYSTEM_PROMPT_BYTES = new TextEncoder().encode(SYSTEM_PROMPT).length;
export const maxInputTokens = (text: string) => SYSTEM_PROMPT_BYTES + new TextEncoder().encode(text).length + SCHEMA_AND_WRAPPER_MARGIN;

export function queueReasons(c: Classification, injection: boolean, piiResidual: boolean): QueueReason[] {
  const reasons = new Set<QueueReason>();
  if (injection || c.flags.includes("possible_injection")) reasons.add("possible_injection");
  if (c.flags.includes("off_topic")) reasons.add("off_topic");
  if (c.flags.includes("empty_or_noise")) reasons.add("empty_or_noise");
  if (c.flags.includes("unsupported_language") || !(SUPPORTED_LANGUAGES as readonly string[]).includes(c.language)) {
    reasons.add("unsupported_language");
  }
  if (c.confidence === "low") reasons.add("low_confidence");
  if (piiResidual) reasons.add("pii_residual");
  return [...reasons];
}

export async function processReview(review: ReviewRecord, options: PipelineOptions): Promise<ReviewResult> {
  const masked = mask(review.text);
  const base: ReviewResult = {
    id: review.id,
    hotel_id: review.hotel_id,
    date: review.date,
    rating: review.rating,
    status: "classified",
    masked_text: masked.text,
    pii_counts: masked.counts,
    classification: null,
    queue_reasons: [],
    injection_detected: false,
    attempts: 0,
    first_attempt_valid: null,
    validation_errors: [],
    served_model: null,
    cost_usd: 0,
    latency_ms: 0,
    error: null,
  };

  const check = precheck(review.text);
  if (check.action === "skip_empty") return { ...base, status: "skipped" };
  if (check.action === "reject_too_long") return { ...base, status: "queued", queue_reasons: ["too_long"] };

  const result: ReviewResult = { ...base, injection_detected: detectInjection(masked.text) };
  const { client, budget } = options;

  for (let attempt = 1; attempt <= 2; attempt++) {
    // Once the run has stopped, a review in flight sends no further attempt.
    if (options.halt?.stopped) throw new RunHaltedError();
    // Reserved before each attempt, refused attempt plus fallback included: a call that could cross the cap is never sent.
    const reservation = maxRequestCost(client.model, usesServerFallback(client.model), maxInputTokens(masked.text), MAX_OUTPUT_TOKENS);
    budget?.reserve(reservation);
    let response;
    try {
      response = await client.call({ reviewId: review.id, text: masked.text, attempt });
    } catch (error) {
      if (error instanceof ReplayMissingError || isPersistentApiError(error)) {
        budget?.settle(reservation, 0); // nothing was generated
        if (error instanceof ReplayMissingError) throw error;
        throw new PersistentApiError(String(error));
      }
      // A timeout or a dropped connection may still be billed: keep the whole reservation as spent.
      budget?.settle(reservation, reservation);
      // Transient: the SDK has already retried. Record the failure and move on to the next review.
      return { ...result, status: "error", attempts: attempt, queue_reasons: ["api_error"], error: String(error) };
    }
    budget?.settle(reservation, response.cost_usd);
    result.attempts = attempt;
    result.cost_usd += response.cost_usd;
    result.latency_ms += response.latency_ms;
    result.served_model = response.served_model;

    // A refusal carries no classification: read the stop reason before any content.
    if (response.stop_reason === "refusal") {
      return { ...result, status: "queued", queue_reasons: ["refusal"], error: `refusal: ${response.refusal_category ?? "unknown"}` };
    }

    const validation = validateOutput(response.text, masked.text);
    if (attempt === 1) result.first_attempt_valid = validation.ok;
    if (validation.ok) {
      const reasons = queueReasons(validation.classification, result.injection_detected, validation.piiResidual);
      return {
        ...result,
        classification: validation.classification,
        queue_reasons: reasons,
        status: reasons.length > 0 ? "queued" : "classified",
      };
    }
    result.validation_errors = validation.errors;
  }
  return { ...result, status: "queued", queue_reasons: ["invalid_output"] };
}

export interface RunSummary {
  results: ReviewResult[];
  /** Set when the run stopped early: budget cap, persistent API error or missing recordings. */
  stopped: string | null;
  missingRecordings: string[];
}

/** Runs reviews with a small worker pool. Stops sending new reviews on a budget or persistent error. */
export async function runPipeline(reviews: ReviewRecord[], options: PipelineOptions, concurrency = 4): Promise<RunSummary> {
  const results = new Map<string, ReviewResult>();
  const missing: string[] = [];
  let stopped: string | null = null;
  let next = 0;
  const halt = { stopped: false };

  async function worker() {
    while (stopped === null && next < reviews.length) {
      const review = reviews[next++]!;
      try {
        results.set(review.id, await processReview(review, { ...options, halt }));
      } catch (error) {
        if (error instanceof ReplayMissingError) {
          missing.push(error.reviewId);
          continue;
        }
        if (error instanceof RunHaltedError) continue;
        stopped = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        halt.stopped = true;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
  const ordered = reviews.map((r) => results.get(r.id)).filter((r): r is ReviewResult => r !== undefined);
  if (missing.length > 0 && stopped === null) stopped = `missing recordings for ${missing.length} review(s)`;
  return { results: ordered, stopped, missingRecordings: missing.sort() };
}
