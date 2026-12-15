// Aggregations shared by the console and the digest, and the digest's e-mail constraints.

import { describe, expect, it } from "vitest";
import { renderDigest } from "../src/digest/render.ts";
import { kpis, movers, reviewQueue, themeBalance, weeklyNegativeShare, type InsightReview, type Insights } from "../src/insights/aggregate.ts";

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
    expect(top).toEqual({ theme: "connectivity", thisWeek: 3, reference: 0.25, change: 2.75 });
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

  it("names its source and the invented data", () => {
    expect(html).toContain("Classified by m (effort low, prompt v1)");
    expect(html).toContain("invented for this demo");
  });
});
