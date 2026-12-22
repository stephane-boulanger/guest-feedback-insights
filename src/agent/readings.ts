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
  // claude-haiku-5-5, prompt a8: nothing false or unproven. One reader found two passages misleading (docs/eval-plan.md).
  { answers_sha256: "3153b54fb31ca015e1b08e7259e515821bd25fe3b375a254ce4b101e2ec05c80", false_sentences: 0, unproven_sentences: 0 },
  // claude-sonnet-5-5, prompt a8: "weeks 9 to 11" for the Wi-Fi, when week 11 is about the door app; "Early guests wrote" for
  // one guest; "Maintenance (locks)" in Berlin, where no review speaks of a lock.
  { answers_sha256: "7b0963574d85e4ea9e15d1134b32e9f11e0a6a095a7dc7a61abcf1a18dd3ad95", false_sentences: 0, unproven_sentences: 3 },
];

export const answersHash = (runs: AgentRun[]) =>
  createHash("sha256")
    .update(JSON.stringify(runs.map((r) => [r.question_id, r.answer?.answer ?? null]).sort()))
    .digest("hex");

export const readingOf = (runs: AgentRun[], readings = READINGS): Reading | null => readings.find((r) => r.answers_sha256 === answersHash(runs)) ?? null;
