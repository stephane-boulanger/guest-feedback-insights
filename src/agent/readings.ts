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
  // claude-haiku-5-5, prompt a7: offers "the Berlin lock complaints", and there are none; says which urgent reviews to check
  // first, when three others are just as urgent.
  { answers_sha256: "70ab614ba93c1c35ac29a2032eb4ae3d3818ea1efbd2f23286038270d4d0a602", false_sentences: 1, unproven_sentences: 1 },
  // claude-sonnet-5-5, prompt a7: "from week 9 to week 11" holds for Wi-Fi & tech, and week 11 is about the door app; offers
  // Maintenance complaints in Berlin to a question on locks, and the only one is about a safe.
  { answers_sha256: "dbeae13548b36e57908fbfe9c267168fe1ef69cc7a34f465b7ac1ce6de5c78ee", false_sentences: 0, unproven_sentences: 2 },
];

export const answersHash = (runs: AgentRun[]) =>
  createHash("sha256")
    .update(JSON.stringify(runs.map((r) => [r.question_id, r.answer?.answer ?? null]).sort()))
    .digest("hex");

export const readingOf = (runs: AgentRun[], readings = READINGS): Reading | null => readings.find((r) => r.answers_sha256 === answersHash(runs)) ?? null;
