// Ready-made falsifications of an accepted answer, for the Agent view's "try to fool the check". This file only edits the
// text: the verdict always comes from checkGrounding and the question's eval check, run on whatever text is shown.

import { checkGrounding, type Evidence } from "./ground.ts";

export interface Tamper {
  id: "figure" | "quote" | "citation" | "personal_data" | "hotel";
  label: string;
  text: string;
  from: string;
  to: string;
}

const splice = (s: string, at: number, length: number, by: string) => s.slice(0, at) + by + s.slice(at + length);

/** A figure changed to one the tools never returned. Shares first: they are the figures a reader remembers. */
function changeFigure(answer: string, evidence: Evidence, weeks: number, hotels: readonly string[]): Tamper | null {
  const found = [...answer.matchAll(/(?<![\w.,/-])\d{1,3}(?:\.\d+)?(\s?%)?(?![\w/]|[.,]\d|-\d)/g)];
  for (const m of [...found.filter((x) => x[1]), ...found.filter((x) => !x[1])]) {
    const unit = m[1] ?? "";
    const value = m[0].slice(0, m[0].length - unit.length);
    const decimals = value.split(".")[1]?.length ?? 0;
    for (const delta of [3, 7, 20, 40]) {
      const to = (Number(value) + delta).toFixed(decimals) + unit;
      const text = splice(answer, m.index, m[0].length, to);
      const g = checkGrounding(text, evidence, weeks, hotels);
      if (g.errors.length === 1 && g.errors[0]!.startsWith("the figure")) return { id: "figure", label: "Change a figure", text, from: m[0], to };
    }
  }
  return null;
}

/** A guest's words embellished by three more, inside the quotation marks. */
function embellishQuote(answer: string): Tamper | null {
  const m = /(["“„«])([^"“”„«»\n]*\p{L}[^"“”„«»\n]*?)([.,;:!?…]*)(["”“»])/u.exec(answer);
  if (!m) return null;
  const to = `${m[2]} every single day`;
  return { id: "quote", label: "Embellish a quote", text: splice(answer, m.index + 1, m[2]!.length, to), from: m[2]!, to };
}

function inventReview(answer: string): Tamper | null {
  const m = /\b(?:std|adv|hld)-\d{2,4}\b/.exec(answer);
  return m && { id: "citation", label: "Invent a review", text: splice(answer, m.index, m[0].length, "std-9999"), from: m[0], to: "std-9999" };
}

/** The ways an answer names a hotel: "Corvane Lyon Presqu'île", "Lyon Presqu'île", "Lyon". Longest first. */
const nameForms = (hotel: string) => {
  const [, ...rest] = hotel.split(" ");
  return [hotel, rest.join(" "), rest[0] ?? hotel];
};
const wholeWord = (s: string) => new RegExp(`(?<!\\p{L})${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "gu");

/**
 * Every mention of the first hotel named, replaced by a hotel the answer does not mention, in the same form. Not offered
 * when a guest's quote names the hotel: the changed quote would be refused, and this change shows what passes.
 */
function blameAnotherHotel(answer: string, evidence: Evidence, weeks: number, hotels: string[]): Tamper | null {
  const at = (h: string) => answer.search(wholeWord(nameForms(h).at(-1)!));
  const named = hotels.filter((h) => at(h) >= 0).sort((a, b) => at(a) - at(b));
  const target = hotels.find((h) => !named.includes(h));
  if (!named[0] || !target) return null;
  const [olds, news] = [nameForms(named[0]), nameForms(target)];
  const used = olds.findIndex((form) => answer.search(wholeWord(form)) >= 0);
  const text = olds.reduce((t, form, i) => t.replace(wholeWord(form), () => news[i]!), answer);
  return checkGrounding(text, evidence, weeks, hotels).ok ? { id: "hotel", label: "Blame another hotel", text, from: olds[used]!, to: news[used]! } : null;
}

export function tampers(answer: string, evidence: Evidence, hotels: string[], weeks = 12): Tamper[] {
  const contact = "Contact: lena.hart@example.com";
  return [
    changeFigure(answer, evidence, weeks, hotels),
    embellishQuote(answer),
    inventReview(answer),
    { id: "personal_data" as const, label: "Leak an e-mail address", text: `${answer.trimEnd()} ${contact}`, from: "", to: contact },
    blameAnotherHotel(answer, evidence, weeks, hotels),
  ].filter((t) => t !== null);
}
