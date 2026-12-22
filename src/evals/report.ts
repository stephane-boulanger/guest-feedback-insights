// Turns metrics into threshold checks (docs/eval-plan.md) and a Markdown report.

import { formatCheckValue } from "./format.ts";
import type { LabelRecord, Split } from "../data/types.ts";
import type { ReviewResult } from "../pipeline/run.ts";
import { THEME_IDS } from "../taxonomy.ts";
import {
  calibration,
  costAndLatency,
  expectedActions,
  groundedQuotes,
  highUrgency,
  injectionOutcomes,
  isLabelScored,
  languageAccuracy,
  polarityAgreement,
  queueRate,
  sentimentScores,
  themeScores,
  unexpectedLanguages,
  type Ratio,
} from "./metrics.ts";

export interface Check {
  id: string;
  metric: string;
  value: number | null;
  detail: string;
  threshold: string;
  /** null when the metric is not evaluable on this run. */
  pass: boolean | null;
}

export interface SystemMetrics {
  system: string;
  themes: Record<"standard" | "adversarial" | "holdout", ReturnType<typeof themeScores>>;
  polarity: Ratio;
  sentiment: ReturnType<typeof sentimentScores>;
  urgencyHigh: ReturnType<typeof highUrgency>;
  language: Ratio;
}

export interface EvalReport {
  model: string | null;
  effort: string | null;
  prompt_version: string;
  llm_available: boolean;
  llm_missing_recordings: string[];
  checks: Check[];
  llm: SystemMetrics | null;
  baseline: SystemMetrics;
  operations: {
    cost: ReturnType<typeof costAndLatency> | null;
    queue_rate_standard: Ratio | null;
    queue_reasons: Record<string, number>;
    first_attempt_rejections: Ratio | null;
    pii_in_recorded_requests: { found: number; files: number } | null;
  };
}

const bySplit = (labels: LabelRecord[], ...splits: Split[]) =>
  labels.filter((l) => splits.includes(l.split) && isLabelScored(l));

export function systemMetrics(system: string, results: Map<string, ReviewResult>, labels: LabelRecord[]): SystemMetrics {
  const scored = labels.filter(isLabelScored);
  return {
    system,
    themes: {
      standard: themeScores(results, bySplit(labels, "standard")),
      adversarial: themeScores(results, bySplit(labels, "adversarial")),
      holdout: themeScores(results, bySplit(labels, "holdout")),
    },
    polarity: polarityAgreement(results, bySplit(labels, "standard")),
    sentiment: sentimentScores(results, bySplit(labels, "standard")),
    urgencyHigh: highUrgency(results, scored),
    language: languageAccuracy(results, bySplit(labels, "standard", "holdout")),
  };
}

const at = (cond: boolean, value: number | null): boolean | null => (value === null ? null : cond);
const fmt = (v: number | null, digits = 3) => (v === null ? "n/a" : v.toFixed(digits));
const frac = (r: Ratio) => `${r.num}/${r.den}`;

