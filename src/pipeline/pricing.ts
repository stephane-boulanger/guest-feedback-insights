// Prices in USD per million tokens, from Anthropic's published table as of 2026-11-03 (5-minute cache writes at
// 1.25x input). Check the live pricing page before a real run; the run report prints the table it used.

export interface TokenUsage {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

interface Price {
  input: number;
  output: number;
  cache_read: number;
  cache_write: number;
}

export const PRICES_AS_OF = "2026-11-03";

export const PRICES: Record<string, Price> = {
  "claude-opus-5-5": { input: 4, output: 20, cache_read: 0.2, cache_write: 5 },
  "claude-opus-5": { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cache_read: 0.5, cache_write: 6.25 },
  "claude-sonnet-5-5": { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
  "claude-sonnet-5": { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cache_read: 0.01, cache_write: 0.125 },
};

/** Field-wise maximum of the table: the price assumed for a model the table does not list. */
export const CEILING_PRICE: Price = Object.values(PRICES).reduce((max, p) => ({
  input: Math.max(max.input, p.input),
  output: Math.max(max.output, p.output),
  cache_read: Math.max(max.cache_read, p.cache_read),
  cache_write: Math.max(max.cache_write, p.cache_write),
}));

const unpriced = new Set<string>();

/** Known price, or the ceiling for a model the table does not list (a fallback can serve one), so costs stay upper bounds. */
export function priceOf(model: string): Price {
  const price = PRICES[model];
  if (price) return price;
  unpriced.add(model);
  return CEILING_PRICE;
}

/** Models billed at the ceiling price during this process; the run report lists them. */
export const unpricedModels = (): string[] => [...unpriced].sort();

export function costOf(usageByModel: Record<string, TokenUsage>): number {
  let usd = 0;
  for (const [model, u] of Object.entries(usageByModel)) {
    const p = priceOf(model);
    usd += (u.input * p.input + u.output * p.output + u.cache_read * p.cache_read + u.cache_write * p.cache_write) / 1e6;
  }
  return usd;
}

const worstCase = (p: Price, inputTokens: number, maxOutputTokens: number) =>
  (inputTokens * Math.max(p.input, p.cache_write) + maxOutputTokens * p.output) / 1e6;

/** Worst case for one model run: the whole input billed as a cache write, and every output token used. */
export function maxCallCost(model: string, inputTokensEstimate: number, maxOutputTokens: number): number {
  return worstCase(priceOf(model), inputTokensEstimate, maxOutputTokens);
}

/**
 * Worst case for one request. With the server-side refusal fallback, a refused attempt is billed and the fallback
 * model then runs on the same input: both are reserved, the fallback at the ceiling price because the server
 * picks it (not verified which model "default" picks; the ceiling covers every model in the table).
 */
export function maxRequestCost(model: string, withFallback: boolean, inputTokensEstimate: number, maxOutputTokens: number): number {
  const primary = maxCallCost(model, inputTokensEstimate, maxOutputTokens);
  return withFallback ? primary + worstCase(CEILING_PRICE, inputTokensEstimate, maxOutputTokens) : primary;
}

export class BudgetExceededError extends Error {
  override name = "BudgetExceededError";
}

/**
 * Hard spending cap. Each call reserves its worst-case cost before it is sent; the reservation is replaced by the
 * real cost when it returns. A call that could push spent + reserved over the cap is never sent.
 */
export class Budget {
  readonly capUsd: number;
  private spent = 0;
  private reserved = 0;

  constructor(capUsd: number) {
    this.capUsd = capUsd;
  }

  reserve(maxCostUsd: number): void {
    if (this.spent + this.reserved + maxCostUsd > this.capUsd) {
      throw new BudgetExceededError(
        `Budget cap $${this.capUsd.toFixed(2)} reached: spent $${this.spent.toFixed(4)}, in flight $${this.reserved.toFixed(4)}.`,
      );
    }
    this.reserved += maxCostUsd;
  }

  settle(reservedUsd: number, actualUsd: number): void {
    this.reserved -= reservedUsd;
    this.spent += actualUsd;
  }

  get spentUsd(): number {
    return this.spent;
  }
}
