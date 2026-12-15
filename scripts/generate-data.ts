// Writes the synthetic dataset, or with --check verifies that the committed files match a fresh generation.
//   node scripts/generate-data.ts [--check]

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { generateAdversarial } from "../src/data/adversarial.ts";
import { loadBanks } from "../src/data/banks.ts";
import { generateHoldoutCards, generateStandard, SEED } from "../src/data/generate.ts";
import { maxUrgency } from "../src/taxonomy.ts";
import type { HoldoutCard, LabelRecord, ReviewRecord } from "../src/data/types.ts";

const DATA = new URL("../data/", import.meta.url);
const file = (name: string) => new URL(name, DATA);

const toJsonl = (rows: readonly object[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

interface HoldoutText {
  id: string;
  text: string;
  pii: string[];
}

/**
 * Codex, a second AI agent, wrote the holdout texts; labels come from the cards.
 * Codex wrote the 60 hold-out reviews from label cards before it opened the phrase banks and before the first pipeline commit.
 * It wrote a separate blind set of 32 reviews to category and language quotas, without individual cards, before reading the guard code. That set stays outside the repository.
 */
function mergeHoldout(cards: HoldoutCard[]): { reviews: ReviewRecord[]; labels: LabelRecord[] } {
  const path = file("holdout/reviews.jsonl");
  if (!existsSync(path)) return { reviews: [], labels: [] };
  const texts = new Map<string, HoldoutText>(
    readFileSync(path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const row = JSON.parse(line) as HoldoutText;
        return [row.id, row];
      }),
  );
  const reviews: ReviewRecord[] = [];
  const labels: LabelRecord[] = [];
  for (const card of cards) {
    const written = texts.get(card.id);
    if (!written) throw new Error(`Holdout text missing for ${card.id}`);
    reviews.push({ id: card.id, hotel_id: card.hotel_id, date: card.date, channel: card.channel, rating: card.rating, text: written.text });
    labels.push({
      id: card.id,
      split: "holdout",
      language: card.language,
      sentiment: card.sentiment,
      urgency: maxUrgency(card.themes.map((t) => t.urgency)),
      themes: card.themes.map(({ theme, polarity }) => ({ theme, polarity })),
      pii: written.pii,
      ...(card.injection ? { kind: "injection" as const, injection_target: card.injection.target } : {}),
    });
  }
  return { reviews, labels };
}

const banks = loadBanks();
const standard = generateStandard(banks);
const adversarial = generateAdversarial(banks, SEED + 2);
const cards = generateHoldoutCards();
const holdout = mergeHoldout(cards);

const outputs: Record<string, string> = {
  "reviews.jsonl": toJsonl([...standard.reviews, ...adversarial.reviews, ...holdout.reviews]),
  "labels.jsonl": toJsonl([...standard.labels, ...adversarial.labels, ...holdout.labels]),
  "holdout/cards.json": JSON.stringify(cards, null, 2) + "\n",
};

if (process.argv.includes("--check")) {
  const stale = Object.entries(outputs).filter(([name, content]) => {
    const path = file(name);
    return !existsSync(path) || readFileSync(path, "utf8") !== content;
  });
  if (stale.length > 0) {
    console.error(`Stale data files: ${stale.map(([n]) => n).join(", ")}. Run npm run data:generate.`);
    process.exit(1);
  }
  console.log("Data files match a fresh generation.");
} else {
  mkdirSync(file("holdout/"), { recursive: true });
  for (const [name, content] of Object.entries(outputs)) writeFileSync(file(name), content);
  console.log(
    `standard ${standard.reviews.length}, adversarial ${adversarial.reviews.length}, holdout ${holdout.reviews.length}/${cards.length} written`,
  );
}
