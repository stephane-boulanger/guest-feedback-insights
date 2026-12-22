// One line per tool call: what the tool found, computed from its result, never written by the model. The agent reads this
// line with the result, and the Agent view shows the same one.
// The theme tools count classified reviews only, so "none found" names that scope: a queued review may still hold one.

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs: (string | number)[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Weeks in order, three or more in a row as one range: 1, 2, 3, 5 → "1 to 3", "5". */
function runs(weeks: number[]): string[] {
  const out: number[][] = [];
  for (const w of weeks) {
    const last = out.at(-1);
    if (last && w === last.at(-1)! + 1) last.push(w);
    else out.push([w]);
  }
  return out.flatMap((r) => (r.length < 3 ? r.map(String) : [`${r[0]} to ${r.at(-1)}`]));
}

const NONE = "No negative mention in the classified reviews";

/** Every item that reaches the highest value above zero, so that a tie names all of its members. */
function leaders<T>(items: T[], value: (x: T) => number | null) {
  const top = Math.max(0, ...items.map((x) => value(x) ?? 0));
  return { top, items: top > 0 ? items.filter((x) => value(x) === top) : [] };
}

interface HotelRow {
  hotel: string;
  mentions: number;
  negative: number;
  negative_share_pct: number | null;
}
interface WeekRow {
  week: number;
  negative: number;
}
interface ThemeRow {
  label: string;
  mentions: number;
  negative: number;
  negative_share_pct: number | null;
}

/** Returns null for a tool it does not know, so that a new tool shows its raw result rather than a wrong sentence. */
export function describeFinding(tool: string, result: unknown): string | null {
  switch (tool) {
    case "compare_hotels": {
      const { top, items } = leaders((result as { hotels: HotelRow[] }).hotels, (h) => h.negative_share_pct);
      if (items.length === 0) return `${NONE}, at any hotel`;
      const detail = items.length === 1 ? `, ${items[0]!.negative} of ${count(items[0]!.mentions, "mention")}` : "";
      return `Highest share of negative mentions: ${list(items.map((h) => h.hotel))} (${top}%${detail})`;
    }
    case "theme_by_week": {
      const { weeks } = result as { weeks: WeekRow[] };
      const { top, items } = leaders(weeks, (w) => w.negative);
      if (items.length === 0) return `${NONE}, over ${count(weeks.length, "week")}`;
      const total = weeks.reduce((s, w) => s + w.negative, 0);
      const peak = items.length === 1 ? `week ${items[0]!.week} (${top})` : `weeks ${list(items.map((w) => w.week))} (${top} each)`;
      const hit = weeks.filter((w) => w.negative > 0);
      const all = `${count(total, "negative mention")} in ${count(weeks.length, "week")}`;
      if (hit.length <= 3) return `${all}: ${list(hit.map((w) => `${w.negative} in week ${w.week}`))}`;
      const negative = hit.map((w) => w.week);
      const when = negative.length === weeks.length ? "in every week" : `all in weeks ${list(runs(negative))}`;
      return `${all}, ${when}, most in ${peak}`;
    }
    case "theme_summary": {
      const { themes } = result as { themes: ThemeRow[] };
      const { top, items } = leaders(themes, (t) => t.negative);
      if (items.length === 0) return NONE;
      const share = leaders(themes, (t) => t.negative_share_pct);
      const detail = share.items.length === 1 ? `, ${share.items[0]!.negative} of ${share.items[0]!.mentions}` : "";
      return `Most negative mentions: ${list(items.map((t) => t.label))} (${top}${items.length === 1 ? ` of ${items[0]!.mentions}` : " each"}). Highest negative share: ${list(share.items.map((t) => t.label))} (${share.top}%${detail})`;
    }
    case "find_quotes": {
      const r = result as { polarity: string; total_matches: number; all_mentions: Record<string, number>; quotes: unknown[] };
      const { mentions, ...kinds } = r.all_mentions;
      const split = list(Object.entries(kinds).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`));
      const found = r.polarity === "any" ? `${count(r.total_matches, "mention")}${split && `: ${split}`}` : `${r.total_matches} ${r.polarity} of ${count(mentions!, "mention")}`;
      return `${found}. ${count(r.quotes.length, "quote")} returned`;
    }
    case "get_review": {
      const r = result as { rating: number; status: string; queue_reasons: string[] };
      return `Rated ${r.rating}, ${r.status}${r.queue_reasons.length > 0 ? `: ${r.queue_reasons.join(", ").toLowerCase()}` : ""}`;
    }
    case "list_alerts": {
      const r = result as { total: number; total_counted: number; total_waiting_for_a_person: number };
      const waiting = r.total_waiting_for_a_person;
      return `${count(r.total, "high-urgency review")}${waiting === 0 ? ", none waiting for a person" : `: ${r.total_counted} counted in the figures and ${waiting} waiting for a person`}`;
    }
    case "review_queue": {
      const r = result as { total: number; high_urgency: number; by_reason: { reason: string; reviews: number }[] };
      const { top, items } = leaders(r.by_reason, (x) => x.reviews);
      if (r.total === 0) return "0 reviews waiting for a person";
      return `${count(r.total, "review")} waiting for a person, ${r.high_urgency} of them high urgency${items.length > 0 ? `, most often for: ${list(items.map((x) => x.reason.toLowerCase()))} (${top}${items.length > 1 ? " each" : ""})` : ""}`;
    }
    default:
      return null;
  }
}
