// The grounding check on the agent's final answer, run by code before the answer is accepted.
// Every cited review was returned by a tool, every figure appears in the given data or a tool result, every quoted
// passage is found word for word in a returned review, and no personal data is written out.

import { mask } from "../pipeline/mask.ts";

export const MAX_ANSWER_CHARS = 1200;

/** Review ids as the data spells them: std-0042, adv-07, hld-12. */
const REVIEW_ID = /\b(?:std|adv|hld)-\d{2,4}\b/g;
/** A bracketed citation, one or more ids: [std-0042] or [std-0042, std-0107]. */
const CITATION = /\[([^\]]*)\]/g;
/**
 * A figure: 12, 3.5, 1,025, 40 %, and a decimal comma as German, French or Spanish write it (41,7). Digits inside a
 * review id or a masked token are not figures.
 */
const FIGURE = /(?<![\w.,-])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![\w-])|(?<![\w.,-])\d+,\d{1,2}(?![\w,-])|(?<![\w.-])\d+(?:\.\d+)?(?![\w-])/g;
/** Words that make a number a week of the period: "week 9", "weeks 9 and 10", "12 weeks", "Woche 9", "semaine 9". */
const WEEK_BEFORE = /\b(?:weeks?|wochen?|semaines?|semanas?|kw)\b[^.;:]{0,18}$/i;
const WEEK_AFTER = /^\s*(?:weeks?|wochen?|semaines?|semanas?)\b/i;
/** ISO dates in tool results: their day, month and year may be written out ("23 November 2026"). */
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
/** A quoted passage of three words or more, in straight or curly quotes. */
const QUOTED = /["“„«]\s*([^"“”„«»]{12,}?)\s*["”»]/g;

export interface Evidence {
  /** Ids of the reviews the tools returned in this run. */
  reviewIds: Set<string>;
  /** Every number in the instructions, the question and the tool results. */
  figures: Set<number>;
  /** Every string a tool returned (quotes, guest texts, summaries), whitespace normalised. */
  texts: string[];
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const toNumber = (token: string) => Number(/^\d+,\d{1,2}$/.test(token) ? token.replace(",", ".") : token.replace(/,/g, ""));

function figuresIn(text: string, into: Set<number>) {
  for (const m of text.replace(REVIEW_ID, " ").matchAll(FIGURE)) into.add(toNumber(m[0]));
  for (const m of text.matchAll(ISO_DATE)) for (const part of m.slice(1)) into.add(Number(part));
}

/**
 * Collects what the answer may rely on: the question and every tool result. The instructions are not evidence: their
 * week numbers would let any small count through; weeks are checked by their wording instead.
 */
export function collectEvidence(given: string[], toolResults: unknown[]): Evidence {
  const evidence: Evidence = { reviewIds: new Set(), figures: new Set(), texts: [] };
  for (const g of given) figuresIn(g, evidence.figures);
  const walk = (v: unknown, key?: string) => {
    if (typeof v === "number") evidence.figures.add(v);
    else if (typeof v === "string") {
      if (key === "review_id") evidence.reviewIds.add(v);
      figuresIn(v, evidence.figures);
      evidence.texts.push(norm(v));
    } else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  toolResults.forEach((r) => walk(r));
  return evidence;
}

export interface Grounding {
  ok: boolean;
  errors: string[];
  citations: string[];
  figures: number[];
  quotes: string[];
}

export function checkGrounding(answer: string, evidence: Evidence, weeks = 12): Grounding {
  const errors: string[] = [];
  if (answer.trim() === "") errors.push("the answer is empty");
  if (answer.length > MAX_ANSWER_CHARS) errors.push(`the answer has ${answer.length} characters, over ${MAX_ANSWER_CHARS}`);

  const citations = [...answer.matchAll(CITATION)].flatMap((m) => [...m[1]!.matchAll(REVIEW_ID)].map((x) => x[0]));
  const uncited = [...answer.replace(CITATION, " ").matchAll(REVIEW_ID)].map((m) => m[0]);
  for (const id of new Set([...citations, ...uncited])) {
    if (!evidence.reviewIds.has(id)) errors.push(`${id} is cited but no tool returned it`);
  }

  // Review ids and the markers of a numbered list ("1. ", "2) ") are not figures.
  const withoutIds = answer.replace(REVIEW_ID, " ").replace(/^(\s*)\d{1,2}[.)](?=\s)/gm, "$1");
  const figures: number[] = [];
  const unfound = new Set<number>();
  for (const m of withoutIds.matchAll(FIGURE)) {
    const f = toNumber(m[0]);
    figures.push(f);
    const isWeek = Number.isInteger(f) && f >= 1 && f <= weeks && (WEEK_BEFORE.test(withoutIds.slice(0, m.index)) || WEEK_AFTER.test(withoutIds.slice(m.index + m[0].length)));
    if (!isWeek && !evidence.figures.has(f)) unfound.add(f);
  }
  for (const f of unfound) errors.push(`the figure ${f} appears in no tool result: copy figures, do not compute them`);

  const quotes = [...answer.matchAll(QUOTED)].map((m) => norm(m[1]!)).filter((q) => q.split(" ").length >= 3);
  for (const q of quotes) {
    const bare = q.replace(/[.,;:!?…]+$/, "");
    if (!evidence.texts.some((t) => t.includes(bare))) errors.push(`"${q}" is not found word for word in any review a tool returned`);
  }

  const leaked = mask(answer).counts;
  const kinds = Object.entries(leaked).filter(([, n]) => (n ?? 0) > 0).map(([k]) => k);
  if (kinds.length > 0) errors.push(`the answer contains personal data (${kinds.join(", ")})`);

  return { ok: errors.length === 0, errors, citations: [...new Set(citations)], figures, quotes };
}

/**
 * Where the figures of an accepted answer were found: a tool result, the question, or a week number recognised by its
 * wording. Presence only: the check does not prove that a figure supports its sentence.
 */
export function describeFigures(figures: number[], question: string, toolResults: unknown[]): string {
  const n = figures.length;
  if (n === 0) return "No figures";
  const tools = collectEvidence([], toolResults).figures;
  const asked = collectEvidence([question], []).figures;
  const fromTools = figures.filter((f) => tools.has(f)).length;
  if (fromTools === n) return n === 1 ? "1 figure, found in a tool result" : `${n} figures, each found in a tool result`;
  const fromQuestion = figures.filter((f) => !tools.has(f) && asked.has(f)).length;
  const weeks = n - fromTools - fromQuestion;
  const parts = [
    fromTools > 0 ? `${fromTools} found in a tool result` : "",
    fromQuestion > 0 ? `${fromQuestion} in the question` : "",
    weeks > 0 ? `${weeks} ${weeks === 1 ? "week number" : "week numbers"}, recognised by wording` : "",
  ].filter(Boolean);
  return `${n} ${n === 1 ? "figure" : "figures"}: ${parts.join(", ")}`;
}
