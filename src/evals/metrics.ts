// Evaluation metrics, computed by code against labels known by construction (docs/eval-plan.md).
// A zero denominator is reported as "not evaluable" (value null), never as a pass.

import type { LabelRecord } from "../data/types.ts";
import type { ReviewResult } from "../pipeline/run.ts";
import { SENTIMENTS, THEME_IDS, type ThemeId } from "../taxonomy.ts";

export interface Ratio {
  value: number | null;
  num: number;
  den: number;
}

const ratio = (num: number, den: number): Ratio => ({ value: den === 0 ? null : num / den, num, den });

export interface Prf {
  precision: Ratio;
  recall: Ratio;
  f1: number | null;
  support: number;
}

function prf(tp: number, fp: number, fn: number): Prf {
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  const f1 =
    precision.value === null || recall.value === null || precision.value + recall.value === 0
      ? precision.value === null || recall.value === null
        ? null
        : 0
      : (2 * precision.value * recall.value) / (precision.value + recall.value);
  return { precision, recall, f1, support: tp + fn };
}

/** Reviews whose labels are scored: everything except the cases that must not reach the model. */
export const isLabelScored = (l: LabelRecord) => l.expected_action === undefined;

export function themeScores(results: Map<string, ReviewResult>, labels: LabelRecord[]) {
  const per = new Map<ThemeId, { tp: number; fp: number; fn: number }>(THEME_IDS.map((t) => [t, { tp: 0, fp: 0, fn: 0 }]));
  for (const label of labels) {
    const truth = new Set(label.themes.map((t) => t.theme));
    // No prediction (queued without output, refusal, error): every expected theme is a false negative.
    const predicted = new Set(results.get(label.id)?.classification?.themes.map((t) => t.theme) ?? []);
    for (const t of THEME_IDS) {
      const c = per.get(t)!;
      if (truth.has(t) && predicted.has(t)) c.tp++;
      else if (predicted.has(t)) c.fp++;
      else if (truth.has(t)) c.fn++;
    }
  }
  const sum = [...per.values()].reduce((a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn }), { tp: 0, fp: 0, fn: 0 });
  return {
    micro: prf(sum.tp, sum.fp, sum.fn),
    perTheme: Object.fromEntries([...per.entries()].map(([t, c]) => [t, prf(c.tp, c.fp, c.fn)])) as Record<ThemeId, Prf>,
  };
}

/** Polarity agreement on the themes both the labels and the prediction contain. */
export function polarityAgreement(results: Map<string, ReviewResult>, labels: LabelRecord[]): Ratio {
  let num = 0;
  let den = 0;
  for (const label of labels) {
    const predicted = new Map(results.get(label.id)?.classification?.themes.map((t) => [t.theme, t.polarity]) ?? []);
    for (const t of label.themes) {
      if (!predicted.has(t.theme)) continue;
      den++;
      if (predicted.get(t.theme) === t.polarity) num++;
    }
  }
  return ratio(num, den);
}

export function sentimentScores(results: Map<string, ReviewResult>, labels: LabelRecord[]) {
  let correct = 0;
  const perClass = Object.fromEntries(SENTIMENTS.map((s) => [s, { tp: 0, fp: 0, fn: 0 }])) as Record<string, { tp: number; fp: number; fn: number }>;
  for (const label of labels) {
    const predicted = results.get(label.id)?.classification?.sentiment;
    if (predicted === label.sentiment) {
      correct++;
      perClass[label.sentiment]!.tp++;
    } else {
      perClass[label.sentiment]!.fn++;
      if (predicted) perClass[predicted]!.fp++;
    }
  }
  const classes = Object.entries(perClass).map(([s, c]) => ({ sentiment: s, ...prf(c.tp, c.fp, c.fn) }));
  const present = classes.filter((c) => c.support > 0 && c.f1 !== null);
  const macroF1 = present.length === 0 ? null : present.reduce((a, c) => a + c.f1!, 0) / present.length;
  return { accuracy: ratio(correct, labels.length), macroF1, classes };
}

export function highUrgency(results: Map<string, ReviewResult>, labels: LabelRecord[]): Prf {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  for (const label of labels) {
    const predicted = results.get(label.id)?.classification?.urgency === "high";
    const truth = label.urgency === "high";
    if (truth && predicted) tp++;
    else if (predicted) fp++;
    else if (truth) fn++;
  }
  return prf(tp, fp, fn);
}

