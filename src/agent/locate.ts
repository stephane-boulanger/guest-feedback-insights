// Where the evidence check found each figure, quote and review id of an answer, so that the console can show it. For
// display only: the verdict always comes from checkGrounding, and the figures of a tool result are read by
// collectEvidence itself, one value at a time. test/locate.test.ts keeps both in agreement.

import { checkGrounding, collectEvidence, quotedPassages, type Evidence } from "./ground.ts";

export type Path = (string | number)[];

/** One value of one tool result: `step` is its index in the list of results, `path` leads to the value. */
export interface Place {
  step: number;
  path: Path;
}

export interface Mark {
  kind: "figure" | "quote" | "citation";
  /** Position in the answer, the marks of a quote, a minus sign and a percent sign included. */
  start: number;
  end: number;
  /** The figure, the quoted words or the review id. */
  text: string;
  /** For a quote, the review it must come from: the first one cited after it. */
  cited?: string;
  /** tool: found in a tool result. question: only in the question. week: a week number named as such. none: refused. */
  origin: "tool" | "question" | "week" | "none";
  /** Every place that holds it. The check needs one, and does not know which one the sentence means. */
  places: Place[];
}

export interface Leaf extends Place {
  key: string | undefined;
  review: string | undefined;
  value: string | number;
  figures: Set<number>;
}

const REVIEW_ID = /(?<![A-Za-z0-9])(?:std|adv|hld)-\d{2,4}(?![0-9])/gi;
const FIGURE = /(?<![\w.,])\.\d+(?!\w)|(?<![\w.,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\w)|(?<![\w.,])\d+,\d{1,2}(?![\w,])|(?<![\w.])\d+(?:\.\d+)?(?!\w)/g;
const GUEST_TEXT_KEYS = new Set(["quote", "guest_text"]);
const AFTER_QUOTE = /^[\s\S]*?(?=["“„«‘]|\n\s*\n|$)/;

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const blank = (s: string) => " ".repeat(s.length);
const toNumber = (token: string) => Number(/^\d+,\d{1,2}$/.test(token) ? token.replace(",", ".") : token.replace(/,/g, ""));

/** Every text and number of the tool results, with the figures the check reads in it. */
export function readLeaves(results: unknown[]): Leaf[] {
  const leaves: Leaf[] = [];
  const walk = (v: unknown, step: number, path: Path, key?: string, review?: string) => {
    if (typeof v === "number" || typeof v === "string") {
      leaves.push({ step, path, key, review, value: v, figures: collectEvidence([], [{ [key ?? "value"]: v }]).figures });
    } else if (Array.isArray(v)) {
      if (key === "quotes") walk(v.length, step, [...path, "length"], "length", review);
      v.forEach((x, i) => walk(x, step, [...path, i], undefined, review));
    }
    else if (v && typeof v === "object") {
      const own = (v as { review_id?: unknown }).review_id;
      for (const [k, x] of Object.entries(v)) walk(x, step, [...path, k], k, typeof own === "string" ? own : review);
    }
  };
  results.forEach((r, step) => walk(r, step, []));
  return leaves;
}

/** `evidence` and `leaves` are read from the same question and tool results. Marks come in reading order, without overlap. */
export function locateEvidence(answer: string, question: string, leaves: Leaf[], evidence: Evidence, weeks = 12, hotels: readonly string[] = []): Mark[] {
  const errorsOf = (text: string) => checkGrounding(text, evidence, weeks, hotels);
  const grounding = errorsOf(answer);
  const marks: Mark[] = [];
  const placesOf = (test: (l: Leaf) => boolean): Place[] => leaves.filter(test).map(({ step, path }) => ({ step, path }));

  for (const p of quotedPassages(answer)) {
    const bare = norm(p.content).replace(/[.,;:!?…]+$/, "");
    const after = AFTER_QUOTE.exec(answer.slice(p.index + p.length))?.[0] ?? "";
    const cited = [...after.matchAll(/\[([^\]]*)\]/g)].map((b) => b[1]!.match(REVIEW_ID)?.[0].toLowerCase()).find((id) => id !== undefined);
    const places = placesOf((l) => GUEST_TEXT_KEYS.has(l.key ?? "") && (cited === undefined || l.review === cited) && norm(String(l.value)).includes(bare));
    marks.push({ kind: "quote", start: p.index, end: p.index + p.length, text: p.content, ...(cited && { cited }), origin: places.length > 0 ? "tool" : "none", places });
  }
  const free = (index: number) => !marks.some((m) => index >= m.start && index < m.end);
  for (const m of answer.matchAll(REVIEW_ID)) {
    if (!free(m.index)) continue;
    const places = placesOf((l) => l.key === "review_id" && l.value === m[0].toLowerCase());
    marks.push({ kind: "citation", start: m.index, end: m.index + m[0].length, text: m[0], origin: places.length > 0 ? "tool" : "none", places });
  }

  // Review ids and the markers of a numbered list are not figures; blanks of the same length keep every position.
  const text = answer.replace(REVIEW_ID, blank).replace(/^(\s*)(\d{1,2}[.)])(?=\s)/gm, (_, space: string, marker: string) => space + blank(marker));
  const found = [...text.matchAll(FIGURE)];
  // The check lists its figures in reading order. If this reading ever differed, no figure would be marked, not a wrong one.
  if (found.length !== grounding.figures.length || found.some((m, i) => toNumber(m[0]) !== Math.abs(grounding.figures[i]!))) return inOrder(marks);
  const asked = collectEvidence([question], []).figures;
  const refusal = (f: number) => (e: string) => e.startsWith(`the figure ${f} appears`);
  found.forEach((m, i) => {
    if (!free(m.index)) return;
    const f = grounding.figures[i]!;
    const places = placesOf((l) => l.figures.has(f));
    let refused = grounding.errors.some(refusal(f));
    if (refused && grounding.figures.filter((x) => x === f).length > 1) {
      // The same number as a week and as a count: the check is asked again with only this one left.
      let other = text;
      for (let j = found.length - 1; j >= 0; j--) {
        const o = found[j]!;
        if (j !== i && grounding.figures[j] === f) other = other.slice(0, o.index) + (f === 1 ? "2" : "1") + other.slice(o.index + o[0].length);
      }
      refused = errorsOf(other).errors.some(refusal(f));
    }
    // The check reads "-75" as another figure than 75: the sign is part of the piece.
    const start = f < 0 ? m.index - 1 : m.index;
    const end = m.index + m[0].length;
    const unit = /^\s?%/.exec(answer.slice(end))?.[0].length ?? 0;
    marks.push({ kind: "figure", start, end: end + unit, text: answer.slice(start, end), origin: places.length > 0 ? "tool" : asked.has(f) ? "question" : refused ? "none" : "week", places });
  });
  return inOrder(marks);
}

const inOrder = (marks: Mark[]) => marks.sort((a, b) => a.start - b.start);

/** The object of the tool result that holds a place, and the name of the value in it. */
export function recordAt(result: unknown, path: Path): { record: Record<string, unknown>; field: string } {
  let record = result as Record<string, unknown>;
  let value: unknown = result;
  for (const k of path) {
    if (value && typeof value === "object" && !Array.isArray(value)) record = value as Record<string, unknown>;
    value = (value as Record<string | number, unknown>)[k];
    if (k === "length") record = { ...record, length: value };
  }
  return { record, field: String(path.findLast((k) => typeof k === "string") ?? "") };
}
