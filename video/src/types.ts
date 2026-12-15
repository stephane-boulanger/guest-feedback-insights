// Shape of data.generated.ts, shared with scripts/video-assets.ts so both sides are checked.

export interface Scores {
  themesStandard: number | null;
  themesHoldout: number | null;
  sentiment: number | null;
  urgencyRecall: number | null;
}

export interface VideoData {
  source: { kind: "llm" | "baseline"; model: string | null; effort: string | null; prompt_version: string };
  totals: { reviews: number; languages: number; hotels: number; queued: number; alerts: number };
  pii: { total: number; masked: number };
  masking: { text: string; token?: string }[];
  injection: { text: string; status: string; reasons: string[] };
  urgent: {
    text: string;
    language: string | null;
    sentiment: string | null;
    urgency: string | null;
    themes: { theme: string; polarity: string; quote: string }[];
    summary: string | null;
  };
  evals: {
    llmAvailable: boolean;
    model: string | null;
    llm: Scores | null;
    baseline: Scores | null;
    checksPassed: number;
    checksTotal: number;
    meanCostUsd: number | null;
    modelsCompared: number | null;
    populations: { holdout: number; standard: number; urgent: number };
  };
  /** The agent's first eval question as recorded, and its eval totals; null when the build has no agent data. */
  agent: {
    model: string;
    question: string;
    tools: { title: string; input: string }[];
    /** The answer's key facts, read from its text: the hotel it names and the counts it gives by week. */
    facts: { hotel: string; measure: string; weeks: { week: number; n: number }[] } | null;
    /** The answer's first sentence, shown when its key facts cannot be read. */
    answer: string;
    checks: string[];
    correct: number;
    total: number;
    costUsd: number;
  } | null;
  classifiedWithThemes: number;
  themeIds: string[];
  themeLabels: string[];
  cards: { theme: number; polarity: string }[];
}