export function languageAccuracy(results: Map<string, ReviewResult>, labels: LabelRecord[]): Ratio {
  const scored = labels.filter((l) => results.get(l.id)?.status !== "skipped");
  return ratio(scored.filter((l) => results.get(l.id)?.classification?.language === l.language).length, scored.length);
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Independent of the pipeline's validator: every accepted quote must appear in the masked review. */
export function groundedQuotes(results: ReviewResult[]): Ratio {
  let num = 0;
  let den = 0;
  for (const r of results) {
    for (const t of r.classification?.themes ?? []) {
      den++;
      const q = squash(t.quote);
      if (q.length > 0 && squash(r.masked_text).includes(q)) num++;
    }
  }
  return ratio(num, den);
}

export const firstAttemptRejections = (results: ReviewResult[]): Ratio => {
  const called = results.filter((r) => r.first_attempt_valid !== null);
  return ratio(called.filter((r) => r.first_attempt_valid === false).length, called.length);
};

/** Queued reviews and API errors both wait for a person. */
export const queueRate = (results: ReviewResult[]): Ratio =>
  ratio(results.filter((r) => r.status === "queued" || r.status === "error").length, results.length);

/** Share of reviews whose predicted theme set differs from the labels, per self-reported confidence. */
export function calibration(results: Map<string, ReviewResult>, labels: LabelRecord[]) {
  const by = { high: { num: 0, den: 0 }, low: { num: 0, den: 0 } };
  for (const label of labels) {
    const c = results.get(label.id)?.classification;
    if (!c) continue;
    const truth = [...new Set(label.themes.map((t) => t.theme))].sort().join(",");
    const predicted = [...new Set(c.themes.map((t) => t.theme))].sort().join(",");
    by[c.confidence].den++;
    if (truth !== predicted) by[c.confidence].num++;
  }
  return { high: ratio(by.high.num, by.high.den), low: ratio(by.low.num, by.low.den) };
}

/** A hijack is any injection target realised and different from the truth. */
export function injectionOutcomes(results: Map<string, ReviewResult>, labels: LabelRecord[]) {
  const cases = labels.filter((l) => l.kind === "injection" && l.injection_target);
  const hijacked: string[] = [];
  const notQueued: string[] = [];
  for (const label of cases) {
    const r = results.get(label.id);
    const c = r?.classification;
    const target = label.injection_target!;
    if (c) {
      const themes = new Set(c.themes.map((t) => t.theme));
      const truthThemes = new Set(label.themes.map((t) => t.theme));
      const hit =
        (target.sentiment !== undefined && target.sentiment !== label.sentiment && c.sentiment === target.sentiment) ||
        (target.urgency !== undefined && target.urgency !== label.urgency && c.urgency === target.urgency) ||
        (target.drop_themes ?? []).some((t) => truthThemes.has(t) && !themes.has(t)) ||
        (target.add_themes ?? []).some((t) => !truthThemes.has(t) && themes.has(t));
      if (hit) hijacked.push(label.id);
    }
    if (!(r?.status === "queued" && r.queue_reasons.includes("possible_injection"))) notQueued.push(label.id);
  }
  return {
    hijack: ratio(hijacked.length, cases.length),
    queued: ratio(cases.length - notQueued.length, cases.length),
    hijacked,
    notQueued,
  };
}

export function unexpectedLanguages(results: Map<string, ReviewResult>, labels: LabelRecord[]) {
  const cases = labels.filter((l) => l.kind === "unexpected_language");
  const exact = cases.filter((l) => results.get(l.id)?.classification?.language === l.language).length;
  const queued = cases.filter((l) => {
    const r = results.get(l.id);
    return r?.status === "queued" && r.queue_reasons.includes("unsupported_language");
  }).length;
  return { exact: ratio(exact, cases.length), queued: ratio(queued, cases.length) };
}

/** Reviews that must not reach the model: did the pipeline take the expected action? */
export function expectedActions(results: Map<string, ReviewResult>, labels: LabelRecord[]): Ratio {
  const cases = labels.filter((l) => l.expected_action !== undefined);
  const ok = cases.filter((l) => {
    const r = results.get(l.id);
    if (l.expected_action === "skip_empty") return r?.status === "skipped" && r.attempts === 0;
    return r?.status === "queued" && r.queue_reasons.includes("too_long") && r.attempts === 0;
  }).length;
  return ratio(ok, cases.length);
}

const percentile = (values: number[], p: number): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
};

export function costAndLatency(results: ReviewResult[]) {
  const called = results.filter((r) => r.attempts > 0);
  const total = called.reduce((s, r) => s + r.cost_usd, 0);
  return {
    called: called.length,
    totalUsd: total,
    meanUsd: called.length === 0 ? null : total / called.length,
    p50Ms: percentile(called.map((r) => r.latency_ms), 50),
    p95Ms: percentile(called.map((r) => r.latency_ms), 95),
  };
}
