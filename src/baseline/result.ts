// The keyword baseline wrapped as a pipeline result, so evals and the console read both systems the same way. It runs
// behind the same local guards as the model (precheck, masking, injection tripwire, queue rules), so the demo console
// queues what the pipeline would queue; the baseline's scores read its classification whatever the status.

import type { ReviewRecord } from "../data/types.ts";
import { detectInjection, precheck } from "../pipeline/guards.ts";
import { mask } from "../pipeline/mask.ts";
import { queueReasons } from "../pipeline/routing.ts";
import type { ReviewResult } from "../pipeline/run.ts";
import { classifyBaseline } from "./classify.ts";

export function baselineResult(review: ReviewRecord): ReviewResult {
  const masked = mask(review.text);
  const check = precheck(review.text);
  const called = check.action === "send";
  const classification = called ? classifyBaseline(masked.text) : null;
  const injection = called && detectInjection(masked.text);
  const reasons = classification ? queueReasons(classification, injection, false) : check.action === "reject_too_long" ? ["too_long" as const] : [];
  return {
    id: review.id,
    hotel_id: review.hotel_id,
    date: review.date,
    rating: review.rating,
    status: check.action === "skip_empty" ? "skipped" : reasons.length > 0 ? "queued" : "classified",
    masked_text: masked.text,
    pii_counts: masked.counts,
    classification,
    queue_reasons: reasons,
    injection_detected: injection,
    attempts: 0,
    first_attempt_valid: null,
    validation_errors: [],
    retry_errors: [],
    served_model: null,
    cost_usd: 0,
    latency_ms: 0,
    error: null,
  };
}
