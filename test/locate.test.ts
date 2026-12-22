import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence } from "../src/agent/ground.ts";
import { locateEvidence, readLeaves, recordAt } from "../src/agent/locate.ts";
import { AgentReplayClient, askAgent, type AgentRun } from "../src/agent/loop.ts";
import { AGENT_QUESTIONS } from "../src/agent/questions.ts";
import { readingOf } from "../src/agent/readings.ts";
import { agentReport, chooseReport } from "../src/agent/report.ts";
import { tampers } from "../src/agent/tamper.ts";
import { HOTELS as WORLD } from "../src/data/world.ts";
import type { Insights } from "../src/insights/aggregate.ts";

const MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"];

const HOTELS = ["Corvane Berlin Mitte", "Corvane Lyon Presqu'île"];
const QUESTION = "What went wrong in the 3 rooms?";
const results = [
  { hotels: [{ hotel: HOTELS[0], mentions: 12, negative: 9, negative_share_pct: 75 }] },
  { weeks: [{ week: 9, week_start: "2026-11-16", negative: 9 }] },
  { quotes: [{ review_id: "std-0302", quote: "Pages took minutes to load; I gave up." }, { review_id: "std-0304", quote: "It dropped." }] },
];
const evidence = collectEvidence([QUESTION], results);
const leaves = readLeaves(results);
const locate = (answer: string) => locateEvidence(answer, QUESTION, leaves, evidence, 12, HOTELS);
const only = (answer: string) => {
  const marks = locate(answer);
  expect(marks).toHaveLength(1);
  return marks[0]!;
};

describe("where the evidence was found", () => {
  it("points to the one value that holds a figure, percent sign included in the mark", () => {
    const answer = "The share was 75% in Berlin.";
    const m = only(answer);
    expect(answer.slice(m.start, m.end)).toBe("75%");
    expect(m).toMatchObject({ kind: "figure", text: "75", origin: "tool", places: [{ step: 0, path: ["hotels", 0, "negative_share_pct"] }] });
    expect(recordAt(results[0], m.places[0]!.path)).toEqual({ record: results[0]!.hotels![0], field: "negative_share_pct" });
  });

  it("lists every place of a figure, since the check does not know which one is meant", () => {
    expect(only("There were 9 complaints.").places.map((p) => p.path.at(-1))).toEqual(["negative", "week", "negative"]);
  });

  it("counts the quotes a tool returned, as its finding does", () => {
    const m = only("I read 2 quotes.");
    expect(m).toMatchObject({ origin: "tool", places: [{ step: 2, path: ["quotes", "length"] }] });
    expect(recordAt(results[2], m.places[0]!.path)).toMatchObject({ record: { length: 2 }, field: "length" });
  });

  it("reads the day of an ISO date as the check does", () => {
    expect(only("It began on 16 November.").places).toEqual([{ step: 1, path: ["weeks", 0, "week_start"] }]);
  });

  it("tells a figure of the question and a week number from a figure found by a tool", () => {
    expect(only("All 3 rooms.").origin).toBe("question");
    expect(only("It stopped in week 5.").origin).toBe("week");
  });

  it("marks a refused figure, and not a week that has the same number", () => {
    expect(only("There were 95 complaints.")).toMatchObject({ origin: "none", places: [] });
    expect(locate("In week 5 there were 5 complaints.").map((m) => m.origin)).toEqual(["week", "none"]);
  });

  it("keeps the sign of a figure, as the check does", () => {
    for (const minus of ["-", "\u2212"]) {
      const answer = `The change was ${minus}75%.`;
      const m = only(answer);
      expect(answer.slice(m.start, m.end)).toBe(`${minus}75%`);
      expect(m).toMatchObject({ text: `${minus}75`, origin: "none", places: [] });
    }
    // In a range the dash is no sign.
    expect(locate("It took 9-75 days.").map((m) => m.text)).toEqual(["9", "75"]);
  });

  it("finds a quote that runs over a line break", () => {
    const answer = '"Pages took\nminutes to load" [std-0302]';
    const [quote] = locate(answer);
    expect(answer.slice(quote!.start, quote!.end)).toBe('"Pages took\nminutes to load"');
    expect(quote).toMatchObject({ kind: "quote", cited: "std-0302", origin: "tool" });
  });

  it("finds a quote in the review cited after it only", () => {
    const [quote, id] = locate('"Pages took minutes to load" [std-0302]');
    expect(quote).toMatchObject({ kind: "quote", cited: "std-0302", origin: "tool", places: [{ step: 2, path: ["quotes", 0, "quote"] }] });
    expect(id).toMatchObject({ kind: "citation", origin: "tool", places: [{ step: 2, path: ["quotes", 0, "review_id"] }] });
    expect(locate('"Pages took minutes to load" [std-0304]')[0]).toMatchObject({ origin: "none", places: [] });
    expect(locate('"Pages took minutes to load every day" [std-0302]')[0]!.origin).toBe("none");
  });

  it("marks an invented review", () => {
    expect(only("See [std-9999].")).toMatchObject({ kind: "citation", text: "std-9999", origin: "none" });
  });

  it("leaves the marker of a numbered list alone", () => {
    expect(locate("1. It dropped.\n2. It was slow.")).toEqual([]);
  });
});

