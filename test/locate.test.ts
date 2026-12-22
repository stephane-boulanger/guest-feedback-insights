import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence } from "../src/agent/ground.ts";
import { locateEvidence, readLeaves, recordAt } from "../src/agent/locate.ts";
import { AGENT_QUESTIONS } from "../src/agent/questions.ts";
import { tampers } from "../src/agent/tamper.ts";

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
const RECORDED = readdirRuns();
describe.runIf(RECORDED.length > 0)("agreement with the check on the recorded runs", () => {
  it.each(RECORDED)("$question_id", (run) => {
    const question = AGENT_QUESTIONS.find((q) => q.id === run.question_id)!.text;
    const toolResults = run.steps.filter((s) => s.tool !== "answer" && !s.is_error).map((s) => s.result);
    const ev = collectEvidence([question], toolResults);
    const read = readLeaves(toolResults);
    const original = run.answer!.answer;
    for (const text of [original, ...tampers(original, ev, HOTELS).map((t) => t.text)]) {
      const { errors, figures } = checkGrounding(text, ev, 12, HOTELS);
      const marks = locateEvidence(text, question, read, ev, 12, HOTELS);
      const refused = marks.filter((m) => m.origin === "none");
      const expected = errors.filter((e) => /appears in no tool result|is cited but|is not found word for word/.test(e));
      expect(refused.length > 0, text).toBe(expected.length > 0);
      for (const m of refused) expect(expected.some((e) => e.toLowerCase().includes(m.text.toLowerCase())), m.text).toBe(true);
      if (figures.length > 0) expect(marks.some((m) => m.kind !== "citation"), text).toBe(true);
      for (const m of marks) expect(text.slice(m.start, m.end)).toContain(m.text);
    }
  });
});

interface Run {
  question_id: string;
  steps: { tool: string; is_error: boolean; result: unknown }[];
  answer: { answer: string } | null;
}
function readdirRuns(): Run[] {
  const path = "console/public/data/agent.json";
  if (!existsSync(path)) return [];
  return (JSON.parse(readFileSync(path, "utf8")) as { questions: { run: Run }[] }).questions.map((q) => q.run).filter((r) => r.answer);
}
