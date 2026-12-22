// What reading the recorded answers found. No code can tell whether a sentence is true, so each run of the twelve answers
// is read twice, against all the data, by two AI reviewers that do not see each other's report (docs/eval-plan.md § Agent).
// A reading counts only for the exact text it read: once one answer changes, all twelve have to be read again.

import { createHash } from "node:crypto";
import type { AgentRun } from "./loop.ts";

export interface Reading {
  answers_sha256: string;
  /** Sentences that at least one of the two reviewers found false. */
  false_sentences: number;
  /** Not false, but more than the data shows, for at least one of the two. */
  unproven_sentences: number;
}

const READINGS: Reading[] = [
  // claude-haiku-5-5, prompt a6: offers lock complaints under Maintenance in Berlin, where there are none.
  { answers_sha256: "a242dad0208c3118dfe17095fc887bd068716a29b92850105367cdbdd1cbe19c", false_sentences: 1, unproven_sentences: 0 },
  // claude-sonnet-5-5, prompt a6: "Better, from week 6" holds for Food & beverage, not shown for breakfast alone.
  { answers_sha256: "9d9bd7c11f2a2dc1ff8cad35378b82d0e48e64f96335ca42cbe1cd4b470743a8", false_sentences: 0, unproven_sentences: 1 },
];

export const answersHash = (runs: AgentRun[]) =>
  createHash("sha256")
    .update(JSON.stringify(runs.map((r) => [r.question_id, r.answer?.answer ?? null]).sort()))
    .digest("hex");

export const readingOf = (runs: AgentRun[], readings = READINGS): Reading | null => readings.find((r) => r.answers_sha256 === answersHash(runs)) ?? null;
