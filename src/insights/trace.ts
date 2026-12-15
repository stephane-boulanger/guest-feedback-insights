// One review, step by step: what the console's Pipeline view shows. Pure functions, run in the browser: the live
// sandbox applies the pipeline's own guards to a text typed by the visitor, with the keyword baseline standing in for
// the model (the public demo calls no model).

import { classifyBaseline } from "../baseline/classify.ts";
import { detectInjection, MAX_REVIEW_CHARS, precheck, type Precheck } from "../pipeline/guards.ts";
import { mask, type PiiKind } from "../pipeline/mask.ts";
import { queueReasons, type QueueReason } from "../pipeline/routing.ts";
import type { Classification } from "../pipeline/schema.ts";
import type { InsightReview } from "./aggregate.ts";
import type { Polarity, ThemeId } from "../taxonomy.ts";

export interface Segment {
  text: string;
  /** Personal data: the kind of value (raw text) or of token (masked text). */
  pii?: PiiKind;
  /** Evidence: the theme a quote supports, and its polarity. */
  theme?: ThemeId;
  polarity?: Polarity;
}

const TOKEN = /\[(EMAIL|PHONE|CARD|IBAN|BOOKING_REF|NAME)\]/g;

/** The masked text cut into plain runs and tokens. */
export function tokenSegments(masked: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of masked.matchAll(TOKEN)) {
    if (m.index > last) out.push({ text: masked.slice(last, m.index) });
    out.push({ text: m[0], pii: m[1] as PiiKind });
    last = m.index + m[0].length;
  }
  if (last < masked.length) out.push({ text: masked.slice(last) });
  return out;
}

/**
 * The raw text with each masked value marked. Masking only replaces values by tokens, so the plain runs of the masked
 * text appear in the raw text in the same order; what lies between two runs is the value a token replaced. A short run
 * (a space) can also occur inside a value, so each candidate position is tried until the rest of the text aligns.
 */
