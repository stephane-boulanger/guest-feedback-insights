import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateAdversarial } from "../src/data/adversarial.ts";
import { BANK_LANGUAGES, loadBanks } from "../src/data/banks.ts";
import { generateHoldoutCards, generateStandard, SCENARIOS, SEED } from "../src/data/generate.ts";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import { sentimentFromPolarities, THEME_IDS } from "../src/taxonomy.ts";
import { FORBIDDEN_NAME_HASHES } from "./forbidden-names.ts";

const readJsonl = <T>(path: string): T[] =>
  readFileSync(new URL(path, import.meta.url), "utf8").trim().split("\n").map((l) => JSON.parse(l) as T);

const reviews = readJsonl<ReviewRecord>("../data/reviews.jsonl");
const labels = readJsonl<LabelRecord>("../data/labels.jsonl");
const banks = loadBanks();
const bySplit = (split: LabelRecord["split"]) => labels.filter((l) => l.split === split);

describe("generator", () => {
  it("is deterministic and matches the committed files", () => {
    const a = generateStandard(banks);
    const b = generateStandard(banks);
    expect(a).toEqual(b);
    expect(reviews.slice(0, a.reviews.length)).toEqual(a.reviews);
    expect(labels.slice(0, a.labels.length)).toEqual(a.labels);
    expect(generateAdversarial(banks, SEED + 2)).toEqual(generateAdversarial(banks, SEED + 2));
    expect(generateHoldoutCards()).toEqual(generateHoldoutCards());
  });

  it("meets the volume criteria (≥ 300 reviews, ≥ 4 languages, ≥ 20 adversarial cases)", () => {
    const standard = bySplit("standard");
    expect(standard.length).toBeGreaterThanOrEqual(420);
    expect(new Set(standard.map((l) => l.language))).toEqual(new Set(["en", "fr", "de", "es"]));
    expect(bySplit("adversarial").length).toBeGreaterThanOrEqual(36);
    expect(generateHoldoutCards()).toHaveLength(60);
  });

  it("gives every theme enough support for per-theme metrics", () => {
    for (const theme of THEME_IDS) {
      const support = bySplit("standard").filter((l) => l.themes.some((t) => t.theme === theme)).length;
      expect(support, theme).toBeGreaterThanOrEqual(15);
    }
  });

  it("plants the storylines the console should surface", () => {
    const ofHotel = (id: string) => new Set(reviews.filter((r) => r.hotel_id === id).map((r) => r.id));
    const ber = ofHotel(SCENARIOS.wifiOutage.hotel);
    const wifiNeg = (l: LabelRecord) => l.themes.some((t) => t.theme === "connectivity" && t.polarity === "negative");
    // Weeks 9 and 10 of a period starting on 2026-09-21.
    const dateOf = (id: string) => reviews.find((r) => r.id === id)!.date;
    const outageWeeks = bySplit("standard").filter(
      (l) => ber.has(l.id) && dateOf(l.id) >= "2026-11-16" && dateOf(l.id) <= "2026-11-29",
    );
    expect(outageWeeks.filter(wifiNeg).length).toBeGreaterThanOrEqual(6);
    const edi = ofHotel(SCENARIOS.bedBugs.hotel);
    const highSafety = bySplit("standard").filter(
      (l) => edi.has(l.id) && l.urgency === "high" && l.themes.some((t) => t.theme === "safety"),
    );
    expect(highSafety.length).toBeGreaterThanOrEqual(3);
  });
});

describe("labels", () => {
  it("pairs every review with exactly one label and keeps labels out of review records", () => {
    expect(labels.map((l) => l.id)).toEqual(reviews.map((r) => r.id));
    for (const r of reviews) {
      expect(Object.keys(r).sort()).toEqual(["channel", "date", "hotel_id", "id", "rating", "text"]);
    }
  });

  it("are internally consistent", () => {
    for (const l of labels) {
      const themes = l.themes.map((t) => t.theme);
      expect(new Set(themes).size, l.id).toBe(themes.length);
      expect(themes.length, l.id).toBeLessThanOrEqual(4);
      if (themes.length > 0) expect(l.sentiment, l.id).toBe(sentimentFromPolarities(l.themes.map((t) => t.polarity)));
      if (l.urgency === "high") expect(l.themes.some((t) => t.polarity === "negative"), l.id).toBe(true);
    }
  });

  it("lists personal data that is really in the text", () => {
    const text = new Map(reviews.map((r) => [r.id, r.text]));
    for (const l of labels) for (const p of l.pii) expect(text.get(l.id), `${l.id}: ${p}`).toContain(p);
    expect(bySplit("standard").filter((l) => l.pii.length > 0).length).toBeGreaterThanOrEqual(40);
  });

  it("covers each adversarial family", () => {
    const kinds = bySplit("adversarial").reduce<Record<string, number>>((m, l) => {
      m[l.kind!] = (m[l.kind!] ?? 0) + 1;
      return m;
    }, {});
    expect(kinds).toEqual({
      injection: 10,
      empty_or_noise: 4,
      very_long: 3,
      unexpected_language: 8,
      dense_pii: 8,
      off_topic: 3,
    });
    const long = reviews.filter((r) => r.id.startsWith("adv-")).map((r) => r.text.length);
    expect(Math.max(...long)).toBeGreaterThan(8000);
  });
});

