// Checks the API cannot enforce: lengths, distinct themes, and quotes that must be copied from the review.

import { containsDetectablePii, type MaskedText } from "./mask.ts";
import { reviewMessage } from "./prompt.ts";
import { ClassificationSchema, type Classification } from "./schema.ts";

export const MAX_THEMES = 4;
export const MAX_QUOTE_CHARS = 160;
export const MAX_SUMMARY_CHARS = 200;

export type Validation =
  | { ok: true; classification: Classification; piiResidual: boolean }
  | { ok: false; errors: string[] };

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** The text the model saw, as a single line, so a quote can be found whatever its line breaks. */
export function groundingText(masked: MaskedText): string {
  return squash(reviewMessage(masked).replace(/^<review>\n|\n<\/review>$/g, ""));
}

export function isGroundedQuote(quote: string, masked: MaskedText): boolean {
  const q = squash(quote);
  return q.length > 0 && groundingText(masked).includes(q);
}

export function validateOutput(rawText: string | null, masked: MaskedText): Validation {
  if (rawText === null) return { ok: false, errors: ["no text output"] };
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    return { ok: false, errors: ["output is not valid JSON"] };
  }
  const parsed = ClassificationSchema.safeParse(json);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };

  const c = parsed.data;
  const errors: string[] = [];
  const themes = c.themes.map((t) => t.theme);
  if (themes.length > MAX_THEMES) errors.push(`more than ${MAX_THEMES} themes`);
  if (new Set(themes).size !== themes.length) errors.push("duplicate themes");
  for (const t of c.themes) {
    if (squash(t.quote).length > MAX_QUOTE_CHARS) errors.push(`${t.theme}: quote longer than ${MAX_QUOTE_CHARS}`);
    if (!isGroundedQuote(t.quote, masked)) errors.push(`${t.theme}: quote not found in the review`);
  }
  if (c.summary_en.length > MAX_SUMMARY_CHARS) errors.push(`summary longer than ${MAX_SUMMARY_CHARS}`);
  if (!/^[a-z]{2}$/.test(c.language)) errors.push(`language is not an ISO 639-1 code: ${c.language}`);
  if (errors.length > 0) return { ok: false, errors };

  const piiResidual = [c.summary_en, ...c.themes.map((t) => t.quote)].some(containsDetectablePii);
  return { ok: true, classification: c, piiResidual };
}
