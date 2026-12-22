import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkGrounding, collectEvidence, describeFigures, quotedPassages } from "../src/agent/ground.ts";
import {
  AgentRecordingClient,
  AgentReplayClient,
  AgentReplayMissingError,
  agentTools,
  askAgent,
  MAX_TOOL_CALLS,
  type AgentClient,
  type Params,
  type StepResponse,
} from "../src/agent/loop.ts";
import { AGENT_QUESTIONS } from "../src/agent/questions.ts";
import { MAX_QUOTES, runTool, toolContext, toolInputSchema, ToolInputError, TOOL_NAMES } from "../src/agent/tools.ts";
import { mask } from "../src/pipeline/mask.ts";
import { Budget } from "../src/pipeline/pricing.ts";
import { describeFinding } from "../src/agent/finding.ts";
import { data } from "./agent-fixture.ts";

describe("agent tools", () => {
  const ctx = toolContext(data);

  it("counts classified reviews only, and sorts themes by complaints", () => {
    const r = runTool(ctx, "theme_summary", { hotel: "all", from_week: 1, to_week: 12 }) as { classified_reviews: number; themes: { theme: string; negative: number; mentions: number }[] };
    expect(r.classified_reviews).toBe(3);
    expect(r.themes[0]).toMatchObject({ theme: "connectivity", negative: 2, mentions: 3 });
    expect(r.themes.some((t) => t.theme === "safety")).toBe(false);
  });

  it("returns quotes word for word, newest first, with the count of every match", () => {
    const r = runTool(ctx, "find_quotes", { theme: "connectivity", hotel: "ber", polarity: "negative", from_week: 1, to_week: 12 }) as {
      total_matches: number;
      all_mentions: Record<string, number>;
      quotes: { review_id: string; quote: string }[];
    };
    expect(r.total_matches).toBe(2);
    expect(r.all_mentions).toEqual({ mentions: 2, negative: 2, positive: 0, neutral: 0 });
    // Asked for praise only, the tool still says that there are complaints.
    const praise = runTool(ctx, "find_quotes", { theme: "connectivity", hotel: "ber", polarity: "positive", from_week: 1, to_week: 12 });
    expect(praise).toMatchObject({ total_matches: 0, all_mentions: { mentions: 2, negative: 2, positive: 0 } });
    expect(describeFinding("find_quotes", praise)).toBe("0 positive of 2 mentions. 0 quotes returned");
    expect(r.quotes).toHaveLength(2);
    expect(r.quotes[0]!.review_id).toBe("std-0002");
    expect(data.reviews.find((x) => x.id === "std-0002")!.text).toContain(r.quotes[0]!.quote);
  });

  it("spreads the quotes over every match when there are more than it returns", () => {
    const one = data.reviews.find((x) => x.id === "std-0002")!;
    const many = Array.from({ length: 30 }, (_, i) => ({ ...one, id: `std-${1000 + i}`, week: 1 + Math.floor(i / 3), date: `2026-10-${String(i + 1).padStart(2, "0")}` }));
    const r = runTool(toolContext({ ...data, reviews: many }), "find_quotes", { theme: "connectivity", hotel: "all", polarity: "any", from_week: 1, to_week: 12 }) as { total_matches: number; quotes: { review_id: string }[] };
    expect(r.total_matches).toBe(30);
    const ids = r.quotes.map((q) => q.review_id);
    expect(ids).toHaveLength(MAX_QUOTES);
    expect(new Set(ids).size).toBe(MAX_QUOTES);
    expect(ids).toEqual([...ids].sort().reverse());
    expect([ids[0], ids.at(-1)]).toEqual(["std-1029", "std-1000"]);
  });

  it("refuses input the data does not have, with a message the model can act on", () => {
    expect(() => runTool(ctx, "theme_summary", { hotel: "xyz", from_week: 1, to_week: 12 })).toThrow(ToolInputError);
    expect(() => runTool(ctx, "theme_summary", { hotel: "all", from_week: 5, to_week: 2 })).toThrow(/after/);
    expect(() => runTool(ctx, "get_review", { review_id: "std-9999" })).toThrow(ToolInputError);
    expect(() => runTool(ctx, "find_quotes", { theme: "connectivity" })).toThrow(ToolInputError);
  });

  it("lists urgent reviews waiting for a person, and the queue with its reasons", () => {
    const a = runTool(ctx, "list_alerts", { hotel: "all", from_week: 1, to_week: 12 }) as { alerts: { review_id: string; waiting_for_a_person: boolean }[] };
    expect(a.alerts).toEqual([expect.objectContaining({ review_id: "adv-01", waiting_for_a_person: true })]);
    const q = runTool(ctx, "review_queue", { hotel: "all" }) as { total: number; by_reason: { reason: string; reviews: number }[] };
    expect(q.total).toBe(1);
    expect(q.by_reason[0]!.reviews).toBe(1);
  });

  it("counts the urgent and the waiting reviews itself, and lists the urgent ones first", () => {
    const waiting = data.reviews.find((x) => x.id === "adv-01")!;
    const calm = { ...waiting, id: "adv-02", urgency: "low" as const, date: "2027-01-01" };
    const more = toolContext({ ...data, reviews: [...data.reviews, calm] });
    const q = runTool(more, "review_queue", { hotel: "all" }) as { items: { review_id: string }[] };
    expect(q).toMatchObject({ total: 2, high_urgency: 1 });
    expect(q.items.map((i) => i.review_id)).toEqual(["adv-01", "adv-02"]);
    expect(runTool(more, "list_alerts", { hotel: "all", from_week: 1, to_week: 12 })).toMatchObject({ total: 1, total_counted: 0, total_waiting_for_a_person: 1 });
  });

  it("publishes strict schemas: every field required, no other allowed", () => {
    for (const name of TOOL_NAMES) {
      const s = toolInputSchema(name) as { type: string; required: string[]; properties: object; additionalProperties: boolean };
      expect(s.type).toBe("object");
      expect(s.additionalProperties).toBe(false);
      expect(new Set(s.required)).toEqual(new Set(Object.keys(s.properties)));
    }
    expect(agentTools().map((t) => t.name)).toEqual([...TOOL_NAMES, "answer"]);
  });
});

