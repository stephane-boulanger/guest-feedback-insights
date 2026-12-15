// Builds the console's data file and the weekly digests from the pipeline results.
// LLM results come from recordings (replay, no network); without recordings the keyword baseline stands in, and
// the console says so. Deterministic: no clock in the output.
//
//   node scripts/build-insights.ts [--recordings recordings] [--model ...] [--effort ...]

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { baselineResult } from "../src/baseline/result.ts";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import { addDays, GROUP_NAME, HOTELS, PERIOD_START, WEEKS } from "../src/data/world.ts";
import { renderDigest } from "../src/digest/render.ts";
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
