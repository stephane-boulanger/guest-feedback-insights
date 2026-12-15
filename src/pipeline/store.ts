// Storage in SQLite (built into Node, no dependency). One row per run, one row per review result.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ReviewResult } from "./run.ts";

export interface RunRecord {
  id: string;
  started_at: string;
  mode: "replay" | "record" | "fill";
  model: string;
  effort: string;
  prompt_version: string;
  reviews: number;
  cost_usd: number;
  stopped: string | null;
}

export function openStore(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, started_at TEXT NOT NULL, mode TEXT NOT NULL, model TEXT NOT NULL, effort TEXT NOT NULL,
      prompt_version TEXT NOT NULL, reviews INTEGER NOT NULL, cost_usd REAL NOT NULL, stopped TEXT
    );
    CREATE TABLE IF NOT EXISTS results (
      run_id TEXT NOT NULL REFERENCES runs(id), review_id TEXT NOT NULL, hotel_id TEXT NOT NULL, date TEXT NOT NULL,
      status TEXT NOT NULL, queue_reasons TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (run_id, review_id)
    );
    CREATE INDEX IF NOT EXISTS results_status ON results(run_id, status);
  `);
  return db;
}

export function saveRun(db: DatabaseSync, run: RunRecord, results: ReviewResult[]): void {
  db.exec("BEGIN");
  try {
    db.prepare(
      "INSERT INTO runs (id, started_at, mode, model, effort, prompt_version, reviews, cost_usd, stopped) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(run.id, run.started_at, run.mode, run.model, run.effort, run.prompt_version, run.reviews, run.cost_usd, run.stopped);
    const insert = db.prepare(
      "INSERT INTO results (run_id, review_id, hotel_id, date, status, queue_reasons, json) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const r of results) {
      insert.run(run.id, r.id, r.hotel_id, r.date, r.status, r.queue_reasons.join(","), JSON.stringify(r));
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function loadResults(db: DatabaseSync, runId: string): ReviewResult[] {
  const rows = db.prepare("SELECT json FROM results WHERE run_id = ? ORDER BY review_id").all(runId) as { json: string }[];
  return rows.map((r) => JSON.parse(r.json) as ReviewResult);
}

/** Everything a person must look at: queued reviews and API errors (which keep their own status). */
export function reviewQueue(db: DatabaseSync, runId: string): { review_id: string; status: string; queue_reasons: string }[] {
  return db
    .prepare("SELECT review_id, status, queue_reasons FROM results WHERE run_id = ? AND status IN ('queued', 'error') ORDER BY review_id")
    .all(runId) as { review_id: string; status: string; queue_reasons: string }[];
}
