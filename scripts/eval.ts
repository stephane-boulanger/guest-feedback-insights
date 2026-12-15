// Offline evaluation: the keyword baseline and the replayed LLM results against labels known by construction.
//
//   npm run eval                       replay the default model and effort, write docs/eval-report.md
//   npm run eval -- --strict           exit 1 when a threshold is missed or recordings are missing
//   npm run eval -- --model claude-haiku-5-5 --effort low --report out/eval-haiku.md
//
// No network, no key: LLM results come from recordings/ (see scripts/classify.ts).

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { classifyBaseline } from "../src/baseline/classify.ts";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import { buildChecks, renderMarkdown, systemMetrics, type EvalReport } from "../src/evals/report.ts";
import { costAndLatency, firstAttemptRejections, queueRate } from "../src/evals/metrics.ts";
import { precheck } from "../src/pipeline/guards.ts";
import { mask } from "../src/pipeline/mask.ts";
import { DEFAULT_EFFORT, DEFAULT_MODEL, ReplayClient, type Effort, type Recording } from "../src/pipeline/model.ts";
import { PROMPT_VERSION } from "../src/pipeline/prompt.ts";
import { runPipeline, type ReviewResult } from "../src/pipeline/run.ts";

const { values } = parseArgs({
  options: {
    model: { type: "string", default: DEFAULT_MODEL },
    effort: { type: "string", default: DEFAULT_EFFORT },
    recordings: { type: "string", default: "recordings" },
    report: { type: "string", default: "docs/eval-report.md" },
    json: { type: "string", default: "out/eval-report.json" },
    strict: { type: "boolean", default: false },
  },
});

const readJsonl = <T>(path: string): T[] =>
  readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);
const reviews = readJsonl<ReviewRecord>("data/reviews.jsonl");
const labels = readJsonl<LabelRecord>("data/labels.jsonl");

function baselineResult(review: ReviewRecord): ReviewResult {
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

/** Every personal-data string of the labels searched in every recorded request: the leak check on what was sent. */
function scanRecordings(dir: string, model: string): { found: number; files: number } | null {
  const path = `${dir}/${model}`;
  if (!existsSync(path)) return null;
  const pii = [...new Set(labels.flatMap((l) => l.pii))];
  let found = 0;
  let files = 0;
  for (const file of readdirSync(path).filter((f) => f.endsWith(".json"))) {
    files++;
    const recording = JSON.parse(readFileSync(`${path}/${file}`, "utf8")) as Recording;
    found += pii.filter((p) => recording.request_message.includes(p)).length;
  }
  return { found, files };
}

const baseline = new Map(reviews.map((r) => [r.id, baselineResult(r)]));
const effort = values.effort as Effort;
const replay = await runPipeline(reviews, { client: new ReplayClient(values.recordings, values.model, effort) }, 8);
const llmAvailable = replay.missingRecordings.length === 0 && replay.stopped === null;
const llm = new Map(replay.results.map((r) => [r.id, r]));
const piiScan = scanRecordings(values.recordings, values.model);

const baselineMetrics = systemMetrics("keyword baseline", baseline, labels);
const llmMetrics = llmAvailable ? systemMetrics(`${values.model} (${effort})`, llm, labels) : null;
const standardIds = new Set(labels.filter((l) => l.split === "standard").map((l) => l.id));
const queueReasons: Record<string, number> = {};
for (const r of replay.results) for (const q of r.queue_reasons) queueReasons[q] = (queueReasons[q] ?? 0) + 1;

const report: EvalReport = {
  generated_at: new Date().toISOString(),
  model: llmAvailable ? values.model : null,
  effort: llmAvailable ? effort : null,
  prompt_version: PROMPT_VERSION,
  llm_available: llmAvailable,
  llm_missing_recordings: replay.missingRecordings,
  checks: llmMetrics ? buildChecks(llmMetrics, baselineMetrics, llm, labels, piiScan) : [],
  llm: llmMetrics,
  baseline: baselineMetrics,
  operations: {
    cost: llmAvailable ? costAndLatency(replay.results) : null,
    queue_rate_standard: llmAvailable ? queueRate(replay.results.filter((r) => standardIds.has(r.id))) : null,
    queue_reasons: queueReasons,
    first_attempt_rejections: llmAvailable ? firstAttemptRejections(replay.results) : null,
    pii_in_recorded_requests: piiScan,
  },
};

for (const [path, content] of [
  [values.report, renderMarkdown(report)],
  [values.json, JSON.stringify(report, null, 2) + "\n"],
] as const) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

const misses = report.checks.filter((c) => c.pass === false);
console.log(
  llmAvailable
    ? `${report.checks.length} checks: ${report.checks.filter((c) => c.pass).length} pass, ${misses.length} miss, ` +
        `${report.checks.filter((c) => c.pass === null).length} not evaluable. Report: ${values.report}`
    : `LLM results not available (${replay.missingRecordings.length} reviews without recordings); baseline only. Report: ${values.report}`,
);
for (const m of misses) console.log(`  miss: ${m.metric}: ${m.value === null ? "n/a" : m.value.toFixed(3)} (${m.threshold})`);
if (values.strict && (!llmAvailable || misses.length > 0)) process.exit(1);
