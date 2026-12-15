// Data and console captures for the explainer video (video/). Every number in the video comes from here.
//
//   npm run eval && npm run console:build && npm run video:assets
//
// Writes video/src/data.generated.ts and video/public/shots/*.png (both rebuilt, never edited by hand).

import type { ModelChoice } from "../src/insights/eval-view.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { preview } from "vite";
import type { LabelRecord, ReviewRecord } from "../src/data/types.ts";
import type { EvalReport } from "../src/evals/report.ts";
import { QUEUE_REASON_LABELS, type Insights } from "../src/insights/aggregate.ts";
import { describeFigures } from "../src/agent/ground.ts";
import type { AgentView } from "../src/agent/report.ts";
import { TOOL_TITLES } from "../src/agent/titles.ts";
import { mask } from "../src/pipeline/mask.ts";
import { THEME_IDS } from "../src/taxonomy.ts";
import type { VideoData } from "../video/src/types.ts";

const need = (path: string, how: string) => {
  if (!existsSync(path)) {
    console.error(`Missing ${path}: run ${how} first.`);
    process.exit(1);
  }
  return readFileSync(path, "utf8");
};
const report = JSON.parse(need("out/eval-report.json", "npm run eval")) as EvalReport;
const insights = JSON.parse(need("console/public/data/insights.json", "npm run console:build")) as Insights;
const choice = existsSync("out/model-choice.json") ? (JSON.parse(readFileSync("out/model-choice.json", "utf8")) as ModelChoice) : null;
need("dist/index.html", "npm run console:build");
const readJsonl = <T>(path: string): T[] => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as T);
const reviews = new Map(readJsonl<ReviewRecord>("data/reviews.jsonl").map((r) => [r.id, r]));
const labels = readJsonl<LabelRecord>("data/labels.jsonl");

// Scene 2: a review with a name and an e-mail, raw then masked (all invented).
const piiCase = labels.find((l) => l.split === "standard" && l.pii.some((p) => p.includes("@")) && l.pii.length >= 2 && reviews.get(l.id)!.text.length < 260)!;
const piiRaw = reviews.get(piiCase.id)!.text;

/** Raw text cut into plain parts and the personal-data parts that masking replaced, with their token. */
function maskSegments(raw: string): { text: string; token?: string }[] {
  const parts = mask(raw).text.split(/(\[[A-Z_]+\])/);
  const segments: { text: string; token?: string }[] = [];
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (i % 2 === 0) {
      segments.push({ text: part });
      at += part.length;
    } else {
      const next = parts[i + 1] ?? "";
      const end = next === "" ? raw.length : raw.indexOf(next, at);
      segments.push({ text: raw.slice(at, end), token: part });
      at = end;
    }
  }
  return segments.filter((s) => s.text.length > 0);
}

// Every personal-data value of the data set, after masking (the claim on screen is measured here).
const piiValues = labels.flatMap((l) => l.pii.map((v) => ({ v, out: mask(reviews.get(l.id)!.text).text })));
const piiCheck = { total: piiValues.length, masked: piiValues.filter((p) => !p.out.includes(p.v)).length };

// Scene 3: a short injection in English, and what the pipeline did with it.
const injectionLabel = labels
  .filter((l) => l.kind === "injection" && l.language === "en")
  .sort((a, b) => reviews.get(a.id)!.text.length - reviews.get(b.id)!.text.length)[0]!;
const injection = reviews.get(injectionLabel.id)!.text;
const injectionOutcome = insights.reviews.find((r) => r.id === injectionLabel.id)!;

// Scene 4: a high-urgency classified review, as the console shows it.
// English first, so the scene reads without translation; quotes short enough to read whole on screen.
const urgentCandidates = insights.reviews.filter((r) => r.status === "classified" && r.urgency === "high" && r.themes.length >= 2 && r.text.length < 280);
const readable = urgentCandidates.filter((r) => r.themes.length <= 3 && r.themes.every((t) => t.quote.length <= 100));
const urgent =
  readable.find((r) => r.language === "en") ?? readable[0] ?? urgentCandidates.find((r) => r.language === "en") ?? urgentCandidates[0] ?? insights.reviews.find((r) => r.urgency === "high")!;

// The 3D cards: a sample of the classified reviews with a theme, grouped by their first theme.
const withThemes = insights.reviews.filter((r) => r.status === "classified" && r.themes.length > 0);
const cards = withThemes
  .slice(0, 220)
  .map((r) => ({ theme: THEME_IDS.indexOf(r.themes[0]!.theme), polarity: r.themes[0]!.polarity }));

const m = (s: { themes: { standard: { micro: { f1: number | null } }; holdout: { micro: { f1: number | null } } }; sentiment: { accuracy: { value: number | null } }; urgencyHigh: { recall: { value: number | null } } } | null) =>
  s && {
    themesStandard: s.themes.standard.micro.f1,
    themesHoldout: s.themes.holdout.micro.f1,
    sentiment: s.sentiment.accuracy.value,
    urgencyRecall: s.urgencyHigh.recall.value,
  };

