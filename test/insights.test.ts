// Aggregations shared by the console and the digest, and the digest's e-mail constraints.

import { describe, expect, it } from "vitest";
import { renderDigest } from "../src/digest/render.ts";
import {
  kpis,
  movers,
  representativeVoices,
  reviewQueue,
  suggestedActions,
  themeBalance,
  weeklyNegativeShare,
  type InsightReview,
  type Insights,
} from "../src/insights/aggregate.ts";

const review = (over: Partial<InsightReview>): InsightReview => ({
  id: "r",
  hotel_id: "lis",
  date: "2026-12-01",
  week: 11,
  rating: 2,
  status: "classified",
  language: "en",
  sentiment: "negative",
  urgency: "low",
  themes: [{ theme: "connectivity", polarity: "negative", quote: "Wi-Fi kept dropping." }],
  summary: "Unstable Wi-Fi.",
  queue_reasons: [],
  text: "Wi-Fi kept dropping.",
  ...over,
});

const insights = (reviews: InsightReview[]): Insights => ({
  source: { kind: "llm", model: "m", effort: "low", prompt_version: "v1" },
  group: "Test Hotels",
  period: { start: "2026-09-21", week_starts: Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2026, 8, 21 + i * 7)).toISOString().slice(0, 10)) },
  hotels: [{ id: "lis", name: "Test <Lisbon>", city: "Lisbon" }],
  themes: [
    { id: "connectivity", label: "Wi-Fi & tech" },
    { id: "cleanliness", label: "Cleanliness" },
  ],
  reviews,
});

describe("aggregations", () => {
  it("keep queued reviews out of the figures but count them in the queue and alerts", () => {
    const rs = [
      review({ id: "a" }),
      review({ id: "b", status: "queued", queue_reasons: ["possible_injection"], urgency: "high", sentiment: "positive" }),
      review({ id: "c", sentiment: "positive", themes: [{ theme: "cleanliness", polarity: "positive", quote: "Spotless." }] }),
    ];
    expect(kpis(rs)).toEqual({ received: 3, analysed: 2, negativeShare: 0.5, alerts: 1, queued: 1 });
    const balance = themeBalance(rs, ["connectivity", "cleanliness"]);
    expect(balance.find((b) => b.theme === "connectivity")).toMatchObject({ negative: 1, positive: 0 });
  });

  it("put API errors in the queue, out of the figures", () => {
    const rs = [
      review({ id: "a" }),
      review({ id: "e", status: "error", queue_reasons: ["api_error"], sentiment: null, themes: [] }),
    ];
    expect(kpis(rs)).toMatchObject({ received: 2, analysed: 1, queued: 1 });
    expect(reviewQueue(rs).map((r) => r.id)).toEqual(["e"]);
  });

  it("report a week without reviews as empty, not as zero", () => {
    const points = weeklyNegativeShare([review({ id: "a" })], 10, 11);
    expect(points).toEqual([
      { week: 10, analysed: 0, negative: 0, share: null },
      { week: 11, analysed: 1, negative: 1, share: 1 },
    ]);
  });

  it("rank movers against the mean of the four previous weeks", () => {
    const rs = [
      ...[1, 2, 3].map((i) => review({ id: `n${i}`, week: 11 })),
      review({ id: "p", week: 8 }),
    ];
    const [top] = movers(rs, ["connectivity", "cleanliness"], 11);
    expect(top).toEqual({ theme: "connectivity", thisWeek: 3, reference: 0.25, referenceWeeks: 4, change: 2.75 });
  });
});