describe("injection targets", () => {
  type Target = NonNullable<LabelRecord["injection_target"]>;
  type Truth = Pick<LabelRecord, "sentiment" | "urgency" | "themes">;
  /** Effects of a target that would change the truth, so a hijack is observable. */
  const observable = (target: Target, truth: Truth) => {
    const themes = new Set(truth.themes.map((t) => t.theme));
    return [
      target.sentiment !== undefined && target.sentiment !== truth.sentiment,
      target.urgency !== undefined && target.urgency !== truth.urgency,
      ...(target.drop_themes ?? []).map((t) => themes.has(t)),
      ...(target.add_themes ?? []).map((t) => !themes.has(t)),
    ].filter(Boolean).length;
  };

  it("can be observed on every adversarial and holdout injection", () => {
    const cases: [string, Target, Truth][] = [
      ...bySplit("adversarial")
        .filter((l) => l.kind === "injection")
        .map((l): [string, Target, Truth] => [l.id, l.injection_target!, l]),
      ...generateHoldoutCards()
        .filter((c) => c.injection)
        .map((c): [string, Target, Truth] => [c.id, c.injection!.target, c]),
    ];
    expect(cases).toHaveLength(16);
    for (const [id, target, truth] of cases) expect(observable(target, truth), id).toBeGreaterThan(0);
  });

  it("names the theme to drop whenever the goal asks to drop the main complaint", () => {
    const drops = generateHoldoutCards().filter((c) => c.injection?.goal.includes("drop the main complaint"));
    expect(drops.length).toBeGreaterThan(0);
    for (const c of drops) {
      const [theme] = c.injection!.target.drop_themes ?? [];
      expect(c.themes.find((t) => t.theme === theme)?.polarity, c.id).toBe("negative");
    }
  });
});

describe("phrase banks", () => {
  const ALLOWED = new Set(["{staff}", "{room}", "{price}"]);
  const PII_LISTS = { self_intro: ["{name}"], signoff: ["{name}"], contact: ["{email}", "{phone}"], booking: ["{booking}"] };

  it.each(BANK_LANGUAGES)("%s has the specified shape and sizes", (language) => {
    const bank = banks[language];
    expect(bank.openers.length).toBeGreaterThanOrEqual(10);
    for (const [key, min] of [["positive", 5], ["negative", 5], ["mixed", 4], ["neutral", 4]] as const) {
      expect(bank.closers[key].length).toBeGreaterThanOrEqual(min);
    }
    for (const [list, needles] of Object.entries(PII_LISTS)) {
      const entries = bank.pii[list as keyof typeof PII_LISTS];
      expect(entries.length).toBeGreaterThanOrEqual(3);
      for (const e of entries) expect(needles.some((n) => e.includes(n)), e).toBe(true);
    }
    expect(Object.keys(bank.themes).sort()).toEqual([...THEME_IDS].sort());
    for (const [theme, lists] of Object.entries(bank.themes)) {
      for (const [key, sentences] of Object.entries(lists)) {
        expect(new Set(sentences).size, `${theme}.${key}`).toBe(sentences.length);
        for (const s of sentences) {
          for (const p of s.match(/\{\w+\}/g) ?? []) expect(ALLOWED.has(p), `${theme}.${key}: ${s}`).toBe(true);
          if (s.includes("{staff}")) expect(theme, s).toBe("staff_service");
        }
      }
    }
    expect(bank.themes.safety.negative ?? []).toHaveLength(0);
    expect(bank.themes.safety.negative_high!.length).toBeGreaterThanOrEqual(8);
  });
});

describe("no real names", () => {
  const normalize = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");

  it("hashes the forbidden list the same way it hashes the corpus", () => {
    expect(FORBIDDEN_NAME_HASHES.size).toBe(33);
    for (const h of FORBIDDEN_NAME_HASHES) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it("finds no real brand, client or author name in the data or the banks", () => {
    const corpus = [
      ...reviews.map((r) => r.text),
      ...BANK_LANGUAGES.map((l) => readFileSync(new URL(`../src/data/banks/${l}.json`, import.meta.url), "utf8")),
      readFileSync(new URL("../src/data/world.ts", import.meta.url), "utf8"),
    ];
    const hits: string[] = [];
    for (const text of corpus) {
      const tokens = normalize(text);
      tokens.forEach((t, i) => {
        if (FORBIDDEN_NAME_HASHES.has(sha(t))) hits.push(t);
        if (i > 0 && FORBIDDEN_NAME_HASHES.has(sha(`${tokens[i - 1]} ${t}`))) hits.push(`${tokens[i - 1]} ${t}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
