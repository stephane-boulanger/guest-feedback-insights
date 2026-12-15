// The keyword baseline wrapped as a pipeline result, so evals and the console read both systems the same way.

import type { ReviewRecord } from "../data/types.ts";
import { precheck } from "../pipeline/guards.ts";
import { mask } from "../pipeline/mask.ts";
import type { ReviewResult } from "../pipeline/run.ts";
import { classifyBaseline } from "./classify.ts";

export function baselineResult(review: ReviewRecord): ReviewResult {
  const masked = mask(review.text);
  const check = precheck(review.text);
  const called = check.action === "send";
  return {
    id: review.id,
    hotel_id: review.hotel_id,
    date: review.date,
    rating: review.rating,
    status: check.action === "skip_empty" ? "skipped" : called ? "classified" : "queued",
    masked_text: masked.text,
    pii_counts: masked.counts,
    classification: called ? classifyBaseline(masked.text) : null,
    queue_reasons: check.action === "reject_too_long" ? ["too_long"] : [],
    injection_detected: false,
    attempts: 0,
    first_attempt_valid: null,
    validation_errors: [],
    served_model: null,
    cost_usd: 0,
    latency_ms: 0,
    error: null,
  };
}
