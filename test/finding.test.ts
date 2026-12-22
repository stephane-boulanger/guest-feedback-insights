import { describe, expect, it } from "vitest";
import { describeFinding } from "../src/agent/finding.ts";
import { collectEvidence } from "../src/agent/ground.ts";
import { runTool, toolContext, TOOL_NAMES } from "../src/agent/tools.ts";
import { data } from "./agent-fixture.ts";

const hotel = (name: string, negative: number, mentions: number) => ({ hotel: name, mentions, negative, negative_share_pct: mentions ? Math.round((1000 * negative) / mentions) / 10 : null });

describe("the one-line finding of a tool call", () => {
  it("names the hotel with the highest share, not the highest count", () => {
    expect(describeFinding("compare_hotels", { hotels: [hotel("Lyon", 10, 40), hotel("Berlin", 9, 12)] })).toBe("Highest share of negative mentions: Berlin (75%, 9 of 12 mentions)");
  });

  it("names every member of a tie", () => {
    expect(describeFinding("compare_hotels", { hotels: [hotel("Lyon", 1, 2), hotel("Berlin", 2, 4)] })).toBe("Highest share of negative mentions: Lyon and Berlin (50%)");
    const weeks = [3, 5, 5, 1].map((negative, i) => ({ week: i + 8, negative }));
    expect(describeFinding("theme_by_week", { weeks })).toBe("14 negative mentions in 4 weeks, in every week, most in weeks 9 and 10 (5 each)");
  });

  it("says which weeks hold the negative mentions", () => {
    const line = (...negative: number[]) => describeFinding("theme_by_week", { weeks: negative.map((n, i) => ({ week: i + 1, negative: n })) });
    expect(line(2, 2, 3, 0, 0, 1)).toBe("8 negative mentions in 6 weeks, all in weeks 1 to 3 and 6, most in week 3 (3)");
    expect(line(1, 1, 0, 2, 1)).toBe("5 negative mentions in 5 weeks, all in weeks 1, 2, 4 and 5, most in week 4 (2)");
    // Three weeks or fewer: the count of each.
    expect(line(0, 2, 1, 0)).toBe("3 negative mentions in 4 weeks: 2 in week 2 and 1 in week 3");
    expect(line(0, 1, 0)).toBe("1 negative mention in 3 weeks: 1 in week 2");
  });

  it("says so when nothing is negative, instead of naming a leader", () => {
    expect(describeFinding("compare_hotels", { hotels: [hotel("Lyon", 0, 3), hotel("Berlin", 0, 0)] })).toBe("No negative mention in the classified reviews, at any hotel");
    expect(describeFinding("theme_by_week", { weeks: [{ week: 1, negative: 0 }] })).toBe("No negative mention in the classified reviews, over 1 week");
    expect(describeFinding("theme_summary", { themes: [] })).toBe("No negative mention in the classified reviews");
    expect(describeFinding("review_queue", { total: 0, by_reason: [] })).toBe("0 reviews waiting for a person");
  });

  it("covers every tool the agent has, on real tool output", () => {
    const ctx = toolContext(data);
    const range = { hotel: "all", from_week: 1, to_week: 12 };
    const inputs: Record<string, unknown> = {
      theme_summary: range,
      theme_by_week: { theme: "connectivity", hotel: "all" },
      compare_hotels: { theme: "connectivity", from_week: 1, to_week: 12 },
      // More matches than quotes returned: both numbers are in the line.
      find_quotes: { ...range, theme: "cleanliness", polarity: "any" },
      get_review: { review_id: data.reviews[0]!.id },
      list_alerts: range,
      review_queue: { hotel: "all" },
    };
    for (const name of TOOL_NAMES) {
      const line = describeFinding(name, runTool(ctx, name, inputs[name]));
      expect(line, name).toBeTruthy();
      expect(line, name).not.toMatch(/undefined|null|NaN/);
      // The agent reads this line and may copy its figures: the evidence check must find each of them in the result.
      const { figures } = collectEvidence([], [runTool(ctx, name, inputs[name])]);
      const said = collectEvidence([line!.replace(/in \d+ weeks?/, "")], []).figures;
      expect([...said].filter((f) => !figures.has(f)), `${name}: ${line}`).toEqual([]);
    }
    expect(describeFinding("unknown_tool", {})).toBeNull();
  });
});
