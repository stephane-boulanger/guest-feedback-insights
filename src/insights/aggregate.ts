// The console's data contract and the aggregations shared by the console and the weekly digest.
// Pure functions, no Node or DOM import: this module runs in the browser and in scripts.

import type { PiiKind } from "../pipeline/mask.ts";
import type { Polarity, Sentiment, ThemeId, Urgency } from "../taxonomy.ts";

export interface InsightTheme {
  theme: ThemeId;
  polarity: Polarity;
  quote: string;
}

export interface InsightReview {
  id: string;
  hotel_id: string;
  date: string;
  /** 1-based week of the reporting period. */
  week: number;
  rating: number;
  status: "classified" | "queued" | "skipped" | "error";
  language: string | null;
  sentiment: Sentiment | null;
  urgency: Urgency | null;
  themes: InsightTheme[];
  summary: string;
  queue_reasons: string[];
  /** The review after masking: the only form that leaves the pipeline. */
  text: string;
  /** How the pipeline handled it, for the Pipeline view. Absent from older data files. */
  trace?: ReviewTrace;
}

export interface ReviewTrace {
  pii: Partial<Record<PiiKind, number>>;
  /** The local tripwire, before any model call. */
  injection_heuristic: boolean;
  /** Model calls for this review; 0 for the keyword baseline and for reviews stopped by a guard. */
  attempts: number;
  first_try_valid: boolean | null;
  /** Why the first output was rejected; sent back to the model with the retry. */
  validation_errors: string[];
  /** Why the retry was rejected too; absent in data built before retries carried the errors. */
  retry_errors?: string[];
  model: string | null;
  cost_usd: number;
  latency_ms: number;
  confidence: "high" | "low" | null;
  flags: string[];
}

/** Reviews picked by the build to show the pipeline at work, each for one behaviour. */
export interface Featured {
  id: string;
  title: string;
  why: string;
}

export interface Insights {
  source: { kind: "llm" | "baseline"; model: string | null; effort: string | null; prompt_version: string };
  group: string;
  period: { start: string; week_starts: string[] };
  hotels: { id: string; name: string; city: string }[];
  themes: { id: ThemeId; label: string }[];
  reviews: InsightReview[];
  featured?: Featured[];
}

export interface Filter {
  hotel: string; // "all" or a hotel id
  fromWeek: number;
  toWeek: number;
}

export const inScope = (r: InsightReview, f: Filter) =>
  (f.hotel === "all" || r.hotel_id === f.hotel) && r.week >= f.fromWeek && r.week <= f.toWeek;

/** Only classified reviews feed the figures: a queued review waits for a person, whatever the model said. */
export const analysed = (r: InsightReview) => r.status === "classified" && r.sentiment !== null;
const hasNegative = (r: InsightReview) => r.themes.some((t) => t.polarity === "negative");

export interface Kpis {
  received: number;
  analysed: number;
  negativeShare: number | null;
  alerts: number;
  queued: number;
}

/** The run, stage by stage: what the Pipeline view draws. */
export interface Funnel {
  received: number;
  withPii: number;
  piiValues: number;
  skipped: number;
  tooLong: number;
  /** Reviews that reached the classifier: the model, or the keyword baseline in the demo build. */
  classifiedBy: number;
  injectionHeuristic: number;
  modelCalls: number;
  firstTryValid: number;
  retried: number;
  classified: number;
  queued: number;
  costUsd: number;
  latencyP95Ms: number | null;
}

export function funnel(reviews: InsightReview[]): Funnel {
  const traced = reviews.map((r) => r.trace);
  const piiPer = traced.map((t) => (t ? Object.values(t.pii).reduce((s, n) => s + (n ?? 0), 0) : 0));
  const skipped = reviews.filter((r) => r.status === "skipped").length;
  const tooLong = reviews.filter((r) => r.queue_reasons.includes("too_long")).length;
  const latencies = traced.filter((t) => t && t.attempts > 0).map((t) => t!.latency_ms).sort((a, b) => a - b);
  return {
    received: reviews.length,
    withPii: piiPer.filter((n) => n > 0).length,
    piiValues: piiPer.reduce((s, n) => s + n, 0),
    skipped,
    tooLong,
    classifiedBy: reviews.length - skipped - tooLong,
    injectionHeuristic: traced.filter((t) => t?.injection_heuristic).length,
    modelCalls: traced.reduce((s, t) => s + (t?.attempts ?? 0), 0),
    firstTryValid: traced.filter((t) => t?.first_try_valid === true).length,
    retried: traced.filter((t) => (t?.attempts ?? 0) > 1).length,
    classified: reviews.filter(analysed).length,
    queued: reviews.filter(awaitingReview).length,
    costUsd: traced.reduce((s, t) => s + (t?.cost_usd ?? 0), 0),
    latencyP95Ms: latencies.length === 0 ? null : latencies[Math.min(latencies.length - 1, Math.ceil(latencies.length * 0.95) - 1)]!,
  };
}