export function alignMask(raw: string, masked: string): Segment[] {
  const parts = tokenSegments(masked);
  const align = (i: number, at: number): Segment[] | null => {
    if (i === parts.length) return at === raw.length ? [] : null;
    const part = parts[i]!;
    if (!part.pii) {
      if (!raw.startsWith(part.text, at)) return null;
      const rest = align(i + 1, at + part.text.length);
      return rest && [{ text: part.text }, ...rest];
    }
    // A run of consecutive tokens covers one stretch of raw text, up to the next plain run.
    let j = i;
    while (j + 1 < parts.length && parts[j + 1]!.pii) j++;
    const next = parts[j + 1];
    if (!next) return at < raw.length ? [{ text: raw.slice(at), pii: part.pii }] : null;
    for (let end = raw.indexOf(next.text, at + 1); end >= 0; end = raw.indexOf(next.text, end + 1)) {
      const rest = align(j + 1, end);
      if (rest) return [{ text: raw.slice(at, end), pii: part.pii }, ...rest];
    }
    return null;
  };
  // Not a masking of this text: show it plain rather than guess.
  return align(0, 0) ?? [{ text: raw }];
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** The text with each theme's quote marked, first occurrence, without overlaps; quotes not found are left out. */
export function evidenceSegments(text: string, themes: { theme: ThemeId; polarity: Polarity; quote: string }[]): Segment[] {
  const spans: { start: number; end: number; theme: ThemeId; polarity: Polarity }[] = [];
  for (const t of themes) {
    const quote = squash(t.quote);
    if (!quote) continue;
    const start = text.indexOf(quote);
    if (start < 0) continue;
    const end = start + quote.length;
    if (spans.some((s) => start < s.end && end > s.start)) continue;
    spans.push({ start, end, theme: t.theme, polarity: t.polarity });
  }
  spans.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start > at) out.push({ text: text.slice(at, s.start) });
    out.push({ text: text.slice(s.start, s.end), theme: s.theme, polarity: s.polarity });
    at = s.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export interface LiveTrace {
  raw: Segment[];
  masked: string;
  maskedSegments: Segment[];
  pii: Partial<Record<PiiKind, number>>;
  precheck: Precheck;
  injection: boolean;
  classification: Classification | null;
  evidence: Segment[];
  status: "classified" | "queued" | "skipped";
  reasons: QueueReason[];
}

/** The pipeline's local steps on any text, with the keyword baseline in place of the model. */
export function traceLive(text: string): LiveTrace {
  const masked = mask(text);
  const check = precheck(text);
  const called = check.action === "send";
  const classification = called ? classifyBaseline(masked.text) : null;
  const injection = called && detectInjection(masked.text);
  const reasons: QueueReason[] = classification
    ? queueReasons(classification, injection, false)
    : check.action === "reject_too_long"
      ? ["too_long"]
      : [];
  return {
    raw: alignMask(text, masked.text),
    masked: masked.text,
    maskedSegments: tokenSegments(masked.text),
    pii: masked.counts,
    precheck: check,
    injection,
    classification,
    evidence: classification ? evidenceSegments(masked.text, classification.themes) : tokenSegments(masked.text),
    status: check.action === "skip_empty" ? "skipped" : reasons.length > 0 ? "queued" : "classified",
    reasons,
  };
}

export { MAX_REVIEW_CHARS };

export type CheckState = "pass" | "warn" | "stop" | "info";
export interface CheckLine {
  state: CheckState;
  text: string;
}

/** The contact tokens the output check looks for. */
const CONTACT_TOKEN = /\[(EMAIL|PHONE|CARD|IBAN|BOOKING_REF)\]/;

/**
 * What the trace says about validation, in order. A refusal carries no output: it is named before any claim of
 * success, and no quote is checked after it.
 */
export function validationChecks(r: InsightReview, llm: boolean): CheckLine[] {
  const t = r.trace;
  const refused = r.queue_reasons.includes("refusal");
  const rejected = r.queue_reasons.includes("invalid_output");
  const calls = llm && t ? t.attempts : 0;
  const lines: CheckLine[] = [];
  if (refused && calls === 1) {
    lines.push({ state: "stop", text: "The model refused to classify the review, so there is no output to validate" });
  } else {
    lines.push({
      state: "pass",
      text: llm && t?.model ? "Schema and enums: enforced by the API, then parsed again" : "Schema and enums: the baseline output is parsed and checked like a model output",
    });
  }
  if (calls > 0 && t?.first_try_valid === true) lines.push({ state: "pass", text: "Valid on the first attempt" });
  if (calls > 1 && t?.first_try_valid === false) {
    lines.push({ state: "warn", text: `Attempt 1 rejected: ${t.validation_errors.join("; ") || "an invalid output"}` });
    if (refused) lines.push({ state: "stop", text: "Sent back with these errors: the model refused the retry" });
    else if (rejected) lines.push({ state: "stop", text: `Sent back with these errors, rejected again: ${(t.retry_errors ?? []).join("; ") || "an invalid output"}` });
    else lines.push({ state: "pass", text: "Sent back with these errors: valid on the retry" });
  }
  if (refused) {
    lines.push({ state: "info", text: "The model returned no classification, so no quote is shown" });
  } else if (rejected) {
    lines.push({ state: "info", text: "No output passed validation, so no quote is shown" });
  } else {
    const found = r.themes.filter((m) => r.text.includes(m.quote.replace(/\s+/g, " ").trim())).length;
    lines.push({
      state: found === r.themes.length ? "pass" : "warn",
      text: r.themes.length === 0 ? "No theme, so no quote to check" : `${found} of ${r.themes.length} quotes found word for word in the review`,
    });
  }
  const tokens = [r.summary, ...r.themes.map((m) => m.quote)].some((s) => CONTACT_TOKEN.test(s));
  lines.push({ state: tokens ? "warn" : "pass", text: tokens ? "A token in the output" : "No personal data in the quotes or the summary" });
  return lines;
}
