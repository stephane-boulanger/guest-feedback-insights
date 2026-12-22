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
  // claude-haiku-5-5, prompt a8: nothing false, unproven or misleading.
  { answers_sha256: "ec6fdf1bacf91c2572c9e367d1f50232db448160188dbc40a2e328092ad9a6f5", false_sentences: 0, unproven_sentences: 0 },
  // claude-sonnet-5-5, prompt a8: "in weeks 9 to 11" for the Wi-Fi, when week 11 is about the door app; "Early guests" and
  // "Later ones" for one guest each.
  { answers_sha256: "e37d07989fb6a239c0eca7e82f270a0471b042c38b7768404bbee42d89044775", false_sentences: 0, unproven_sentences: 3 },
];

export const answersHash = (runs: AgentRun[]) =>
  createHash("sha256")
    .update(JSON.stringify(runs.map((r) => [r.question_id, r.answer?.answer ?? null]).sort()))
    .digest("hex");

export const readingOf = (runs: AgentRun[], readings = READINGS): Reading | null => readings.find((r) => r.answers_sha256 === answersHash(runs)) ?? null;
