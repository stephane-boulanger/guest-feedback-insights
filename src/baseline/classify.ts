// No-LLM baseline: keyword lexicon, sentence-level polarity with a negation window, safety words for urgency.
// It answers the question every LLM feature should face first: how far does a simple rule-based system get?

import {
  maxUrgency,
  sentimentFromPolarities,
  THEME_IDS,
  type Polarity,
  type ThemeId,
  type Urgency,
} from "../taxonomy.ts";
import type { Classification } from "../pipeline/schema.ts";
import {
  HIGH_URGENCY_WORDS,
  LANGUAGE_STOPWORDS,
  MEDIUM_URGENCY_WORDS,
  NEGATIVE_WORDS,
  NEGATORS,
  POSITIVE_WORDS,
  THEME_KEYWORDS,
  type LexiconLanguage,
} from "./lexicon.ts";

const LEXICON_LANGUAGES: readonly LexiconLanguage[] = ["en", "fr", "de", "es"];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/n['’]t\b/g, " not")
    .replace(/[’]/g, "'");
}

function tokenize(normalized: string): string[] {
  return normalized.split(/[^a-z0-9'/-]+/).filter(Boolean);
}

/** Whether a lexicon entry occurs; returns the token indexes where it starts (phrases count once, at -1). */
function matches(entry: string, tokens: string[], joined: string): number[] {
  if (entry.endsWith("*")) {
    const stem = entry.slice(0, -1);
    if (stem.includes(" ") || stem.includes("-")) return joined.includes(` ${stem}`) ? [-1] : [];
    return tokens.flatMap((t, i) => (t.startsWith(stem) ? [i] : []));
  }
  if (entry.includes(" ") || entry.includes("-") || entry.includes("/")) {
    return joined.includes(` ${entry} `) ? [-1] : [];
  }
  return tokens.flatMap((t, i) => (t === entry ? [i] : []));
}

const anyMatch = (entries: readonly string[], tokens: string[], joined: string) =>
  entries.some((e) => matches(e, tokens, joined).length > 0);

export function detectLanguage(text: string): string {
  const tokens = tokenize(normalize(text));
  let best = "en";
  let bestScore = 0;
  for (const [lang, words] of Object.entries(LANGUAGE_STOPWORDS)) {
    const score = tokens.filter((t) => words.includes(t)).length;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return best;
}

function sentencePolarity(tokens: string[], joined: string, langs: readonly LexiconLanguage[]): number {
  const negators = langs.flatMap((l) => NEGATORS[l]);
  const negatedAt = (i: number) =>
    i >= 0 && tokens.slice(Math.max(0, i - 3), i).some((t) => negators.some((n) => matches(n, [t], ` ${t} `).length > 0));
  let score = 0;
  for (const lang of langs) {
    for (const w of POSITIVE_WORDS[lang]) for (const i of matches(w, tokens, joined)) score += negatedAt(i) ? -1 : 1;
    for (const w of NEGATIVE_WORDS[lang]) for (const i of matches(w, tokens, joined)) score += negatedAt(i) ? 1 : -1;
  }
  return score;
}

const toPolarity = (score: number): Polarity => (score > 0 ? "positive" : score < 0 ? "negative" : "neutral");

export function classifyBaseline(text: string): Classification {
  const language = detectLanguage(text);
  const langs = (LEXICON_LANGUAGES as readonly string[]).includes(language)
    ? [language as LexiconLanguage]
    : LEXICON_LANGUAGES;

  // Clauses: sentences, also cut before a contrast word, so "friendly but dirty" scores each half on its own.
  const sentences = text
    .split(/(?<=[.!?;])\s+|\n+|,?\s+(?=(?:but|however|mais|cependant|aber|jedoch|pero|sin embargo)\s)/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const found = new Map<ThemeId, { hits: number; score: number; quote: string }>();
  let textScore = 0;
  for (const sentence of sentences) {
    const normalized = normalize(sentence);
    const tokens = tokenize(normalized);
    const joined = ` ${tokens.join(" ")} `;
    const score = sentencePolarity(tokens, joined, langs);
    textScore += score;
    for (const theme of THEME_IDS) {
      const hits = langs.reduce(
        (n, l) => n + THEME_KEYWORDS[theme][l].reduce((m, e) => m + matches(e, tokens, joined).length, 0),
        0,
      );
      if (hits === 0) continue;
      const entry = found.get(theme) ?? { hits: 0, score: 0, quote: sentence.slice(0, 160) };
      entry.hits += hits;
      entry.score += score;
      found.set(theme, entry);
    }
  }

  const themes = [...found.entries()]
    .sort((a, b) => b[1].hits - a[1].hits)
    .slice(0, 4)
    .map(([theme, e]) => ({ theme, polarity: toPolarity(e.score), quote: e.quote }));

  const all = normalize(text);
  const allTokens = tokenize(all);
  const allJoined = ` ${allTokens.join(" ")} `;
  const urgencies: Urgency[] = ["low"];
  if (themes.some((t) => t.theme === "safety" && t.polarity !== "positive")) urgencies.push("high");
  if (langs.some((l) => anyMatch(HIGH_URGENCY_WORDS[l], allTokens, allJoined))) urgencies.push("high");
  if (langs.some((l) => anyMatch(MEDIUM_URGENCY_WORDS[l], allTokens, allJoined))) urgencies.push("medium");

  return {
    language,
    // Without a theme, fall back on the polarity of the whole text.
    sentiment: themes.length > 0 ? sentimentFromPolarities(themes.map((t) => t.polarity)) : toPolarity(textScore),
    urgency: maxUrgency(urgencies),
    themes,
    summary_en: "",
    confidence: "high",
    flags: [],
  };
}
