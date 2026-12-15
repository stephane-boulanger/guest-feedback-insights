// Builds the console's data file and the weekly digests from the pipeline results.
// LLM results come from recordings (replay, no network); without recordings the keyword baseline stands in, and
// the console says so. Deterministic: no clock in the output.
//
//   node scripts/build-insights.ts [--recordings recordings] [--model ...] [--effort ...]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { baselineResult } from "../src/baseline/result.ts";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import { addDays, GROUP_NAME, HOTELS, PERIOD_START, WEEKS } from "../src/data/world.ts";
import { renderDigest } from "../src/digest/render.ts";
import type { EvalReport, SystemMetrics } from "../src/evals/report.ts";
import type { EvalView } from "../src/insights/eval-view.ts";
import type { InsightReview, Insights } from "../src/insights/aggregate.ts";
import { DEFAULT_EFFORT, DEFAULT_MODEL, ReplayClient, type Effort } from "../src/pipeline/model.ts";
import { PROMPT_VERSION } from "../src/pipeline/prompt.ts";
import { runPipeline, type ReviewResult } from "../src/pipeline/run.ts";
import { THEMES } from "../src/taxonomy.ts";

const { values } = parseArgs({
  options: {
    recordings: { type: "string", default: "recordings" },
    model: { type: "string", default: DEFAULT_MODEL },
    effort: { type: "string", default: DEFAULT_EFFORT },
    out: { type: "string", default: "console/public" },
  },
});

const readJsonl = <T>(path: string): T[] =>
  readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
const reviews = readJsonl<ReviewRecord>("data/reviews.jsonl");
const languageOf = new Map(readJsonl<LabelRecord>("data/labels.jsonl").map((l) => [l.id, l.language]));

const replay = await runPipeline(reviews, { client: new ReplayClient(values.recordings, values.model, values.effort as Effort) }, 8);
const useLlm = replay.missingRecordings.length === 0 && replay.stopped === null;
const results: ReviewResult[] = useLlm ? replay.results : reviews.map(baselineResult);

const dayMs = 86_400_000;
const weekOf = (date: string) => Math.floor((Date.parse(date) - Date.parse(PERIOD_START)) / (7 * dayMs)) + 1;
const byId = new Map(reviews.map((r) => [r.id, r]));

const insightReviews: InsightReview[] = results
  .filter((r) => byId.has(r.id))
  .map((r) => {
    const c = r.classification;
    return {
      id: r.id,
      hotel_id: r.hotel_id,
      date: r.date,
      week: Math.min(WEEKS, Math.max(1, weekOf(r.date))),
      rating: r.rating,
      status: r.status,
      // The baseline does not detect unsupported languages reliably; it reports its own guess either way.
      language: c?.language ?? (r.status === "skipped" ? null : (languageOf.get(r.id) ?? null)),
      sentiment: c?.sentiment ?? null,
      urgency: c?.urgency ?? null,
      themes: c?.themes ?? [],
      summary: c?.summary_en ?? "",
      queue_reasons: r.queue_reasons,
      text: r.masked_text,
    };
  })
  .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

const insights: Insights = {
  source: {
    kind: useLlm ? "llm" : "baseline",
    model: useLlm ? values.model : null,
    effort: useLlm ? values.effort : null,
    prompt_version: PROMPT_VERSION,
  },
  group: GROUP_NAME,
  period: { start: PERIOD_START, week_starts: Array.from({ length: WEEKS }, (_, i) => addDays(PERIOD_START, i * 7)) },
  hotels: HOTELS.map(({ id, name, city }) => ({ id, name, city })),
  themes: THEMES.map((t) => ({ id: t.id, label: t.label })),
  reviews: insightReviews,
};

mkdirSync(`${values.out}/data`, { recursive: true });
mkdirSync(`${values.out}/digest`, { recursive: true });
writeFileSync(`${values.out}/data/insights.json`, JSON.stringify(insights) + "\n");
for (let week = 1; week <= WEEKS; week++) {
  writeFileSync(`${values.out}/digest/week-${String(week).padStart(2, "0")}.html`, renderDigest(insights, week));
}
console.log(
  `Insights from ${useLlm ? `${values.model} (${values.effort}, replayed)` : `the keyword baseline (${replay.missingRecordings.length} reviews without recordings)`}: ` +
    `${insightReviews.length} reviews, ${WEEKS} digests in ${values.out}/`,
);

// The Evals view: a projection of the offline evaluation report (run `npm run eval` first).
const reportPath = "out/eval-report.json";
if (!existsSync(reportPath)) {
  console.error(`Missing ${reportPath}: run npm run eval first.`);
  process.exit(1);
}
const report = JSON.parse(readFileSync(reportPath, "utf8")) as EvalReport;
const METRICS: [string, string, string, (m: SystemMetrics) => number | null][] = [
  ["themes_standard", "Themes micro-F1", "standard", (m) => m.themes.standard.micro.f1],
  ["themes_adversarial", "Themes micro-F1", "adversarial", (m) => m.themes.adversarial.micro.f1],
  ["themes_holdout", "Themes micro-F1", "hold-out", (m) => m.themes.holdout.micro.f1],
  ["polarity", "Theme polarity agreement", "standard", (m) => m.polarity.value],
  ["sentiment_accuracy", "Sentiment accuracy", "standard", (m) => m.sentiment.accuracy.value],
  ["sentiment_macro_f1", "Sentiment macro-F1", "standard", (m) => m.sentiment.macroF1],
  ["urgency_recall", "High-urgency recall", "all labelled", (m) => m.urgencyHigh.recall.value],
  ["urgency_precision", "High-urgency precision", "all labelled", (m) => m.urgencyHigh.precision.value],
  ["language", "Language accuracy", "standard and hold-out", (m) => m.language.value],
];
const view: EvalView = {
  model: report.model,
  effort: report.effort,
  prompt_version: report.prompt_version,
  llm_available: report.llm_available,
  missing_recordings: report.llm_missing_recordings.length,
  metrics: METRICS.map(([id, label, population, read]) => ({
    id,
    label,
    population,
    baseline: read(report.baseline),
    model: report.llm ? read(report.llm) : null,
  })),
  checks: report.checks.map(({ id, metric, value, detail, threshold, pass }) => ({ id, metric, value, detail, threshold, pass })),
  operations: {
    called: report.operations.cost?.called ?? null,
    mean_usd: report.operations.cost?.meanUsd ?? null,
    total_usd: report.operations.cost?.totalUsd ?? null,
    p50_ms: report.operations.cost?.p50Ms ?? null,
    p95_ms: report.operations.cost?.p95Ms ?? null,
    queue_rate: report.operations.queue_rate_standard?.value ?? null,
    first_attempt_rejections: report.operations.first_attempt_rejections?.value ?? null,
    pii_found_in_requests: report.operations.pii_in_recorded_requests?.found ?? null,
  },
};
writeFileSync(`${values.out}/data/evals.json`, JSON.stringify(view, null, 2) + "\n");
console.log(`Evals view: ${view.llm_available ? `${view.model}, ${view.checks.length} checks` : "keyword baseline only"}.`);