/** Waiting for a person: queued by a guard or the model, or not classified because the API failed. */
export const awaitingReview = (r: InsightReview) => r.status === "queued" || r.status === "error";

export function kpis(reviews: InsightReview[]): Kpis {
  const done = reviews.filter(analysed);
  return {
    received: reviews.length,
    analysed: done.length,
    negativeShare: done.length === 0 ? null : done.filter(hasNegative).length / done.length,
    alerts: reviews.filter((r) => r.urgency === "high").length,
    queued: reviews.filter(awaitingReview).length,
  };
}

export interface WeekPoint {
  week: number;
  analysed: number;
  negative: number;
  /** Share of analysed reviews with at least one negative mention; null without reviews. */
  share: number | null;
}

export function weeklyNegativeShare(reviews: InsightReview[], fromWeek: number, toWeek: number): WeekPoint[] {
  const points: WeekPoint[] = [];
  for (let week = fromWeek; week <= toWeek; week++) {
    const done = reviews.filter((r) => r.week === week && analysed(r));
    const negative = done.filter(hasNegative).length;
    points.push({ week, analysed: done.length, negative, share: done.length === 0 ? null : negative / done.length });
  }
  return points;
}

export interface ThemeBalance {
  theme: ThemeId;
  positive: number;
  negative: number;
  neutral: number;
}

export function themeBalance(reviews: InsightReview[], themeIds: readonly ThemeId[]): ThemeBalance[] {
  const rows = new Map(themeIds.map((t) => [t, { theme: t, positive: 0, negative: 0, neutral: 0 }]));
  for (const r of reviews.filter(analysed)) for (const t of r.themes) rows.get(t.theme)![t.polarity]++;
  return [...rows.values()].sort((a, b) => b.negative - a.negative || b.positive - a.positive);
}

/** Negative mentions per theme and week. */
export function negativeHeat(reviews: InsightReview[], themeIds: readonly ThemeId[], fromWeek: number, toWeek: number) {
  const weeks = Array.from({ length: toWeek - fromWeek + 1 }, (_, i) => fromWeek + i);
  const cells = themeIds.map((theme) => ({
    theme,
    counts: weeks.map((week) => reviews.filter((r) => analysed(r) && r.week === week && r.themes.some((t) => t.theme === theme && t.polarity === "negative")).length),
  }));
  const max = Math.max(0, ...cells.flatMap((c) => c.counts));
  return { weeks, cells, max };
}

export const alerts = (reviews: InsightReview[]) =>
  reviews.filter((r) => r.urgency === "high").sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

export const reviewQueue = (reviews: InsightReview[]) =>
  reviews.filter(awaitingReview).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));

