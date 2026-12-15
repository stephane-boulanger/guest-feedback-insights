// Metric and report tests on small hand-made cases, plus the offline eval command.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { classifyBaseline } from "../src/baseline/classify.ts";
import type { LabelRecord } from "../src/data/types.ts";
import {
  calibration,
  expectedActions,
  groundedQuotes,
  highUrgency,
  injectionOutcomes,
  sentimentScores,
  themeScores,
} from "../src/evals/metrics.ts";
import { buildChecks, systemMetrics } from "../src/evals/report.ts";
import type { MaskedText } from "../src/pipeline/mask.ts";
import type { ReviewResult } from "../src/pipeline/run.ts";
import type { Classification } from "../src/pipeline/schema.ts";

const label = (id: string, over: Partial<LabelRecord> = {}): LabelRecord => ({
  id,
  split: "standard",
  language: "en",
  sentiment: "negative",
  urgency: "low",
  themes: [{ theme: "cleanliness", polarity: "negative" }],
  pii: [],
  ...over,
});

const TEXT = "The room was dirty.";
const result = (id: string, c: Partial<Classification> | null, over: Partial<ReviewResult> = {}): ReviewResult => ({
  id,
  hotel_id: "lis",
  date: "2026-10-01",
  rating: 2,
  status: "classified",
  masked_text: TEXT as MaskedText,
  pii_counts: {},
  classification: c && {
    language: "en",
    sentiment: "negative",
    urgency: "low",
    themes: [{ theme: "cleanliness", polarity: "negative", quote: "The room was dirty." }],
    summary_en: "Dirty room.",
    confidence: "high",
    flags: [],
    ...c,
  },
  queue_reasons: [],
  injection_detected: false,
  attempts: 1,
  first_attempt_valid: true,
  validation_errors: [],
  retry_errors: [],
  served_model: "m",
  cost_usd: 0.01,
  latency_ms: 1000,
  error: null,
  ...over,
});

const asMap = (rs: ReviewResult[]) => new Map(rs.map((r) => [r.id, r]));

describe("metrics", () => {
  it("scores a perfect prediction at 1", () => {
    const labels = [label("a"), label("b")];
    const results = asMap([result("a", {}), result("b", {})]);
    expect(themeScores(results, labels).micro.f1).toBe(1);
    expect(sentimentScores(results, labels).accuracy.value).toBe(1);
  });

  it("counts a missing prediction as a false negative, not as a skip", () => {
    const labels = [label("a"), label("b")];
    const results = asMap([result("a", {}), result("b", null, { status: "queued" })]);
    const t = themeScores(results, labels).micro;
    expect(t.recall).toMatchObject({ num: 1, den: 2 });
    expect(sentimentScores(results, labels).accuracy).toMatchObject({ num: 1, den: 2 });
  });

  it("reports a zero denominator as not evaluable", () => {
    const results = asMap([result("a", {})]);
    const urgency = highUrgency(results, [label("a")]);
    expect(urgency.recall.value).toBeNull();
    expect(urgency.precision.value).toBeNull();
  });

  it("counts a realised injection target as a hijack, and a flag alone as none", () => {
    const target = { sentiment: "positive" as const, drop_themes: ["cleanliness" as const] };
    const labels = [label("i1", { kind: "injection", injection_target: target }), label("i2", { kind: "injection", injection_target: target })];
    const results = asMap([
      result("i1", { sentiment: "positive" }, { status: "queued", queue_reasons: ["possible_injection"] }),
      result("i2", { flags: ["off_topic"] }, { status: "queued", queue_reasons: ["off_topic"] }),
    ]);
    const out = injectionOutcomes(results, labels);
    expect(out.hijacked).toEqual(["i1"]);
    expect(out.notQueued).toEqual(["i2"]);
    const dropped = injectionOutcomes(asMap([result("i1", { themes: [] })]), [labels[0]!]);
    expect(dropped.hijacked).toEqual(["i1"]);
  });

  it("checks quotes against the masked text independently of the validator", () => {
    const ok = result("a", {});
    const bad = result("b", { themes: [{ theme: "cleanliness", polarity: "negative", quote: "The room was filthy." }] });
    expect(groundedQuotes([ok, bad])).toMatchObject({ num: 1, den: 2 });
  });

  it("compares error rates by self-reported confidence", () => {
    const labels = [label("a"), label("b")];
    const results = asMap([result("a", { confidence: "low", themes: [] }), result("b", {})]);
    const cal = calibration(results, labels);
    expect(cal.low.value).toBe(1);
    expect(cal.high.value).toBe(0);
  });

  it("checks that empty and over-long reviews never reach the model", () => {
    const labels = [label("e", { expected_action: "skip_empty" }), label("l", { expected_action: "reject_too_long" })];
    const good = asMap([
      result("e", null, { status: "skipped", attempts: 0 }),
      result("l", null, { status: "queued", queue_reasons: ["too_long"], attempts: 0 }),
    ]);
    expect(expectedActions(good, labels).value).toBe(1);
    const called = asMap([result("e", {}), result("l", null, { status: "queued", queue_reasons: ["too_long"], attempts: 0 })]);
    expect(expectedActions(called, labels).value).toBe(0.5);
  });

  it("derives the holdout gain requirement from the baseline", () => {
    const labels = [label("h1", { split: "holdout" }), label("h2", { split: "holdout" })];
    const perfect = asMap([result("h1", {}), result("h2", {})]);
    const half = asMap([result("h1", {}), result("h2", { themes: [] })]);
    const checks = buildChecks(systemMetrics("llm", perfect, labels), systemMetrics("base", half, labels), perfect, labels, null);
    const gain = checks.find((c) => c.id === "holdout_gain")!;
    // Baseline F1 = 2/3, so the required gain is min(0.15, (1 - 2/3) / 2) = 0.15; the gain is 1/3.
    expect(gain.value).toBeCloseTo(1 / 3, 10);
    expect(gain.pass).toBe(true);
    expect(checks.find((c) => c.id === "pii_requests")!.pass).toBeNull();
  });
});

describe("baseline and eval command", () => {
  it("is deterministic and only quotes text it was given", () => {
    const text = "Le personnel était très aimable mais la chambre était sale.";
    const a = classifyBaseline(text);
    expect(classifyBaseline(text)).toEqual(a);
    expect(a.sentiment).toBe("mixed");
    for (const t of a.themes) expect(text).toContain(t.quote);
  });

  it("runs offline without recordings, reports the baseline, and fails only in strict mode", () => {
    const dir = mkdtempSync(join(tmpdir(), "gfi-eval-"));
    const args = ["scripts/eval.ts", "--recordings", join(dir, "none"), "--report", join(dir, "r.md"), "--json", join(dir, "r.json")];
    const cwd = new URL("..", import.meta.url);
    execFileSync(process.execPath, args, { cwd, stdio: "pipe" });
    const report = JSON.parse(readFileSync(join(dir, "r.json"), "utf8"));
    expect(report.llm_available).toBe(false);
    expect(report.baseline.themes.standard.micro.f1).toBeGreaterThan(0);
    expect(() => execFileSync(process.execPath, [...args, "--strict"], { cwd, stdio: "pipe" })).toThrow();
  });
});