// The recorded answers and their ready-made falsifications: a piece is marked as refused exactly when the check refuses it.
// The runs are replayed here from the recordings, so these cases never depend on an earlier build of the console.
const { runs: RUNS, insights: INSIGHTS } = await replayRuns();
const GROUP = WORLD.map((h) => h.name);
describe("agreement with the check on the recorded runs", () => {
  it("replays every question for both recorded models", () => {
    expect(RUNS).toHaveLength(MODELS.length * AGENT_QUESTIONS.length);
    expect(RUNS.filter((r) => !r.answer)).toEqual([]);
  });

  it("knows what two readings found in each recorded run, and nothing about an answer they did not read", () => {
    for (const model of MODELS) {
      const runs = RUNS.filter((r) => r.model === model);
      expect(readingOf(runs), model).not.toBeNull();
      const other = runs.map((r, i) => (i === 0 ? { ...r, answer: { ...r.answer!, answer: `${r.answer!.answer} More.` } } : r));
      expect(readingOf(other), model).toBeNull();
    }
  });

  it("chooses the cheapest run that passes every threshold, and none when its answers were not read", () => {
    const report = (model: string, edit = (a: string) => a) =>
      agentReport(RUNS.filter((r) => r.model === model).map((r) => ({ ...r, answer: { ...r.answer!, answer: edit(r.answer!.answer) } })), INSIGHTS);
    const [haiku, sonnet] = MODELS.map((m) => report(m));
    // Sonnet's first answer is one word too long: it is passed over, whatever its place.
    expect(sonnet!.checks.filter((c) => !c.pass)).toMatchObject([{ value: "76, 12" }]);
    expect(chooseReport([haiku!, sonnet!])).toBe(haiku);
    expect(chooseReport([sonnet!, haiku!])).toBe(haiku);
    // One comma less: the same facts, but nobody read this text.
    const unread = report(MODELS[0]!, (a) => a.replace(", ", " "));
    expect(unread.checks.filter((c) => !c.pass)).toMatchObject([{ value: "not read" }]);
    expect(chooseReport([unread, sonnet!])).toBeNull();
  });

  it.each(RUNS)("$model, $question_id", (run) => {
    const toolResults = run.steps.filter((s) => s.tool !== "answer" && !s.is_error).map((s) => s.result);
    const ev = collectEvidence([run.question], toolResults);
    const read = readLeaves(toolResults);
    const original = run.answer!.answer;
    for (const text of [original, ...tampers(original, ev, GROUP).map((t) => t.text)]) {
      const { errors, figures } = checkGrounding(text, ev, 12, GROUP);
      const marks = locateEvidence(text, run.question, read, ev, 12, GROUP);
      const refused = marks.filter((m) => m.origin === "none");
      const expected = errors.filter((e) => /appears in no tool result|is cited but|is not found word for word/.test(e));
      expect(refused.length > 0, text).toBe(expected.length > 0);
      for (const m of refused) expect(expected.some((e) => e.toLowerCase().includes(m.text.toLowerCase())), m.text).toBe(true);
      if (figures.length > 0) expect(marks.some((m) => m.kind !== "citation"), text).toBe(true);
      for (const m of marks) expect(text.slice(m.start, m.end)).toContain(m.text);
    }
  });
});

async function replayRuns(): Promise<{ runs: AgentRun[]; insights: Insights }> {
  const out = mkdtempSync(join(tmpdir(), "insights-"));
  try {
    // The script writes the insights first; it then stops with an error when no eval report was built, which is not needed here.
    spawnSync(process.execPath, ["scripts/build-insights.ts", "--out", out]);
    const insights = JSON.parse(readFileSync(join(out, "data/insights.json"), "utf8")) as Insights;
    const runs: AgentRun[] = [];
    for (const model of MODELS) {
      const client = new AgentReplayClient("recordings/agent", model, "low");
      for (const q of AGENT_QUESTIONS) runs.push(await askAgent(insights, { id: q.id, text: q.text }, client));
    }
    return { runs, insights };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