export function queueReasonCounts(reviews: InsightReview[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const r of reviewQueue(reviews)) for (const q of r.queue_reasons) counts.set(q, (counts.get(q) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export interface Mover {
  theme: ThemeId;
  thisWeek: number;
  /** Mean negative mentions over the previous weeks used as the reference (up to four). */
  reference: number;
  /** How many earlier weeks the reference averages: 0 in the first week, then up to four. */
  referenceWeeks: number;
  change: number;
}

/** Themes whose negative mentions moved most against the mean of the previous four weeks. */
export function movers(reviews: InsightReview[], themeIds: readonly ThemeId[], week: number, hotel = "all"): Mover[] {
  const scoped = reviews.filter((r) => analysed(r) && (hotel === "all" || r.hotel_id === hotel));
  const neg = (theme: ThemeId, w: number) =>
    scoped.filter((r) => r.week === w && r.themes.some((t) => t.theme === theme && t.polarity === "negative")).length;
  const previous = [1, 2, 3, 4].map((d) => week - d).filter((w) => w >= 1);
  return themeIds
    .map((theme) => {
      const thisWeek = neg(theme, week);
      const reference = previous.length === 0 ? 0 : previous.reduce((s, w) => s + neg(theme, w), 0) / previous.length;
      return { theme, thisWeek, reference, referenceWeeks: previous.length, change: thisWeek - reference };
    })
    .sort((a, b) => b.change - a.change || a.theme.localeCompare(b.theme));
}

export interface Voice {
  review: InsightReview;
  theme: ThemeId;
  polarity: "positive" | "negative";
  quote: string;
}

const latestFirst = (a: InsightReview, b: InsightReview) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

/**
 * Three reviews that sum up a week, chosen by rule: the latest complaint on the week's most-criticised theme, the
 * latest praise on its most-praised theme, then the latest complaint on another theme (or praise if none).
 */
export function representativeVoices(reviews: InsightReview[], themeIds: readonly ThemeId[], week: number, hotel = "all"): Voice[] {
  const scoped = reviews.filter((r) => analysed(r) && r.week === week && (hotel === "all" || r.hotel_id === hotel)).sort(latestFirst);
  const count = (theme: ThemeId, polarity: Voice["polarity"]) =>
    scoped.filter((r) => r.themes.some((t) => t.theme === theme && t.polarity === polarity)).length;
  const top = (polarity: Voice["polarity"], exclude: ThemeId[]) =>
    themeIds
      .filter((t) => !exclude.includes(t) && count(t, polarity) > 0)
      .sort((a, b) => count(b, polarity) - count(a, polarity) || themeIds.indexOf(a) - themeIds.indexOf(b))[0];
  const voices: Voice[] = [];
  const pick = (theme: ThemeId | undefined, polarity: Voice["polarity"]) => {
    if (!theme) return;
    const review = scoped.find((r) => !voices.some((v) => v.review.id === r.id) && r.themes.some((t) => t.theme === theme && t.polarity === polarity));
    const mention = review?.themes.find((t) => t.theme === theme && t.polarity === polarity);
    if (review && mention) voices.push({ review, theme, polarity, quote: mention.quote });
  };
  const complaint = top("negative", []);
  const praise = top("positive", []);
  pick(complaint, "negative");
  pick(praise, "positive");
  const other = top("negative", complaint ? [complaint] : []);
  if (other) pick(other, "negative");
  else pick(top("positive", praise ? [praise] : []), "positive");
  return voices.slice(0, 3);
}

/**
 * Actions the figures point to, written as suggestions for the team: simple rules, no model. At most three.
 */
export function suggestedActions(
  reviews: InsightReview[],
  themeIds: readonly ThemeId[],
  week: number,
  label: (t: ThemeId) => string,
  hotelName: (id: string) => string,
): string[] {
  const thisWeek = reviews.filter((r) => r.week === week);
  const out: string[] = [];
  const urgent = alerts(thisWeek);
  if (urgent.length > 0) {
    out.push(
      urgent.length === 1
        ? "Reply today to the high-urgency review above, and check it with the hotel concerned."
        : `Reply today to the ${urgent.length} high-urgency reviews above, and check each with the hotel concerned.`,
    );
  }
  // A rise needs earlier weeks to rise against: none in the first week.
  const rising = movers(reviews, themeIds, week).find((m) => m.referenceWeeks > 0 && m.change >= 1);
  if (rising) {
    const byHotel = new Map<string, number>();
    for (const r of thisWeek.filter(analysed)) {
      if (r.themes.some((t) => t.theme === rising.theme && t.polarity === "negative")) byHotel.set(r.hotel_id, (byHotel.get(r.hotel_id) ?? 0) + 1);
    }
    const [hotel, n] = [...byHotel.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
    const where = hotel ? ` at ${hotelName(hotel)} (${n} of the ${complaints(rising.thisWeek)})` : "";
    out.push(`Look into ${label(rising.theme)}${where}: ${complaints(rising.thisWeek)} this week against ${averageOver(rising.reference, rising.referenceWeeks)}.`);
  }
  const waiting = thisWeek.filter(awaitingReview).length;
  if (waiting > 0) out.push(`Clear the review queue: ${waiting} review${waiting === 1 ? " waits" : "s wait"} for a person.`);
  return out.slice(0, 3);
}

const complaints = (n: number) => `${n} complaint${n === 1 ? "" : "s"}`;

/** "1.5 a week over the previous 4 weeks", or "1 the previous week" when there is only one. */
export const averageOver = (mean: number, weeks: number) =>
  weeks === 1 ? `${Number.isInteger(mean) ? mean : mean.toFixed(1)} the previous week` : `${mean.toFixed(1)} a week over the previous ${weeks} weeks`;

/** "the previous week" or "the previous 3 weeks". */
export const previousWeeks = (weeks: number) => (weeks === 1 ? "the previous week" : `the previous ${weeks} weeks`);

export const weekLabel = (insights: Insights, week: number) => {
  const start = insights.period.week_starts[week - 1];
  return start ? `Week ${week} · ${formatDay(start)}` : `Week ${week}`;
};

export function formatDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export const QUEUE_REASON_LABELS: Record<string, string> = {
  invalid_output: "Invalid output",
  refusal: "Model refusal",
  possible_injection: "Possible injection",
  unsupported_language: "Unsupported language",
  off_topic: "Off topic",
  empty_or_noise: "Empty or noise",
  too_long: "Too long",
  pii_residual: "Personal data in output",
  api_error: "API error",
  low_confidence: "Low confidence",
};
