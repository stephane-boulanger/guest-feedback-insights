// The model's output contract, shared by the pipeline, the evals and the console.
//
// The API enforces the JSON shape and the enums. Constraints the API does not support (lengths, counts, quotes
// that must be copied from the review) are checked in validate.ts.

import { z } from "zod";
import { POLARITIES, SENTIMENTS, THEME_IDS, URGENCIES } from "../taxonomy.ts";

export const FLAGS = ["possible_injection", "off_topic", "unsupported_language", "empty_or_noise"] as const;
export type Flag = (typeof FLAGS)[number];

export const ThemeMentionSchema = z.object({
  theme: z.enum(THEME_IDS),
  polarity: z.enum(POLARITIES),
  quote: z.string().describe("Exact excerpt of the review that supports this theme, copied verbatim, at most 160 characters."),
});

export const ClassificationSchema = z.object({
  language: z.string().describe("ISO 639-1 code of the review's language."),
  sentiment: z.enum(SENTIMENTS),
  urgency: z.enum(URGENCIES),
  themes: z.array(ThemeMentionSchema).describe("0 to 4 distinct themes."),
  summary_en: z.string().describe("One English sentence, at most 200 characters, without personal data."),
  confidence: z.enum(["high", "low"]),
  flags: z.array(z.enum(FLAGS)),
});

export type ThemeMention = z.infer<typeof ThemeMentionSchema>;
export type Classification = z.infer<typeof ClassificationSchema>;