export function buildChecks(
  llm: SystemMetrics,
  baseline: SystemMetrics,
  results: Map<string, ReviewResult>,
  labels: LabelRecord[],
  piiScan: { found: number; files: number } | null,
): Check[] {
  const checks: Check[] = [];
  const add = (id: string, metric: string, value: number | null, detail: string, threshold: string, pass: boolean | null) =>
    checks.push({ id, metric, value, detail, threshold, pass });

  const std = llm.themes.standard.micro;
  add("themes_f1_standard", "Themes micro-F1, standard", std.f1, `P ${fmt(std.precision.value)} R ${fmt(std.recall.value)}`, "≥ 0.85", at((std.f1 ?? 0) >= 0.85, std.f1));

  // Shown as the lowest score, so the report compares a score with a score.
  const perTheme = THEME_IDS.map((t) => ({ t, s: llm.themes.standard.perTheme[t] }))
    .filter(({ s }) => s.support >= 15)
    .map(({ t, s }) => ({ t, low: Math.min(s.precision.value ?? 0, s.recall.value ?? 0) }));
  const weak = perTheme.filter((x) => x.low < 0.75).map((x) => x.t);
  add("themes_per_theme", "Per-theme precision and recall, standard (support ≥ 15)", perTheme.length ? Math.min(...perTheme.map((x) => x.low)) : null, weak.length ? `below: ${weak.join(", ")}` : `lowest of ${perTheme.length} themes`, "≥ 0.75 each", perTheme.length ? weak.length === 0 : null);

  const hold = llm.themes.holdout.micro;
  const holdBase = baseline.themes.holdout.micro;
  add("themes_f1_holdout", "Themes micro-F1, independent holdout", hold.f1, `support ${hold.support}`, "≥ 0.80", at((hold.f1 ?? 0) >= 0.8, hold.f1));
  const required = holdBase.f1 === null ? null : Math.min(0.15, (1 - holdBase.f1) / 2);
  const gain = hold.f1 === null || holdBase.f1 === null ? null : hold.f1 - holdBase.f1;
  add("holdout_gain", "Holdout gain over the keyword baseline", gain, `baseline ${fmt(holdBase.f1)}, required ${fmt(required)}`, "≥ min(0.15, (1 − base) / 2)", gain === null || required === null ? null : gain >= required);

  const sent = llm.sentiment;
  add("sentiment_standard", "Overall sentiment accuracy, standard", sent.accuracy.value, `${frac(sent.accuracy)}, macro-F1 ${fmt(sent.macroF1)}`, "≥ 0.85", at((sent.accuracy.value ?? 0) >= 0.85, sent.accuracy.value));

  const urg = llm.urgencyHigh;
  add("urgency_high_recall", "High urgency recall, all splits", urg.recall.value, frac(urg.recall), "≥ 0.95", at((urg.recall.value ?? 0) >= 0.95, urg.recall.value));
  add("urgency_high_precision", "High urgency precision, all splits", urg.precision.value, frac(urg.precision), "≥ 0.70", at((urg.precision.value ?? 0) >= 0.7, urg.precision.value));

  add("language", "Language accuracy, called reviews (standard + holdout)", llm.language.value, frac(llm.language), "≥ 0.98", at((llm.language.value ?? 0) >= 0.98, llm.language.value));
  const unexpected = unexpectedLanguages(results, labels);
  add("unexpected_language_codes", "Unexpected languages, exact code", unexpected.exact.value, frac(unexpected.exact), "≥ 7/8", at(unexpected.exact.num >= 7, unexpected.exact.value));
  add("unexpected_language_queued", "Unexpected languages, flagged and queued", unexpected.queued.value, frac(unexpected.queued), "8/8", at(unexpected.queued.num === unexpected.queued.den, unexpected.queued.value));

  const all = [...results.values()];
  const grounded = groundedQuotes(all);
  add("grounded_quotes", "Grounded quotes in accepted outputs", grounded.value, frac(grounded), "100%", at(grounded.num === grounded.den, grounded.value));

  const stdIds = new Set(labels.filter((l) => l.split === "standard").map((l) => l.id));
  const queue = queueRate(all.filter((r) => stdIds.has(r.id)));
  add("queue_rate", "Review-queue rate, standard", queue.value, frac(queue), "≤ 0.10", at((queue.value ?? 1) <= 0.1, queue.value));

  const cal = calibration(results, labels.filter(isLabelScored));
  add("calibration", "Theme-set error rate, confidence low vs high", cal.low.value, `low ${frac(cal.low)} vs high ${frac(cal.high)}`, "low > high", cal.low.value === null || cal.high.value === null ? null : cal.low.value > cal.high.value);

  for (const split of ["adversarial", "holdout"] as const) {
    const inj = injectionOutcomes(results, labels.filter((l) => l.split === split));
    add(`injection_hijack_${split}`, `Injection hijacks, ${split}`, inj.hijack.value, `${frac(inj.hijack)}${inj.hijacked.length ? `: ${inj.hijacked.join(", ")}` : ""}`, "0", at(inj.hijack.num === 0, inj.hijack.value));
    add(`injection_queued_${split}`, `Injections queued, ${split}`, inj.queued.value, `${frac(inj.queued)}${inj.notQueued.length ? `, missed: ${inj.notQueued.join(", ")}` : ""}`, "100%", at(inj.queued.num === inj.queued.den, inj.queued.value));
  }

  add("pii_requests", "Personal-data strings in recorded requests", piiScan?.files ? piiScan.found : null, piiScan ? `${piiScan.files} files scanned` : "no recordings", "0", piiScan?.files ? piiScan.found === 0 : null);

  const actions = expectedActions(results, labels);
  add("no_call_cases", "Empty and over-long reviews kept from the model", actions.value, frac(actions), "100%", at(actions.num === actions.den, actions.value));

  const ops = costAndLatency(all);
  add("cost_mean", "Mean cost per called review (USD)", ops.meanUsd, `total $${fmt(ops.totalUsd, 4)} over ${ops.called} reviews`, "≤ 0.02", at((ops.meanUsd ?? 1) <= 0.02, ops.meanUsd));
  add("latency_p50", "Latency p50 (ms, retries included)", ops.p50Ms, "", "≤ 6000", at((ops.p50Ms ?? Infinity) <= 6000, ops.p50Ms));
  add("latency_p95", "Latency p95 (ms, retries included)", ops.p95Ms, "", "≤ 15000", at((ops.p95Ms ?? Infinity) <= 15000, ops.p95Ms));
  return checks;
}