describe("grounding check", () => {
  const evidence = collectEvidence(["Since 2026-09-21?"], [
    { quotes: [{ review_id: "std-0001", quote: "The Wi-Fi dropped every ten minutes.", week: 9 }], total_matches: 2 },
  ]);

  it("accepts an answer whose citations, figures and quotes all come from the tools", () => {
    const g = checkGrounding('Berlin had 2 Wi-Fi complaints, from week 9: "dropped every ten minutes" [std-0001].', evidence);
    expect(g).toMatchObject({ ok: true, citations: ["std-0001"] });
  });

  it("refuses a review no tool returned, a computed figure, an invented quote and personal data", () => {
    const g = checkGrounding('There were 3 complaints [std-0002], "the router was on fire all week", write to jo@example.org.', evidence);
    expect(g.ok).toBe(false);
    expect(g.errors.join("\n")).toMatch(/std-0002 is cited but no tool returned it/);
    expect(g.errors.join("\n")).toMatch(/the figure 3 appears in no tool result/);
    expect(g.errors.join("\n")).toMatch(/not found word for word/);
    expect(g.errors.join("\n")).toMatch(/personal data/);
  });

  it("does not read the digits of a review id as a figure", () => {
    expect(checkGrounding("See [std-0001].", evidence).ok).toBe(true);
  });

  it("reads a decimal comma as the answer's language writes it", () => {
    const pct = collectEvidence([], [{ negative_share_pct: 41.7, mentions: 1025 }]);
    expect(checkGrounding("41,7 % negativ, 1,025 Erwähnungen.", pct).ok).toBe(true);
    expect(checkGrounding("41.7 % negative of 1,025.", pct).ok).toBe(true);
    expect(checkGrounding("41,8 % negativ.", pct).errors).toEqual(["the figure 41.8 appears in no tool result: copy figures, do not compute them"]);
  });

  it("accepts a week by its wording, not a count that happens to be small", () => {
    expect(checkGrounding("It started in week 9 and lasted weeks 9 and 10, over the 12 weeks.", evidence).ok).toBe(true);
    expect(checkGrounding("Woche 10 war die schlimmste.", evidence).ok).toBe(true);
    expect(checkGrounding("There were 7 complaints.", evidence).errors).toEqual(["the figure 7 appears in no tool result: copy figures, do not compute them"]);
    expect(checkGrounding("Since 21 September 2026.", evidence).ok).toBe(true);
    expect(checkGrounding('Two quotes:\n1. "dropped every ten minutes" [std-0001]\n2) See [std-0001].', evidence).ok).toBe(true);
  });
});