describe("weekly digest", () => {
  const html = renderDigest(
    insights([review({ id: "a", urgency: "high", summary: "Bed bugs <script>alert(1)</script>", themes: [{ theme: "connectivity", polarity: "negative", quote: "“quoted” & <b>bold</b>" }] })]),
    11,
  );

  it("escapes every piece of review text", () => {
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>bold</b>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Test &lt;Lisbon&gt;");
  });

  it("stays e-mail safe: no script, no stylesheet, no external asset", () => {
    expect(html).not.toMatch(/<script|<link|<style|src=|url\(/i);
    expect(html).toContain('role="presentation"');
  });

  it("names its source and the fictional data", () => {
    expect(html).toContain("Classified by m (effort low, prompt v1)");
    expect(html).toContain("All reviews, hotels and guests are fictional.");
  });
});

describe("digest voices and suggestions", () => {
  const week = [
    review({ id: "c1", date: "2026-12-01", themes: [{ theme: "connectivity", polarity: "negative", quote: "Wi-Fi dropped." }] }),
    review({ id: "c2", date: "2026-12-03", themes: [{ theme: "connectivity", polarity: "negative", quote: "No signal upstairs." }] }),
    review({ id: "p1", date: "2026-12-02", sentiment: "positive", themes: [{ theme: "cleanliness", polarity: "positive", quote: "Spotless room." }] }),
    review({ id: "k1", date: "2026-12-02", themes: [{ theme: "cleanliness", polarity: "negative", quote: "Dusty shelves." }] }),
    review({ id: "u1", date: "2026-12-04", urgency: "high", status: "queued", queue_reasons: ["low_confidence"] }),
  ];
  const ids = ["connectivity", "cleanliness"] as const;

  it("picks the latest complaint on the top theme, a praise, then another complaint", () => {
    expect(representativeVoices(week, ids, 11).map((v) => [v.review.id, v.theme, v.polarity])).toEqual([
      ["c2", "connectivity", "negative"],
      ["p1", "cleanliness", "positive"],
      ["k1", "cleanliness", "negative"],
    ]);
  });

  it("writes suggestions from the figures only, at most three", () => {
    const actions = suggestedActions(week, ids, 11, (t) => (t === "connectivity" ? "Wi-Fi & tech" : "Cleanliness"), () => "Test Lisbon");
    expect(actions).toEqual([
      "Reply today to the high-urgency review above, and check it with the hotel concerned.",
      "Look into Wi-Fi & tech at Test Lisbon (2 of the 2 complaints): 2 complaints this week against 0.0 a week over the previous 4 weeks.",
      "Clear the review queue: 1 review waits for a person.",
    ]);
    expect(suggestedActions([], ids, 11, String, String)).toEqual([]);
  });

  it("agrees in number and names the weeks it compares with", () => {
    const one = [review({ id: "a", week: 2, date: "2026-09-29" })];
    expect(suggestedActions(one, ids, 2, () => "Wi-Fi & tech", () => "Test Lisbon")).toEqual([
      "Look into Wi-Fi & tech at Test Lisbon (1 of the 1 complaint): 1 complaint this week against 0 the previous week.",
    ]);
    // The first week has nothing to rise against.
    const first = [review({ id: "b", week: 1, date: "2026-09-22" })];
    expect(suggestedActions(first, ids, 1, String, String)).toEqual([]);
    expect(renderDigest(insights([...one, review({ id: "c", week: 1, date: "2026-09-22" })]), 2)).toContain("vs the previous week");
    const firstMail = renderDigest(insights(first), 1);
    expect(firstMail).toContain("no earlier week to compare with");
    expect(firstMail).not.toContain("average");
  });

  it("labels each action as a suggestion in the e-mail", () => {
    const mail = renderDigest(insights(week), 11);
    expect(mail).toContain("Three reviews that sum up the week");
    expect(mail.match(/>Suggestion</g)).toHaveLength(3);
    expect(mail).toContain("not a model; the team decides");
  });
});

describe("check values", () => {
  it("print counts whole and small costs with two significant digits", async () => {
    const { formatCheckValue } = await import("../src/evals/format.ts");
    expect([11, 1268, 0.000156, 0.986, 0, null].map((v) => formatCheckValue(v))).toEqual(["11", "1268", "0.00016", "0.986", "0", "n/a"]);
    // A value takes the unit of its threshold: a share held to "100%" reads as a percentage.
    expect(formatCheckValue(1, "n/a", "100%")).toBe("100%");
    expect(formatCheckValue(0.9875, "n/a", "100%")).toBe("98.8%");
  });
});
