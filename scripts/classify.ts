// Classifies the dataset. Replay (offline, no key) by default; record mode calls the API under a hard cap.
//
//   node scripts/classify.ts [--split standard,adversarial,holdout] [--model claude-opus-5-5] [--effort low]
//   node scripts/classify.ts --mode record --max-usd 15      (needs ANTHROPIC_API_KEY or an `ant auth login` profile)
//   node scripts/classify.ts --mode fill --max-usd 1         (replays what is recorded, calls the API for the rest)
//
// Exit codes: 0 done, 2 missing recordings in replay, 3 persistent API error, 4 budget cap reached, 1 other.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseArgs } from "node:util";
import type { LabelRecord, ReviewRecord, Split } from "../src/data/types.ts";
import {
  AnthropicClient,
  FillClient,
  DEFAULT_EFFORT,
  DEFAULT_MODEL,
  RecordingClient,
  ReplayClient,
  type Effort,
  type ModelClient,
} from "../src/pipeline/model.ts";
import { Budget, PRICES, PRICES_AS_OF } from "../src/pipeline/pricing.ts";
import { PROMPT_VERSION } from "../src/pipeline/prompt.ts";
import { runPipeline } from "../src/pipeline/run.ts";
import { openStore, saveRun } from "../src/pipeline/store.ts";

const { values } = parseArgs({
  options: {
    mode: { type: "string", default: "replay" },
    model: { type: "string", default: DEFAULT_MODEL },
    effort: { type: "string", default: DEFAULT_EFFORT },
    split: { type: "string", default: "standard,adversarial,holdout" },
    ids: { type: "string" },
    "max-usd": { type: "string" },
    concurrency: { type: "string", default: "4" },
    recordings: { type: "string", default: "recordings" },
    db: { type: "string", default: "out/insights.db" },
    out: { type: "string" },
  },
});

const readJsonl = <T>(path: string): T[] =>
  readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);

const splits = new Set(values.split.split(",") as Split[]);
const ids = values.ids ? new Set(values.ids.split(",")) : null;
const splitOf = new Map(readJsonl<LabelRecord>("data/labels.jsonl").map((l) => [l.id, l.split]));
const reviews = readJsonl<ReviewRecord>("data/reviews.jsonl").filter(
  (r) => splits.has(splitOf.get(r.id)!) && (!ids || ids.has(r.id)),
);

const model = values.model;
const effort = values.effort as Effort;
let client: ModelClient;
let budget: Budget | undefined;
if (values.mode === "record" || values.mode === "fill") {
  const cap = Number(values["max-usd"]);
  if (!Number.isFinite(cap) || cap <= 0) {
    console.error(`${values.mode} mode calls the API and spends money: pass --max-usd <cap>.`);
    process.exit(1);
  }
  if (!PRICES[model]) {
    console.error(`No price for ${model} in src/pipeline/pricing.ts: add it before spending money.`);
    process.exit(1);
  }
  budget = new Budget(cap);
  const recording = new RecordingClient(new AnthropicClient(model, effort), values.recordings);
  // fill: replay what is recorded, call the API only for what is missing (an interrupted run, a changed retry).
  client = values.mode === "fill" ? new FillClient(new ReplayClient(values.recordings, model, effort), recording) : recording;
  console.log(`${values.mode} mode: ${reviews.length} reviews, ${model} effort ${effort}, cap $${cap}, prices as of ${PRICES_AS_OF}.`);
} else if (values.mode === "replay") {
  client = new ReplayClient(values.recordings, model, effort);
} else {
  console.error(`Unknown mode ${values.mode}; use replay, record or fill.`);
  process.exit(1);
}

const startedAt = new Date().toISOString();
const summary = await runPipeline(reviews, { client, budget }, Number(values.concurrency));
const cost = summary.results.reduce((s, r) => s + r.cost_usd, 0);

const runId = `${startedAt.replace(/[:.]/g, "-")}-${model}-${effort}`;
const db = openStore(values.db);
saveRun(
  db,
  {
    id: runId,
    started_at: startedAt,
    mode: values.mode as "replay" | "record" | "fill",
    model,
    effort,
    prompt_version: PROMPT_VERSION,
    reviews: summary.results.length,
    cost_usd: cost,
    stopped: summary.stopped,
  },
  summary.results,
);
const outPath = values.out ?? `out/results-${model}-${effort}.jsonl`;
mkdirSync("out", { recursive: true });
writeFileSync(outPath, summary.results.map((r) => JSON.stringify(r)).join("\n") + "\n");

const count = (status: string) => summary.results.filter((r) => r.status === status).length;
console.log(
  `${summary.results.length}/${reviews.length} processed: ${count("classified")} classified, ${count("queued")} queued, ` +
    `${count("skipped")} skipped, ${count("error")} errors; cost $${cost.toFixed(4)}; run ${runId}; results ${outPath}`,
);
// The cap counts more than the billed cost: a call that failed in transit keeps its whole reservation, in case it was billed.
if (budget) console.log(`Counted against the $${budget.capUsd} cap: $${budget.spentUsd.toFixed(4)}.`);
if (count("error") > 0) console.log(`${count("error")} API errors are in the review queue (status error, reason api_error).`);

if (summary.missingRecordings.length > 0) {
  console.error(`Missing recordings (${summary.missingRecordings.length}): ${summary.missingRecordings.join(", ")}`);
  process.exit(2);
}
if (summary.stopped) {
  console.error(`Run stopped: ${summary.stopped}`);
  process.exit(summary.stopped.startsWith("BudgetExceededError") ? 4 : 3);
}
