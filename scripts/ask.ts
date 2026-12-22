// The "Ask the reviews" agent. Replay (offline, no key) by default.
//
//   node scripts/ask.ts                      replay the eval set for every candidate, write docs/agent-report.md and
//                                            console/public/data/agent.json (needs console/public/data/insights.json)
//                                            when no candidate passes every threshold, writes nothing and exits 1
//   node scripts/ask.ts --mode fill --model claude-haiku-5-5 --effort low --max-usd 2
//                                            record the steps not yet recorded (ANTHROPIC_API_KEY or `ant auth login`)
//   node scripts/ask.ts --question "Which hotel has the most noise complaints?" --max-usd 0.2
//                                            ask your own question, live, without recording it

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import type { Insights } from "../src/insights/aggregate.ts";
import { AgentLiveClient, AgentRecordingClient, AgentReplayClient, askAgent, type AgentClient, type AgentRun } from "../src/agent/loop.ts";
import { AGENT_QUESTIONS } from "../src/agent/questions.ts";
import { answersHash } from "../src/agent/readings.ts";
import { agentReport, agentReportMarkdown, agentView, chooseReport } from "../src/agent/report.ts";
import type { Effort } from "../src/pipeline/model.ts";
import { Budget, PRICES } from "../src/pipeline/pricing.ts";

/** Measured in this order, cheapest first; the first that passes every threshold is used by the console. */
const AGENT_CANDIDATES: { model: string; effort: Effort }[] = [
  { model: "claude-haiku-5-5", effort: "low" },
  { model: "claude-sonnet-5-5", effort: "low" },
];

const { values } = parseArgs({
  options: {
    mode: { type: "string", default: "replay" },
    model: { type: "string" },
    effort: { type: "string", default: "low" },
    "max-usd": { type: "string" },
    question: { type: "string" },
    insights: { type: "string", default: "console/public/data/insights.json" },
    recordings: { type: "string", default: "recordings/agent" },
    report: { type: "string", default: "docs/agent-report.md" },
  },
});

if (!existsSync(values.insights)) {
  console.error(`Missing ${values.insights}: run npm run console:data first.`);
  process.exit(1);
}
const insights = JSON.parse(readFileSync(values.insights, "utf8")) as Insights;
if (insights.source.kind !== "llm") {
  // A build without the classifier's recordings has nothing for the agent to read; the console says so. A missing input
  // is not a failed threshold, so it does not stop the build here.
  console.error("The agent reads the model's classifications: these insights come from the keyword baseline. No agent data written.");
  // An agent.json left by an earlier build would show answers over other data: the console shows the empty state instead.
  rmSync("console/public/data/agent.json", { force: true });
  process.exit(0);
}

function capped(): Budget {
  const cap = Number(values["max-usd"]);
  if (!Number.isFinite(cap) || cap <= 0) {
    console.error("This mode calls the API and spends money: pass --max-usd <cap>.");
    process.exit(1);
  }
  return new Budget(cap);
}

function printRun(run: AgentRun) {
  for (const s of run.steps) console.log(`  → ${s.tool} ${JSON.stringify(s.input)}${s.is_error ? `  ✗ ${JSON.stringify(s.result)}` : ""}`);
  if (run.status === "rejected") console.log("\nNo accepted answer: code refused both attempts. The last one:");
  console.log(`\n${run.answer?.answer ?? "(no answer)"}\n`);
  console.log(`${run.status} · ${run.tool_calls} tool calls · ${run.model_calls} model calls · $${run.cost_usd.toFixed(4)} · ${(run.latency_ms / 1000).toFixed(1)} s`);
}

if (values.question) {
  // The configuration the site uses (docs/agent-report.md): your question has no eval behind it.
  const model = values.model ?? "claude-sonnet-5-5";
  const budget = capped();
  const run = await askAgent(insights, { id: "ad-hoc", text: values.question }, new AgentLiveClient(model, values.effort as Effort), budget);
  if (run.question !== values.question) console.log(`Personal data hidden before the first model call. Question sent: ${run.question}`);
  printRun(run);
  process.exit(0);
}

if (values.mode === "fill") {
  const model = values.model;
  if (!model || !PRICES[model]) {
    console.error("Pass --model with a priced model (src/pipeline/pricing.ts).");
    process.exit(1);
  }
  const budget = capped();
  const effort = values.effort as Effort;
  const client = new AgentRecordingClient(new AgentLiveClient(model, effort), values.recordings, new AgentReplayClient(values.recordings, model, effort));
  for (const q of AGENT_QUESTIONS) {
    console.log(`\n${q.id}: ${q.text}`);
    printRun(await askAgent(insights, { id: q.id, text: q.text }, client, budget));
  }
  console.log(`\n${client.liveCalls} live calls, $${budget.spentUsd.toFixed(4)} counted against the $${budget.capUsd} cap.`);
  process.exit(0);
}

if (values.mode !== "replay") {
  console.error(`Unknown mode ${values.mode}; use replay or fill.`);
  process.exit(1);
}

const reports = [];
const hashes: string[] = [];
for (const c of AGENT_CANDIDATES) {
  const client: AgentClient = new AgentReplayClient(values.recordings, c.model, c.effort);
  const runs: AgentRun[] = [];
  for (const q of AGENT_QUESTIONS) runs.push(await askAgent(insights, { id: q.id, text: q.text }, client));
  reports.push(agentReport(runs, insights));
  hashes.push(answersHash(runs));
}
for (const [i, r] of reports.entries()) {
  console.log(`${r.model} · ${r.effort}: ${r.checks.filter((c) => c.pass).length} of ${r.checks.length} checks, $${r.totals.cost_usd.toFixed(4)}`);
  for (const c of r.checks) if (!c.pass) console.log(`  ✗ ${c.name}: ${c.value} (threshold ${c.threshold})${c.value === "not read" ? `, answers ${hashes[i]}` : ""}`);
}
const chosen = chooseReport(reports);
if (!chosen) {
  console.error("No candidate passes every threshold: the report and the site keep the last run that did.");
  process.exit(1);
}
mkdirSync(dirname(values.report), { recursive: true });
writeFileSync(values.report, agentReportMarkdown(reports, chosen));
mkdirSync("console/public/data", { recursive: true });
writeFileSync("console/public/data/agent.json", JSON.stringify(agentView(reports, chosen)));
console.log(`Chosen: ${chosen.model} · ${chosen.effort}. Report: ${values.report}`);
