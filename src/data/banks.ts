import { readFileSync } from "node:fs";
import { THEME_IDS, type Polarity, type ThemeId, type Urgency } from "../taxonomy.ts";

export const BANK_LANGUAGES = ["en", "fr", "de", "es"] as const;
export type BankLanguage = (typeof BANK_LANGUAGES)[number];

export interface ThemeBank {
  positive: string[];
  negative?: string[];
  negative_medium?: string[];
  negative_high?: string[];
  neutral?: string[];
}

export interface PhraseBank {
  language: BankLanguage;
  openers: string[];
  closers: { positive: string[]; negative: string[]; mixed: string[]; neutral: string[] };
  pros_label: string;
  cons_label: string;
  pii: { self_intro: string[]; signoff: string[]; contact: string[]; booking: string[] };
  themes: Record<ThemeId, ThemeBank>;
}

/** List key of a theme bank for a polarity and urgency tier. */
export function bankKey(polarity: Polarity, urgency: Urgency): keyof ThemeBank {
  if (polarity === "positive") return "positive";
  if (polarity === "neutral") return "neutral";
  if (urgency === "high") return "negative_high";
  if (urgency === "medium") return "negative_medium";
  return "negative";
}

export function loadBank(language: BankLanguage): PhraseBank {
  const url = new URL(`./banks/${language}.json`, import.meta.url);
  const bank = JSON.parse(readFileSync(url, "utf8")) as PhraseBank;
  const missing = THEME_IDS.filter((id) => !bank.themes[id]);
  if (bank.language !== language || missing.length > 0) {
    throw new Error(`Bank ${language} is malformed (missing: ${missing.join(", ") || "none"})`);
  }
  return bank;
}

export function loadBanks(): Record<BankLanguage, PhraseBank> {
  return Object.fromEntries(BANK_LANGUAGES.map((l) => [l, loadBank(l)])) as Record<BankLanguage, PhraseBank>;
}