/** Plays a scripted conversation: each step returns the next blocks. */
class ScriptedClient implements AgentClient {
  readonly model = "claude-haiku-5-5";
  readonly effort = "low" as const;
  seen: Params[] = [];
  private readonly script: ((params: Params) => StepResponse["content"])[];
  constructor(script: ((params: Params) => StepResponse["content"])[]) {
    this.script = script;
  }
  async call(_q: string, params: Params): Promise<StepResponse> {
    this.seen.push(params);
    const next = this.script[Math.min(this.seen.length - 1, this.script.length - 1)]!;
    const content = next(params);
    return {
      stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn",
      refusal_category: null,
      content,
      served_model: this.model,
      usage: { [this.model]: { input: 1000, output: 100, cache_read: 0, cache_write: 0 } },
      cost_usd: 0.0002,
      latency_ms: 500,
    };
  }
}

let n = 0;
const use = (name: string, input: unknown) => ({ type: "tool_use" as const, id: `toolu_${++n}`, name, input, caller: { type: "direct" as const } }) as StepResponse["content"][number];

describe("grounding check, outside review probes", () => {
  // The probes an outside review found passing; each must now be refused, and the faithful forms still accepted.
  const ev = collectEvidence(
    ["Which hotel had a Wi-Fi problem?"],
    [
      { hotel: "Corvane Berlin Mitte", total: 40, week_start: "2026-11-16" },
      { quotes: [{ review_id: "std-0302", quote: "Pages took minutes to load", summary_en: "No hot tea at breakfast." }] },
      { review_id: "std-0304", guest_text: "Die Verbindung brach ständig ab.", themes: [{ theme: "connectivity", quote: "Die Verbindung brach ständig ab" }] },
      { review_id: "adv-09", date: "2026-12-02", guest_text: "Charged twice, never refunded." },
    ],
  );
  const refused = [
    "A 42-reason total across 40 reviews.",
    "Difference between queue and listed reasons: -2.",
    '"No hot tea" [std-0302].',
    "„The beaches were all closed“ [std-0302].",
    "See [_std-0042_].",
    "See [STD-0042].",
    "In week 9 we had 7 complaints.",
    "Week 9, 7 complaints.",
    "Verified on 2099-01-17.",
    '"Pages took minutes to load" [std-0304].',
    '"Corvane Berlin Mitte" [std-0302].',
    // Second round: a sign lost to a date's day, a citation behind a dash or a comment, a quote over a line break.
    "Difference between queue and listed reasons: −2.",
    '"Pages took minutes to load" — [std-0304].',
    '"Pages took minutes to load" (slow all week) [std-0304].',
    '"No hot\ntea" [std-0302].',
    // Third round: an annotation or a sentence end before the citation, a line break before it, curly single quotes.
    '"Pages took minutes to load" [sic] [std-0304].',
    '"Pages took minutes to load" (approx. one guest). See [std-0304].',
    '"Pages took minutes to load"\n[std-0304].',
    "‘No hot tea’ [std-0302].",
    // Fourth round: a group of ids whose first one does not hold the passage.
    '"Pages took minutes to load" [std-0304, std-0302].',
  ];
  it.each(refused)("refuses %s", (answer) => expect(checkGrounding(answer, ev).ok).toBe(false));

  const accepted = [
    '"Pages took minutes to load" [std-0302]; „Die Verbindung brach ständig ab“ [std-0304].',
    "40 negative mentions in weeks 9 and 10, from 16 November (2026-11-16).",
    "See [STD-0302].",
    '"Pages took minutes to load" (a guest who worked remotely) [std-0302].',
    "Weeks 9-10, from 2026-12-02: 2 complaints.",
    "The guest’s words: ‘Pages took minutes to load’ [std-0302].",
    '"Pages took minutes to load" [std-0302, std-0304].',
  ];
  it.each(accepted)("accepts %s", (answer) => expect(checkGrounding(answer, ev).errors).toEqual([]));
});

