// One offline evaluation: the keyword baseline and a replayed model run, scored against the labels.
// Shared by scripts/eval.ts (one model) and scripts/compare-models.ts (every recorded model).

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { baselineResult } from "../baseline/result.ts";
import type { LabelRecord, ReviewRecord } from "../data/types.ts";
import { ReplayClient, type Effort, type Recording } from "../pipeline/model.ts";
import { PROMPT_VERSION } from "../pipeline/prompt.ts";
import { runPipeline, type ReviewResult } from "../pipeline/run.ts";
import { costAndLatency, firstAttemptRejections, queueRate } from "./metrics.ts";
import { buildChecks, systemMetrics, type EvalReport } from "./report.ts";

export const readJsonl = <T>(path: string): T[] =>
  readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as T);

/** Every personal-data string of the labels searched in every recorded request: the leak check on what was sent. */
export function scanRecordings(dir: string, model: string, labels: LabelRecord[]): { found: number; files: number } | null {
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

export async function evaluate(options: {
  model: string;
  effort: Effort;
  recordings: string;
  reviews: ReviewRecord[];
  labels: LabelRecord[];
}): Promise<{ report: EvalReport; results: ReviewResult[] }> {
  const { model, effort, recordings, reviews, labels } = options;
  const baseline = new Map(reviews.map((r) => [r.id, baselineResult(r)]));
  const replay = await runPipeline(reviews, { client: new ReplayClient(recordings, model, effort) }, 8);
  const llmAvailable = replay.missingRecordings.length === 0 && replay.stopped === null;
  const llm = new Map(replay.results.map((r) => [r.id, r]));
  const piiScan = scanRecordings(recordings, model, labels);

  const baselineMetrics = systemMetrics("keyword baseline", baseline, labels);
  const llmMetrics = llmAvailable ? systemMetrics(`${model} (${effort})`, llm, labels) : null;
  const standardIds = new Set(labels.filter((l) => l.split === "standard").map((l) => l.id));
  const queueReasons: Record<string, number> = {};
  for (const r of replay.results) for (const q of r.queue_reasons) queueReasons[q] = (queueReasons[q] ?? 0) + 1;

  const report: EvalReport = {
    model: llmAvailable ? model : null,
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
  return { report, results: replay.results };
}
