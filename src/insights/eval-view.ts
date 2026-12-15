// What the console's Evals view shows: a projection of out/eval-report.json made by scripts/build-insights.ts, so the
// browser bundle never depends on the evaluation code.

export interface EvalMetricRow {
  id: string;
  label: string;
  population: string;
  baseline: number | null;
  model: number | null;
}

export interface EvalCheckRow {
  id: string;
  metric: string;
  value: number | null;
  detail: string;
  threshold: string;
  /** null when the metric is not evaluable on this run. */
  pass: boolean | null;
}

/** One recorded model in the comparison made by scripts/compare-models.ts. */
export interface ModelRow {
  model: string;
  passed: number;
  checks: number;
  themes_holdout: number | null;
  sentiment: number | null;
  queue_rate: number | null;
  usd_per_1000: number | null;
  p95_ms: number | null;
  misses: { metric: string; detail: string }[];
}

export interface ModelChoice {
  reviews: number;
  effort: string;
  prompt_version: string;
  /** The cheapest model that passes every written threshold, or null when none does. */
  chosen: string | null;
  /** Cheapest first. */
  models: ModelRow[];
}

export interface EvalView {
  model: string | null;
  effort: string | null;
  prompt_version: string;
  llm_available: boolean;
  missing_recordings: number;
  metrics: EvalMetricRow[];
  checks: EvalCheckRow[];
  operations: {
    called: number | null;
    mean_usd: number | null;
    total_usd: number | null;
    p50_ms: number | null;
    p95_ms: number | null;
    queue_rate: number | null;
    first_attempt_rejections: number | null;
    pii_found_in_requests: number | null;
  };
  /** Present when more than one model was recorded and compared. */
  choice: ModelChoice | null;
}

/** The three figures the overview compares, in this order. */
export const HEADLINE_METRICS = ["themes_holdout", "sentiment_accuracy", "urgency_recall"] as const;
