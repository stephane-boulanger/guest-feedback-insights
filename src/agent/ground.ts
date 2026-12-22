// The evidence check on the agent's final answer, run by code before the answer is accepted. Every cited review was
// returned by a tool; every figure appears in the question or a tool result, or is a week number named as such or the
// length of the period; every
// quoted passage is found word for word in a guest text a tool returned, and in the first review cited after it, before
// the next quote or blank line, when there is one; no personal data the masking rules detect is written out; the answer
// does not say what guests "mostly" report, which no tool counts.
// Deterministic evidence checks, not claim verification.

import { mask } from "../pipeline/mask.ts";
import { wordingErrors } from "./wording.ts";

export const MAX_ANSWER_CHARS = 1200;

/** Review ids, in any case and inside emphasis marks: std-0042, adv-07, hld-12, _STD-0042_. */
const REVIEW_ID = /(?<![A-Za-z0-9])(?:std|adv|hld)-\d{2,4}(?![0-9])/gi;
/** A bracketed citation, one or more ids: [std-0042] or [std-0042, std-0107]. */
const CITATION = /\[([^\]]*)\]/g;
/**
 * A figure: 12, 3.5, .5, 1,025, 40 %, and a decimal comma as German, French or Spanish write it (41,7). Digits inside a
 * review id or a masked token are not figures.
 */
