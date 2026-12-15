// Where a classified review goes: into the figures, or to a person. Pure, so the console can run it in the browser.

import { SUPPORTED_LANGUAGES } from "../taxonomy.ts";
import type { Classification } from "./schema.ts";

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
