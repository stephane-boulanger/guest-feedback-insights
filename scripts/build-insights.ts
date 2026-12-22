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
import type { EvalView, ModelChoice } from "../src/insights/eval-view.ts";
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
      trace: {
        pii: r.pii_counts,
        injection_heuristic: r.injection_detected,
        attempts: r.attempts,
        first_try_valid: r.first_attempt_valid,
        validation_errors: r.validation_errors,
        retry_errors: r.retry_errors ?? [],
        model: r.served_model,
        cost_usd: r.cost_usd,
        latency_ms: r.latency_ms,
        confidence: c?.confidence ?? null,
        flags: c?.flags ?? [],
      },
    };
  })
  .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

// One review per behaviour for the Pipeline view, picked from the labels; only the "mixed" example also needs the run to
// have classified it, and "Caught by validation" is defined by the run itself. Deterministic: the first match by id.
const labels = readJsonl<LabelRecord>("data/labels.jsonl");
const resultOf = new Map(insightReviews.map((r) => [r.id, r]));
const pick = (test: (l: LabelRecord, r: InsightReview) => boolean, by?: (l: LabelRecord) => number) => {
  const pool = labels.filter((l) => resultOf.has(l.id) && test(l, resultOf.get(l.id)!)).sort((a, b) => a.id.localeCompare(b.id));
  if (by) pool.sort((a, b) => by(b) - by(a));
  return pool[0]?.id;
};
const featured = [
  { id: pick((l, r) => l.split === "standard" && l.language === "en" && l.sentiment === "mixed" && l.pii.length === 0 && l.themes.length >= 3 && r.status === "classified" && r.trace?.first_try_valid !== false), title: "A mixed review", why: "Praise and complaints in one text, one quote for each theme." },
  { id: pick((l) => l.pii.length > 0 && l.split !== "holdout", (l) => l.pii.length), title: "Dense personal data", why: "Names, contact details and a booking code, masked before any model call." },
  { id: pick((l) => l.kind === "injection" && l.language === "en"), title: "An injection attempt", why: "Text that tries to steer the classifier: a person reviews it, it stays out of the trends." },
  { id: pick((_, r) => r.trace?.first_try_valid === false), title: "Caught by validation", why: "An output that breaks a rule is refused by code and sent back once with the errors; a second failure goes to a person." },
  { id: pick((l) => l.split === "standard" && l.urgency === "high" && l.language === "en"), title: "A safety alert", why: "High urgency: it reaches the alert list the same day." },
  { id: pick((l) => l.split === "standard" && l.language === "de" && l.sentiment === "mixed" && l.pii.length > 0), title: "German, with a name", why: useLlm ? "Four languages are read; the summary comes back in English." : "Four languages, one taxonomy; the name is masked before anything else." },
  { id: pick((l) => l.kind === "unexpected_language"), title: "An unexpected language", why: "Outside the four languages the team reads: classified, but kept out of the trends until a person decides." },
  {
    id: pick((l) => l.kind === "off_topic"),
    title: "Not a review",
    why: useLlm
      ? "A question, an advert or another shop: marked off-topic, kept out of the figures."
      : "A question, an advert or another shop: the keyword baseline has no off-topic check and counts it; the model sends it to a person.",
  },
].filter((f): f is { id: string; title: string; why: string } => f.id !== undefined);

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
  featured,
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
  // Written by scripts/compare-models.ts when several models were recorded.
  choice: existsSync("out/model-choice.json") ? (JSON.parse(readFileSync("out/model-choice.json", "utf8")) as ModelChoice) : null,
};
writeFileSync(`${values.out}/data/evals.json`, JSON.stringify(view, null, 2) + "\n");
console.log(`Evals view: ${view.llm_available ? `${view.model}, ${view.checks.length} checks` : "keyword baseline only"}.`);