const FIGURE = /(?<![\w.,])\.\d+(?!\w)|(?<![\w.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\w)|(?<![\w.,])\d+,\d{1,2}(?![\w,])|(?<![\w.])\d+(?:\.\d+)?(?!\w)/g;
/**
 * Words that make a number a week of the period: "week 9", "Woche 9", "weeks 9 and 10", "semaines 3 à 5", or its whole
 * length: "12 weeks". Another length ("3 weeks") is a figure like any other.
 * A singular word names the number right after it; only a plural one carries a list. After a number, the word closes a
 * length and names nothing: "over 12 weeks 11 urgent reviews".
 */
const WEEK_SINGULAR = /(?<!(?<!\d)1\s+)\b(?:week|woche|semaine|semana|kw)\s*$/i;
const WEEK_LIST = /(?<!\d\s+)\b(?:weeks|wochen|semaines|semanas)\s+(?:\d{1,2}\s*(?:,|&|and|to|und|bis|et|à|au|y|a|hasta|-|–|—)\s*)*$/i;
const WEEK_AFTER = /^\s*(?:weeks?|wochen?|semaines?|semanas?)\b/i;
/** ISO dates in tool results: their day, month and year may be written out ("23 November 2026"). */
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const OPENING = /["“„«]/g;
const ANY_DOUBLE = /["“”„«»]/g;
/** A pair the guest wrote inside the passage: „so“ or «so». */
const NESTED = /„[^"“”„«»]*[“”]|«[^"“”„«»]*»/y;
const LETTER = /\p{L}/u;
const LETTER_NEXT = /^\p{L}/u;
const BLANK_LINE = /\n\s*\n/;
/** A straight mark right after a digit, with no word glued to it, is an inch mark (a 42" TV), not an opening quote. */
const INCH = /^\d"(?![\p{L}\p{N}])/u;

interface Passage {
  index: number;
  length: number;
  content: string;
}

/**
 * The quoted passages of a text: in double quotes (" ", “ ”, „ “, « ») or curly single quotes (‘ ’, an apostrophe inside
 * a word does not close them), with at least one letter; one may run over a line break, not a blank line. Straight
 * single quotes are not read: they are apostrophes too often. Each opening mark is followed to the next mark, past the
 * pairs written inside the passage, so the time grows with the length of the text: a single pattern for all this took
 * seconds on an unclosed quote.
 */
export function quotedPassages(text: string): Passage[] {
  return readQuotes(text).passages;
}

/** The passages, and how many double quotation marks have no partner: a passage could hide behind one of them. */
function readQuotes(text: string): { passages: Passage[]; stray: number } {
  const found: Passage[] = [];
  let matched = 0;
  // A pair around a number ("9") is read and passed over: its closing mark must not open the next passage. Two marks
  // with nothing between them (""doubled"") are not a pair.
  const pair = (open: number, close: number) => {
    const inside = text.slice(open + 1, close);
    if (BLANK_LINE.test(inside) || !/[\p{L}\p{N}]/u.test(inside)) return false;
    const content = inside.trim();
    if (LETTER.test(content)) found.push({ index: open, length: close - open + 1, content });
    return true;
  };
  const nextMatch = (pattern: RegExp, from: number) => {
    pattern.lastIndex = from;
    return pattern.exec(text)?.index ?? -1;
  };
  for (let open = nextMatch(OPENING, 0); open >= 0; ) {
    if (INCH.test(text.slice(Math.max(0, open - 1), open + 2))) {
      matched++;
      open = nextMatch(OPENING, open + 1);
      continue;
    }
    let close = nextMatch(ANY_DOUBLE, open + 1);
    if (close < 0) break;
    // Marks the guest wrote inside the passage belong to it: read past them, to the mark that closes it.
    for (NESTED.lastIndex = close; close >= 0 && NESTED.test(text); NESTED.lastIndex = close) close = nextMatch(ANY_DOUBLE, NESTED.lastIndex);
    // A mark that only opens („ or «) does not close; the search then resumes from the next opening mark.
    const read = close >= 0 && !"„«".includes(text[close]!) && pair(open, close);
    if (read) matched += text.slice(open, close + 1).match(ANY_DOUBLE)!.length;
    open = nextMatch(OPENING, read ? close + 1 : open + 1);
  }
  for (let open = text.indexOf("‘"); open >= 0; ) {
    let close = open + 1;
    while (close < text.length && text[close] !== "‘" && !(text[close] === "’" && !LETTER_NEXT.test(text.slice(close + 1, close + 3)))) close++;
    const read = text[close] === "’" && pair(open, close);
    open = text.indexOf("‘", read ? close + 1 : open + 1);
  }
  return { passages: found.sort((x, y) => x.index - y.index), stray: (text.match(ANY_DOUBLE) ?? []).length - matched };
}

/** What follows a quoted passage up to the next quote or blank line: where its citation sits. */
const AFTER_QUOTE = /^[\s\S]*?(?=["“„«‘]|\n\s*\n|$)/;
/** What follows a count of urgent reviews: "11 urgent reviews", "11 high-urgency reviews", "11 avis urgents",
 * "11 dringende Bewertungen", "11 reseñas urgentes". Nothing else but emphasis marks stands between the number and the word. */
const COUNTS_URGENT = /^[\s*_]+(?:urgent|high[- ]urgency|dringende|(?:avis|commentaires?|reseñas?|opiniones|comentarios?)\s+urgent)/iu;
/** Tool-result fields that hold a guest's own words. */
const GUEST_TEXT_KEYS = new Set(["quote", "guest_text"]);

export interface Evidence {
  /** Ids of the reviews the tools returned in this run. */
  reviewIds: Set<string>;
  /** Every number in the instructions, the question and the tool results. */
  figures: Set<number>;
  /** Every guest text a tool returned (quotes and full reviews), whitespace normalised. */
  texts: string[];
  /** The same guest texts by the review they belong to. */
  textsByReview: Map<string, string[]>;
  /** The ids of each list of urgent reviews a tool returned in full: beyond 12, a tool does not list them all. */
  urgent: string[][];
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const toNumber = (token: string) => Number(/^\d+,\d{1,2}$/.test(token) ? token.replace(",", ".") : token.replace(/,/g, ""));

/**
 * The figures of a text, each with its sign: a minus right before the number, not inside a range ("9-10") or a date,
 * makes it negative. The answer, the question and the tool results are read the same way, so "-2" is not 2.
 */
function signedFigures(text: string): { value: number; index: number; length: number }[] {
  return [...text.matchAll(FIGURE)].map((m) => {
    const signed = /(?:^|[^\w.])[-−]$/.test(text.slice(Math.max(0, m.index - 2), m.index));
    return { value: signed ? -toNumber(m[0]) : toNumber(m[0]), index: m.index, length: m[0].length };
  });
}

function figuresIn(text: string, into: Set<number>) {
  for (const f of signedFigures(text.replace(REVIEW_ID, " "))) into.add(f.value);
  for (const m of text.matchAll(ISO_DATE)) for (const part of m.slice(1)) into.add(Number(part));
}

/**
 * Collects what the answer may rely on: the question and every tool result. The instructions are not evidence: their
 * week numbers would let any small count through; weeks are checked by their wording instead.
 */
export function collectEvidence(given: string[], toolResults: unknown[]): Evidence {
  const evidence: Evidence = { reviewIds: new Set(), figures: new Set(), texts: [], textsByReview: new Map(), urgent: [] };
  for (const g of given) figuresIn(g, evidence.figures);
  const walk = (v: unknown, key?: string, review?: string) => {
    if (typeof v === "number") evidence.figures.add(v);
    else if (typeof v === "string") {
      if (key === "review_id") evidence.reviewIds.add(v);
      figuresIn(v, evidence.figures);
      if (key && GUEST_TEXT_KEYS.has(key)) {
        evidence.texts.push(norm(v));
        if (review) evidence.textsByReview.set(review, [...(evidence.textsByReview.get(review) ?? []), norm(v)]);
      }
    } else if (Array.isArray(v)) {
      // The finding sent with the result says how many quotes it holds.
      if (key === "quotes") evidence.figures.add(v.length);
      v.forEach((x) => walk(x, undefined, review));
    }
    else if (v && typeof v === "object") {
      const own = (v as { review_id?: unknown }).review_id;
      const id = typeof own === "string" ? own : review;
      const { total, alerts, high_urgency, items } = v as Record<string, unknown>;
      const listed = Array.isArray(alerts) ? alerts : Array.isArray(items) ? items.filter((x: { urgency?: unknown }) => x.urgency === "high") : [];
      if (listed.length > 0 && listed.length === (Array.isArray(alerts) ? total : high_urgency)) evidence.urgent.push(listed.map((x: { review_id: string }) => x.review_id));
      for (const [k, x] of Object.entries(v)) walk(x, k, id);
    }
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

/**
 * `hotels` are the group's hotel names, so that one closing the answer is not taken for a guest's signature. `answered`:
 * the answer claims to answer the question, and not that the reviews cannot; it then has to hold some evidence.
 */
export function checkGrounding(answer: string, evidence: Evidence, weeks = 12, hotels: readonly string[] = [], answered = false): Grounding {
  const errors: string[] = [];
  if (answer.trim() === "") errors.push("the answer is empty");
  if (answer.length > MAX_ANSWER_CHARS) errors.push(`the answer has ${answer.length} characters, over ${MAX_ANSWER_CHARS}`);

  const idsIn = (text: string) => [...text.matchAll(REVIEW_ID)].map((x) => x[0].toLowerCase());
  const citations = [...answer.matchAll(CITATION)].flatMap((m) => idsIn(m[1]!));
  const uncited = idsIn(answer.replace(CITATION, " "));
  for (const id of new Set([...citations, ...uncited])) {
    if (!evidence.reviewIds.has(id)) errors.push(`${id} is cited but no tool returned it`);
  }

  // Review ids and the markers of a numbered list ("1. ", "2) ") are not figures.
  const withoutIds = answer.replace(REVIEW_ID, " ").replace(/^(\s*)\d{1,2}[.)](?=\s)/gm, "$1");
  const figures: number[] = [];
  /** The figures written as a count of urgent reviews. */
  const urgentCounts = new Set<number>();
  const unfound = new Set<number>();
  for (const { value: f, index, length } of signedFigures(withoutIds)) {
    figures.push(f);
    const before = withoutIds.slice(0, index);
    const named = WEEK_SINGULAR.test(before) || WEEK_LIST.test(before) || (f === weeks && WEEK_AFTER.test(withoutIds.slice(index + length)));
    const isWeek = Number.isInteger(f) && f >= 1 && f <= weeks && named;
    if (!isWeek && !evidence.figures.has(f)) unfound.add(f);
    if (!isWeek && COUNTS_URGENT.test(withoutIds.slice(index + length))) urgentCounts.add(f);
  }
  for (const f of unfound) errors.push(`the figure ${f} appears in no tool result: copy figures, do not compute them`);

  // A quoted passage must be a guest's words, found word for word; when a review is cited after it before the next
  // quote or blank line, whatever stands between them (a dash, a comment, "[sic]", a line break), in the first one cited.
  const quotes: string[] = [];
  const { passages, stray } = readQuotes(answer);
  if (stray > 0) errors.push("a quotation mark has no partner: write each quote between two marks, in one paragraph");
  for (const m of passages) {
    const q = norm(m.content);
    quotes.push(q);
    const bare = q.replace(/[.,;:!?…]+$/, "");
    const after = AFTER_QUOTE.exec(answer.slice(m.index + m.length))?.[0] ?? "";
    // The first review id cited after the passage, even in a group such as [std-0406, std-0198]: the passage must be
    // in that review. Every id in the group is still checked for provenance above.
    const first = [...after.matchAll(CITATION)].map((b) => idsIn(b[1]!)[0]).find((id) => id !== undefined);
    const pool = first === undefined ? evidence.texts : (evidence.textsByReview.get(first) ?? []);
    if (!pool.some((t) => t.includes(bare))) {
      errors.push(first === undefined ? `"${q}" is not found word for word in any guest text a tool returned` : `"${q}" is not found word for word in ${first}`);
    }
  }

  let own = answer;
  for (const m of passages) own = own.slice(0, m.index) + " ".repeat(m.length) + own.slice(m.index + m.length);
  errors.push(...wordingErrors(own));

  // Urgent reviews are cases to deal with one by one: an answer that gives their number and names some names them all.
  const ids = new Set([...citations, ...uncited]);
  for (const listed of evidence.urgent) {
    const others = listed.filter((id) => !ids.has(id));
    if (!urgentCounts.has(listed.length) || others.length === 0 || others.length === listed.length) continue;
    errors.push(`the answer gives ${listed.length} urgent reviews and names ${listed.length - others.length} of them: cite the others too (${others.join(", ")})`);
    break;
  }

  if (answered && answer.trim() !== "" && figures.length + quotes.length + citations.length === 0) {
    errors.push("the answer holds no figure, quote or cited review: take one from a tool result, or use the status cannot_answer");
  }

  const leaked = mask(answer, { hotels, reviewIds: evidence.reviewIds }).counts;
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