describe("grounding check reads signs the same way in the answer and the evidence", () => {
  it("does not take 2 from a question or a tool text that says -2", () => {
    const asked = collectEvidence(["Was the change -2 points?"], []);
    expect(checkGrounding("The change was -2 points.", asked).ok).toBe(true);
    expect(checkGrounding("The change was 2 points.", asked).ok).toBe(false);
    const told = collectEvidence([], [{ note: "change: −2 points" }]);
    expect(checkGrounding("The change was −2 points.", told).ok).toBe(true);
    expect(checkGrounding("The change was 2 points.", told).ok).toBe(false);
  });
});

describe("describeFigures", () => {
  it("says each figure was found in a tool result only when it was", () => {
    expect(describeFigures([], "q", [])).toBe("No figures");
    expect(describeFigures([3, 41.7], "Which hotel?", [{ negative: 3, share: 41.7 }])).toBe("2 figures, each found in a tool result");
    expect(describeFigures([1, 12], "Revenue last quarter?", [])).toBe("2 figures: 2 week numbers, recognised by wording");
    expect(describeFigures([3, 5, 9], "Why 5 stars?", [{ n: 3 }])).toBe("3 figures: 1 found in a tool result, 1 in the question, 1 week number, recognised by wording");
  });
});

describe("agent loop", () => {
  const quotes = () => use("find_quotes", { theme: "connectivity", hotel: "ber", polarity: "negative", from_week: 1, to_week: 12 });

  it("sends an answer that claims what most guests say back once, although its evidence passes", async () => {
    const client = new ScriptedClient([
      () => [quotes()],
      () => [use("answer", { status: "answered", answer: "Guests mostly complain about the Wi-Fi [std-0001]." })],
      () => [use("answer", { status: "answered", answer: "One guest complains about the Wi-Fi [std-0001]." })],
    ]);
    const run = await askAgent(data, { id: "q", text: "Wi-Fi?" }, client);
    expect(run).toMatchObject({ status: "answered", answer_corrections: 1 });
    expect(run.steps.find((s) => s.is_error)?.result).toEqual([expect.stringContaining('"mostly" stands for a count without giving it')]);
    // The finding computed by code comes with every tool result.
    expect(JSON.stringify(client.seen[1]!.messages.at(-1)!.content)).toContain("2 negative of 2 mentions. 2 quotes returned");
  });

  it("asks for every urgent review once the answer gives their number", () => {
    const alerts = Array.from({ length: 11 }, (_, i) => ({ review_id: `std-00${i + 10}`, week: 11, summary_en: "Bed bugs." }));
    const errors = (answer: string, results: unknown[] = [{ total: 11, alerts }]) => checkGrounding(answer, collectEvidence([], results)).errors;
    const names = (n: number) => alerts.slice(0, n).map((a) => `[${a.review_id}]`).join(" ");
    const missing = "the answer gives 11 urgent reviews and names 9 of them: cite the others too (std-0019, std-0020)";
    expect(errors(`11 urgent reviews: ${names(9)}.`)).toEqual([missing]);
    expect(errors(`Of the 11 high-urgency reviews, for example ${names(9)}.`)).toEqual([missing]);
    for (const said of ["11 avis urgents", "11 dringende Bewertungen", "11 reseñas urgentes", "11 high urgency reviews", "All 11 urgent ones", "**11** urgent reviews", "Over 12 weeks 11 urgent reviews"]) expect(errors(`${said}: ${names(9)}.`), said).toEqual([missing]);
    expect(errors(`11 urgent reviews: ${names(11)}.`)).toEqual([]);
    expect(errors("11 urgent reviews.")).toEqual([]);
    // Another 11 is not their number: a week, or a count of something else.
    expect(errors(`In week 11, a guest reported bed bugs ${names(1)}.`)).toEqual([]);
    expect(errors(`In week 11 an urgent review reports bed bugs ${names(1)}.`)).toEqual([]);
    expect(errors(`During the first 11 weeks an urgent review reported bed bugs ${names(1)}.`)).toEqual([]);
    expect(errors(`In week 11 urgent reviews rose ${names(1)}.`)).toEqual([]);
    expect(errors(`In weeks 9 to 11 urgent reviews rose ${names(1)}.`)).toEqual([]);
    // Documented limit: after a list of weeks, the number can be one more week.
    expect(errors(`In weeks 1 to 12, 11 urgent reviews: ${names(1)}.`)).toEqual([]);
    // The rule reads one form only, so that it never takes another number for this one.
    expect(errors(`11 of them are urgent: ${names(1)}.`)).toEqual([]);
    expect(errors(`11 mentions, one of them urgent ${names(1)}.`)).toEqual([]);
    // Without the number, nothing says how long the list is.
    expect(errors(`Bed bugs ${names(1)}.`)).toEqual([]);
    // A tool that lists 11 of 39 gives no full list to compare with.
    expect(errors(`39 urgent reviews: ${names(1)}.`, [{ total: 39, alerts }])).toEqual([]);
  });

  it("asks for every urgent review of the queue too", () => {
    const items = ["high", "high", "low"].map((urgency, i) => ({ review_id: `adv-0${i + 1}`, urgency }));
    const errors = (answer: string) => checkGrounding(answer, collectEvidence([], [{ total: 3, high_urgency: 2, items }])).errors;
    expect(errors("3 reviews are waiting. The 2 urgent reviews: [adv-01].")).toEqual(["the answer gives 2 urgent reviews and names 1 of them: cite the others too (adv-02)"]);
    expect(errors("3 reviews are waiting. The 2 urgent reviews: [adv-01] and [adv-02].")).toEqual([]);
    expect(errors("3 reviews are waiting, 2 of them high urgency.")).toEqual([]);
  });

  it("refuses an answer without any evidence, unless it declines the question", async () => {
    const client = new ScriptedClient([
      () => [quotes()],
      () => [use("answer", { status: "answered", answer: "x" })],
      () => [use("answer", { status: "cannot_answer", answer: "The reviews do not say." })],
    ]);
    const run = await askAgent(data, { id: "q", text: "Wi-Fi?" }, client);
    expect(run).toMatchObject({ status: "cannot_answer", answer_corrections: 1 });
    expect(run.steps.find((s) => s.is_error)?.result).toEqual([expect.stringContaining("no figure, quote or cited review")]);
  });

  it("sends grounding errors back once, then accepts the corrected answer", async () => {
    const client = new ScriptedClient([
      () => [quotes()],
      () => [use("answer", { status: "answered", answer: "Berlin had 5 Wi-Fi complaints [std-0001]." })],
      () => [use("answer", { status: "answered", answer: "Berlin had 2 Wi-Fi complaints [std-0001] [std-0002]." })],
    ]);
    const run = await askAgent(data, { id: "q", text: "Wi-Fi?" }, client);
    expect(run).toMatchObject({ status: "answered", answer_corrections: 1, tool_calls: 1, model_calls: 3 });
    const last = client.seen[2]!.messages.at(-1)!;
    expect(JSON.stringify(last.content)).toContain("the figure 5 appears in no tool result");
    expect(run.grounding?.citations).toEqual(["std-0001", "std-0002"]);
  });

  it("masks the personal data of a typed question before anything is sent or kept", async () => {
    const client = new ScriptedClient([() => [use("answer", { status: "cannot_answer", answer: "I cannot look up a guest." })]]);
    const run = await askAgent(data, { id: "q", text: "Find alex@example.com, phone +33 6 12 34 56 78" }, client);
    expect(client.seen[0]!.messages[0]).toEqual({ role: "user", content: "Find [EMAIL], phone [PHONE]" });
    expect(run.question).toBe("Find [EMAIL], phone [PHONE]");
    expect(JSON.stringify([client.seen, run])).not.toMatch(/alex@example|12 34 56/);
  });

  it("sends the eval questions as they are written: masking changes none of them", () => {
    for (const q of AGENT_QUESTIONS) expect(mask(q.text).text).toBe(q.text);
  });

  it("stops at the second refused answer", async () => {
    const client = new ScriptedClient([() => [use("answer", { status: "answered", answer: "Berlin had 7 complaints." })]]);
    const run = await askAgent(data, { id: "q", text: "Wi-Fi?" }, client);
    expect(run.status).toBe("rejected");
    expect(run.model_calls).toBe(2);
  });

  it("caps tool calls and tells the model to answer", async () => {
    const client = new ScriptedClient([...Array.from({ length: MAX_TOOL_CALLS + 1 }, () => () => [quotes()]), () => [use("answer", { status: "cannot_answer", answer: "I ran out of tool calls." })]]);
    const run = await askAgent(data, { id: "q", text: "Wi-Fi?" }, client);
    expect(run.tool_calls).toBe(MAX_TOOL_CALLS);
    expect(JSON.stringify(client.seen.at(-1)!.messages.at(-1)!.content)).toContain("Tool budget spent");
    expect(run.status).toBe("cannot_answer");
  });

  it("returns a tool's input error to the model instead of failing", async () => {
    const client = new ScriptedClient([() => [use("get_review", { review_id: "std-9999" })], () => [use("answer", { status: "cannot_answer", answer: "No such review." })]]);
    const run = await askAgent(data, { id: "q", text: "?" }, client);
    expect(run.steps[0]).toMatchObject({ tool: "get_review", is_error: true });
    expect(run.status).toBe("cannot_answer");
  });

  it("records every step and replays the same run offline, counting only live calls against the cap", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gfi-agent-"));
    const script = () => new ScriptedClient([() => [quotes()], () => [use("answer", { status: "answered", answer: "Two complaints [std-0001]." })]]);
    n = 100;
    const budget = new Budget(1);
    const recorded = await askAgent(data, { id: "q", text: "Wi-Fi?" }, new AgentRecordingClient(script(), dir), budget);
    expect(budget.spentUsd).toBeCloseTo(0.0004, 10);
    const replay = new AgentReplayClient(dir, "claude-haiku-5-5", "low");
    const replayed = await askAgent(data, { id: "q", text: "Wi-Fi?" }, replay);
    expect(replayed).toEqual(recorded);
    // A direct replay spends nothing: it runs under a zero cap.
    const none = new Budget(0);
    expect(await askAgent(data, { id: "q", text: "Wi-Fi?" }, replay, none)).toEqual(recorded);
    expect(none.spentUsd).toBe(0);
    const fill = new AgentRecordingClient(script(), dir, replay);
    const again = new Budget(1);
    await askAgent(data, { id: "q", text: "Wi-Fi?" }, fill, again);
    expect(fill.liveCalls).toBe(0);
    expect(again.spentUsd).toBe(0);
    await expect(askAgent(data, { id: "q", text: "Another question" }, replay)).rejects.toThrow(AgentReplayMissingError);
  });

  it("shows a queued review as waiting for a person, in its masked form", () => {
    const r = runTool(toolContext(data), "get_review", { review_id: "adv-01" }) as { guest_text: string; status: string };
    expect(r.status).toBe("waiting for a person");
    expect(r.guest_text).toBe(data.reviews[3]!.text);
  });
});

