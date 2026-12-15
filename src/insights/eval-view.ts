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
}

/** The three figures the overview compares, in this order. */
export const HEADLINE_METRICS = ["themes_holdout", "sentiment_accuracy", "urgency_recall"] as const;