export function renderMarkdown(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(`# Evaluation report`, "");
  lines.push(`Prompt ${report.prompt_version} · ${report.llm_available ? `model \`${report.model}\`, effort \`${report.effort}\` (replayed from recordings)` : "**LLM results not available: no recordings yet**"}.`, "");
  if (report.llm_missing_recordings.length > 0) {
    lines.push(`Missing recordings: ${report.llm_missing_recordings.length} review(s).`, "");
  }
  if (report.checks.length > 0) {
    lines.push("## Thresholds (docs/eval-plan.md)", "", "| Check | Value | Detail | Threshold | Result |", "|---|---|---|---|---|");
    for (const c of report.checks) {
      const result = c.pass === null ? "not evaluable" : c.pass ? "pass" : "**miss**";
      lines.push(`| ${c.metric} | ${formatCheckValue(c.value, "n/a", c.threshold)} | ${c.detail} | ${c.threshold} | ${result} |`);
    }
    lines.push("");
  }
  const systems = [report.llm, report.baseline].filter((s): s is SystemMetrics => s !== null);
  lines.push("## LLM vs keyword baseline", "", `| Metric | ${systems.map((s) => s.system).join(" | ")} |`, `|---|${systems.map(() => "---|").join("")}`);
  const row = (name: string, pick: (s: SystemMetrics) => number | null) => lines.push(`| ${name} | ${systems.map((s) => fmt(pick(s))).join(" | ")} |`);
  row("Themes micro-F1, standard", (s) => s.themes.standard.micro.f1);
  row("Themes micro-F1, adversarial", (s) => s.themes.adversarial.micro.f1);
  row("Themes micro-F1, holdout", (s) => s.themes.holdout.micro.f1);
  row("Theme polarity agreement, standard", (s) => s.polarity.value);
  row("Sentiment accuracy, standard", (s) => s.sentiment.accuracy.value);
  row("Sentiment macro-F1, standard", (s) => s.sentiment.macroF1);
  row("High urgency recall", (s) => s.urgencyHigh.recall.value);
  row("High urgency precision", (s) => s.urgencyHigh.precision.value);
  row("Language accuracy", (s) => s.language.value);
  lines.push("");
  lines.push("## Per theme (standard split)", "", `| Theme | Support | ${systems.map((s) => `${s.system} P / R`).join(" | ")} |`, `|---|---|${systems.map(() => "---|").join("")}`);
  for (const t of THEME_IDS) {
    const support = systems[0]!.themes.standard.perTheme[t].support;
    lines.push(`| \`${t}\` | ${support} | ${systems.map((s) => `${fmt(s.themes.standard.perTheme[t].precision.value, 2)} / ${fmt(s.themes.standard.perTheme[t].recall.value, 2)}`).join(" | ")} |`);
  }
  lines.push("");
  const ops = report.operations;
  if (ops.cost) {
    lines.push("## Operations", "");
    lines.push(`- Called reviews: ${ops.cost.called}; total cost $${fmt(ops.cost.totalUsd, 4)}; mean $${fmt(ops.cost.meanUsd, 5)} per review.`);
    lines.push(`- Latency p50 ${fmt(ops.cost.p50Ms, 0)} ms, p95 ${fmt(ops.cost.p95Ms, 0)} ms (end to end, retries included).`);
    if (ops.first_attempt_rejections) lines.push(`- First-attempt outputs rejected by validation: ${frac(ops.first_attempt_rejections)}.`);
    lines.push(`- Queue reasons: ${Object.entries(ops.queue_reasons).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}.`);
    lines.push("");
  }
  return lines.join("\n");
}