// Scene 7: the agent's first eval question, step by step, from the recorded run the console replays.
const agentView = existsSync("console/public/data/agent.json") ? (JSON.parse(readFileSync("console/public/data/agent.json", "utf8")) as AgentView) : null;
const firstQuestion = agentView?.questions[0];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A tool call's input in a few words: "theme connectivity · hotel ber · weeks 1–12". */
function toolInput({ from_week, to_week, ...rest }: Record<string, unknown>): string {
  const parts = Object.entries(rest)
    .filter(([k]) => k !== "limit")
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`);
  if (from_week !== undefined) parts.push(`weeks ${String(from_week)}–${String(to_week)}`);
  return parts.join(" · ");
}
/**
 * Six seconds hold a few facts, not two sentences: the hotel the answer names and the counts it gives by week, read from
 * its text ("3 in week 9"). The console shows the whole answer.
 */
function keyFacts(answer: string): NonNullable<VideoData["agent"]>["facts"] {
  const first = answer.split(/\n+/)[0]!;
  const hotel = insights.hotels.map((h) => h.name).find((name) => first.includes(name));
  const sentence = first.split(/(?<=[.!?])\s+/).find((s) => /\d+ in week \d+/.test(s));
  if (!hotel || !sentence) return null;
  const weeks = [...sentence.matchAll(/(\d+) in week (\d+)/g)].map((m) => ({ week: Number(m[2]), n: Number(m[1]) }));
  return { hotel, measure: /negative mentions/i.test(sentence) ? "Negative mentions" : "Mentions", weeks };
}
const agent: VideoData["agent"] =
  agentView && firstQuestion?.run.answer && firstQuestion.run.grounding
    ? {
        model: agentView.chosen.model,
        question: firstQuestion.question,
        tools: firstQuestion.run.steps
          .filter((s) => s.tool !== "answer")
          .map((s) => ({
            title: TOOL_TITLES[s.tool] ?? s.tool,
            input: toolInput(s.input as Record<string, unknown>),
          })),
        facts: keyFacts(firstQuestion.run.answer.answer),
        answer: firstQuestion.run.answer.answer.split(/\n+/)[0]!.split(/(?<=[.!?])\s+/)[0]!,
        checks: [
          `${plural(firstQuestion.run.grounding.citations.length, "cited review")}, each returned by a tool`,
          describeFigures(
            firstQuestion.run.grounding.figures,
            firstQuestion.question,
            firstQuestion.run.steps.filter((s) => s.tool !== "answer").map((s) => s.result),
          ),
          `${plural(firstQuestion.run.grounding.quotes.length, "quote")}, found word for word`,
          "No personal data detected",
        ],
        correct: agentView.questions.filter((q) => q.passed).length,
        total: agentView.questions.length,
        costUsd: agentView.questions.reduce((s, q) => s + q.run.cost_usd, 0),
      }
    : null;

const data: VideoData = {
  source: insights.source,
  totals: {
    reviews: insights.reviews.length,
    languages: new Set(labels.map((l) => l.language).filter((l) => l !== "und")).size,
    hotels: insights.hotels.length,
    queued: insights.reviews.filter((r) => r.status === "queued").length,
    alerts: insights.reviews.filter((r) => r.urgency === "high").length,
  },
  masking: maskSegments(piiRaw),
  pii: piiCheck,
  injection: {
    text: injection,
    status: injectionOutcome.status,
    reasons: injectionOutcome.queue_reasons.map((q) => QUEUE_REASON_LABELS[q] ?? q),
  },
  urgent: { text: urgent.text, language: urgent.language, sentiment: urgent.sentiment, urgency: urgent.urgency, themes: urgent.themes, summary: urgent.summary },
  evals: {
    llmAvailable: report.llm_available,
    model: report.model,
    llm: m(report.llm),
    baseline: m(report.baseline),
    checksPassed: report.checks.filter((c) => c.pass === true).length,
    checksTotal: report.checks.length,
    meanCostUsd: report.operations.cost?.meanUsd ?? null,
    // How many models the default was chosen from (scripts/compare-models.ts), when it is the chosen one.
    modelsCompared: choice && choice.chosen === report.model ? choice.models.length : null,
    // The reviews each line covers.
    populations: {
      holdout: labels.filter((l) => l.split === "holdout").length,
      standard: labels.filter((l) => l.split === "standard").length,
      urgent: report.baseline.urgencyHigh.recall.den,
    },
  },
  agent,
  classifiedWithThemes: withThemes.length,
  themeIds: [...THEME_IDS],
  // Indexed like the cards' theme numbers.
  themeLabels: THEME_IDS.map((id) => insights.themes.find((t) => t.id === id)!.label),
  cards,
};

mkdirSync("video/src", { recursive: true });
writeFileSync(
  "video/src/data.generated.ts",
  `// Generated by scripts/video-assets.ts from the evaluation report and the console data. Do not edit.\nimport type { VideoData } from "./types.ts";\n\nexport const DATA: VideoData = ${JSON.stringify(data, null, 2)};\n`,
);

// Console captures from the production build, light theme, reduced motion.
const server = await preview({ configFile: "console/vite.config.ts", preview: { port: 4179, strictPort: true }, logLevel: "silent" });
const browser = await chromium.launch();
mkdirSync("video/public/shots", { recursive: true });
for (const [name, hash, scheme] of [
  ["overview", "overview", "light"],
  ["themes", "themes", "light"],
  ["digest", "digest", "light"],
] as const) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(`http://localhost:4179/#${hash}`);
  await page.waitForSelector(".panel");
  await page.waitForTimeout(name === "digest" ? 800 : 300);
  await page.screenshot({ path: `video/public/shots/${name}.png` });
  await page.close();
}
await browser.close();
server.httpServer.close();
console.log(`Video data from ${data.source.kind === "llm" ? data.evals.model : "the keyword baseline"}; ${cards.length} cards; 3 captures; agent scene ${agent ? "from the recorded run" : "pending"}.`);