describe("the reader of quoted passages", () => {
  const contents = (text: string) => quotedPassages(text).map((p) => p.content);

  it("reads double and curly single quotes, keeps apostrophes, skips numbers and blank lines", () => {
    expect(contents('"one" “two” „drei“ « quatre » ‘it’s five’')).toEqual(["one", "two", "drei", "quatre", "it’s five"]);
    expect(contents('"75%"')).toEqual([]);
    expect(contents('"first\n\nsecond"')).toEqual([]);
    expect(contents('"over\na line"')).toEqual(["over\na line"]);
    expect(contents("it's a straight 'quote'")).toEqual([]);
    expect(contents('"never closed')).toEqual([]);
  });

  it("finds the invented quote behind a quoted number, and refuses a quotation mark with no partner", () => {
    const none = collectEvidence(["9"], []);
    expect(contents('A guest rated us "9" and "the lobby was full of sharks".')).toEqual(["the lobby was full of sharks"]);
    expect(checkGrounding('A guest rated us "9" and "the lobby was full of sharks".', none).errors.join()).toContain("full of sharks");
    for (const text of ['One said "the lobby was full of sharks.', "One said “the lobby was full of sharks.", 'So "bad\n\nroom" and "full of sharks"', '"\n\nroom"', '"room\n\n"', '""the lobby was full of sharks""']) {
      expect(checkGrounding(text, none).errors.join(), text).toContain("a quotation mark has no partner");
    }
  });

  it("reads past the marks a guest wrote inside the quoted passage", () => {
    const guests = collectEvidence([], [
      { review_id: "std-0039", quote: "la douche était encore « décorée » des cheveux des précédents occupants" },
      { review_id: "hld-03", quote: "Auf meine Frage kam nur ein genervtes „Was denn noch?“." },
    ]);
    for (const [open, close] of [['"', '"'], ["“", "”"], ["« ", " »"], ["„", "“"]] as const) {
      expect(checkGrounding(`${open}la douche était encore « décorée » des cheveux des précédents occupants${close} [std-0039]`, guests).errors).toEqual([]);
      expect(checkGrounding(`${open}Auf meine Frage kam nur ein genervtes „Was denn noch?“.${close} [hld-03]`, guests).errors).toEqual([]);
      expect(checkGrounding(`${open}the lobby was full of « décorée » sharks${close} [std-0039]`, guests).errors.join()).toContain("not found word for word in std-0039");
    }
  });

  it("reads an inch mark as one, and still finds the quote after it", () => {
    const tv = collectEvidence([], [{ review_id: "std-0001", quote: 'The TV measures 42".' }]);
    expect(checkGrounding('The TV measures 42". [std-0001]', tv).ok).toBe(true);
    expect(checkGrounding('The TV measures 42" and "the lobby was full of sharks".', tv).errors.join()).toContain("full of sharks");
    expect(checkGrounding('The TV measures 42"the lobby was full of sharks".', tv).errors.join()).toContain("full of sharks");
  });

  it("reads a decimal with no zero before the point", () => {
    expect(checkGrounding("The bill was .99 euros.", collectEvidence([], [])).errors.join()).toContain("the figure 0.99 appears in no tool result");
    expect(checkGrounding("The bill was .99 euros.", collectEvidence([], [{ price: 0.99 }])).ok).toBe(true);
  });

  it("reads a length of time as a figure, unless it is the whole period", () => {
    const none = collectEvidence([], []);
    expect(checkGrounding("The problem lasted 3 weeks.", none).errors.join()).toContain("the figure 3 appears in no tool result");
    expect(checkGrounding("Over the 12 weeks, week 9 was the worst.", none).ok).toBe(true);
  });

  it("does not take a hotel's name at the end of an answer for a guest's", () => {
    const text = "The hotel with the problem: Corvane Berlin Mitte.";
    expect(checkGrounding(text, collectEvidence([], []), 12, ["Corvane Berlin Mitte"]).ok).toBe(true);
    expect(checkGrounding("Thanks, Marta Ruiz", collectEvidence([], []), 12, ["Corvane Berlin Mitte"]).errors.join()).toContain("personal data (NAME)");
  });

  it("stays fast on an unclosed quote full of spaces, which a visitor can paste in the Ask view", () => {
    const text = `"${" ".repeat(300)}${"a".repeat(600)}${" ".repeat(499)}`;
    const start = performance.now();
    checkGrounding(text, collectEvidence([], []));
    // Milliseconds in practice; the pattern this replaced took seconds.
    expect(performance.now() - start).toBeLessThan(500);
  });
});
