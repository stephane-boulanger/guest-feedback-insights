// Offline evaluation: the keyword baseline and the replayed LLM results against labels known by construction.
//
//   npm run eval                       replay the default model and effort, write docs/eval-report.md
//   npm run eval -- --strict           exit 1 when a threshold is missed or recordings are missing
//   npm run eval -- --model claude-sonnet-5-5 --effort low --report out/eval-sonnet.md
//
// No network, no key: LLM results come from recordings/ (see scripts/classify.ts).

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import { evaluate, readJsonl } from "../src/evals/evaluate.ts";
import { renderMarkdown } from "../src/evals/report.ts";
import { DEFAULT_EFFORT, DEFAULT_MODEL, type Effort } from "../src/pipeline/model.ts";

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

const reviews = readJsonl<ReviewRecord>("data/reviews.jsonl");
const labels = readJsonl<LabelRecord>("data/labels.jsonl");
const { report } = await evaluate({ model: values.model, effort: values.effort as Effort, recordings: values.recordings, reviews, labels });
const llmAvailable = report.llm_available;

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
    : `LLM results not available (${report.llm_missing_recordings.length} reviews without recordings); baseline only. Report: ${values.report}`,
);
for (const m of misses) console.log(`  miss: ${m.metric}: ${m.value === null ? "n/a" : m.value.toFixed(3)} (${m.threshold})`);
if (values.strict && (!llmAvailable || misses.length > 0)) process.exit(1);
