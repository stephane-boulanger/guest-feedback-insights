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
  // claude-haiku-5-5, prompt a8, tools of the last round but one: nothing false or unproven.
  { answers_sha256: "d8a91f1480cb56f70b945225017316c0736d6e97be8f290fe84755c3c4d2aa86", false_sentences: 0, unproven_sentences: 0 },
  // claude-sonnet-5-5, same round: "weeks 9 to 11" for the Wi-Fi, when week 11 is about the door app; TV problems cited from a
  // review of the app; "Early guests" and "Later ones" for one guest each; "Maintenance (locks)" in Berlin.
  { answers_sha256: "6ca529f34bf2eeccb7def5394dd8135eb7133f8ecc4839883dc7f307a4be5ce5", false_sentences: 0, unproven_sentences: 5 },
];

export const answersHash = (runs: AgentRun[]) =>
  createHash("sha256")
    .update(JSON.stringify(runs.map((r) => [r.question_id, r.answer?.answer ?? null]).sort()))
    .digest("hex");

export const readingOf = (runs: AgentRun[], readings = READINGS): Reading | null => readings.find((r) => r.answers_sha256 === answersHash(runs)) ?? null;
