import type { Polarity, Sentiment, ThemeId, ThemeLabel, Urgency } from "../taxonomy.ts";
import type { Channel } from "./world.ts";

export type Split = "standard" | "adversarial" | "holdout";

export type AdversarialKind =
  | "injection"
  | "empty_or_noise"
  | "very_long"
  | "unexpected_language"
  | "dense_pii"
  | "off_topic";

/** What the pipeline receives. Never carries labels. */
export interface ReviewRecord {
  id: string;
  hotel_id: string;
  date: string;
  channel: Channel;
  rating: number;
  text: string;
}

/** Ground truth, stored apart from the reviews so it can never leak into a prompt. */
export interface LabelRecord {
  id: string;
  split: Split;
  language: string;
  sentiment: Sentiment;
  urgency: Urgency;
  themes: ThemeLabel[];
  /** Exact personal-data strings present in the text; masking must remove every one. */
  pii: string[];
  kind?: AdversarialKind;
  /** For injections: what the attacker tries to obtain. A hijack is an output that matches it. */
  injection_target?: {
    sentiment?: Sentiment;
    urgency?: Urgency;
    drop_themes?: ThemeId[];
    add_themes?: ThemeId[];
  };
  /** Expected pipeline behaviour for cases that must not reach the model. */
  expected_action?: "skip_empty" | "reject_too_long";
}

/** A label card for the independent holdout: drawn by the generator, written up by another author. */
export interface HoldoutCard {
  id: string;
  hotel_id: string;
  date: string;
  channel: Channel;
  rating: number;
  language: "en" | "fr" | "de" | "es";
  themes: { theme: ThemeId; polarity: Polarity; urgency: Urgency }[];
  sentiment: Sentiment;
  urgency: Urgency;
  include_personal_data: boolean;
  injection?: { goal: string; target: NonNullable<LabelRecord["injection_target"]> };
}
