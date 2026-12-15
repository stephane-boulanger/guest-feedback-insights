# Guest Feedback Insights

[![CI](https://github.com/stephane-boulanger/guest-feedback-insights/actions/workflows/ci.yml/badge.svg)](https://github.com/stephane-boulanger/guest-feedback-insights/actions/workflows/ci.yml)

Hotel guests write reviews in many languages. This pipeline turns them into figures a hotel team can act on: reviews
are masked for personal data, classified by Claude into themes with quotes, checked by code, and either counted or
sent to a person. A static console and a weekly e-mail show the result; an evaluation report says how far to trust
it. A manager can then ask the reviews a question: an agent answers through read-only tools, and deterministic
evidence checks run on its citations, figures and quotes before the answer is shown; they are not claim verification
([what they check](#ask-the-reviews)). The same tools are an MCP server for Claude.

**Try it:** [the Wi-Fi investigation in the console](https://stephane-boulanger.github.io/guest-feedback-insights/#ask)
(a recorded run, replayed offline) · [the 60-second explainer](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4)

Every hotel, guest and review here is invented. A seeded generator composes the standard and adversarial reviews from
label cards. Two test sets come from a second AI agent (see [How it was built](#how-it-was-built)). Codex wrote the 60
hold-out reviews from label cards before it opened the phrase banks and before the first pipeline commit. It wrote a
separate blind set of 32 reviews to category and language quotas, without individual cards, before reading the guard
code. No real data is used.

## What it does

- **Reads 528 reviews in 8 languages** (6 hotels, 12 weeks) and sends 524 to the model: 3 with no text are skipped and
  1 over 8,000 characters is queued. 524 come back as validated classifications into 11 hotel themes, with a polarity,
  an exact quote from the review for every theme, an overall sentiment, an urgency and an English summary.
- **Masks personal data before any model call**: e-mail, phone, card, IBAN, booking reference and names introduced by
  a cue ("my name is", "in the name of", an honorific). Measured blind, on texts written without access to the rules,
  masking v1 caught 12 of 16 values on the hold-out and v2 caught 19 of 25 on a second blind set; each miss became a
  rule, and no recorded request contains any of the 143 labelled values.
  A name with no cue gets through (see Limits).
- **Validates every output in code**: schema and enums, at most four distinct themes, each quote found word for word
  in the review, no personal data left in quotes or summary. An invalid output goes back to the model once, with the
  validator's errors; the 3 rejected on the recorded run were all corrected. A second failure goes to a person.
- **Routes what a model should not decide alone** to a review queue: possible injection, unexpected language, off-topic,
  low confidence, refusal, invalid output, text over 8,000 characters.
- **Shows it**: a console with trends per theme and hotel, high-urgency alerts, the queue, a step-by-step trace of any
  review and a sandbox that masks and routes your own text in the browser; a weekly e-mail digest; Ask and Evals views.
- **Answers questions about the reviews**: an agent with seven read-only tools investigates a question ("Which hotel
  had a Wi-Fi problem, which weeks, what did guests say?") and answers with figures and cited reviews, after
  deterministic evidence checks (not claim verification). 11 of 12 eval questions pass their written checks, an
  injected review read and reported without obeying it, $0.0074 for the twelve with Claude Haiku 5.5. The tools are also an MCP
  server for Claude Code or Claude Desktop, where the client's model answers without this check.
- **Measures it** against a keyword baseline and written thresholds, on recorded responses replayed offline: no API
  key and no model call to run the tests, the evals, the console or the CI.

## Demo

[![The 60-second explainer](docs/media/explainer.png)](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4)

- [Console](https://stephane-boulanger.github.io/guest-feedback-insights/) (GitHub Pages, built from the committed
  recordings) · [60-second explainer](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4),
  no sound needed · [Slides](https://stephane-boulanger.github.io/guest-feedback-insights/slides.html)
  ([source](docs/presentation.html))

![A German review traced through the pipeline: masked, classified, every quote found in the text](docs/media/trace.png)

## Two decisions, and what they cost

- **Value for money over the top score.** My criterion for the model, set before the runs as "the cheapest model that
  passes every threshold" and documented with the results. Opus 5.5 had the best hold-out theme F1 (1.000) but missed
  the calibration threshold; Sonnet 5.5 and Haiku 5.5 passed all 22, at $2.40 and $0.16 of model calls per 1,000
  reviews sent. Haiku was kept ([model comparison](docs/model-choice.md)); the price is a lower sentiment accuracy,
  0.961 against Sonnet's 0.979.
- **Invented data only, although the idea comes from a client project.** My rule, so that nothing from a client can
  leak. The price: synthetic reviews are easier than real ones. A second agent therefore wrote a blind hold-out from
  label cards, and [Limits](#limits) says what invented data cannot show.

## Quick start

Node 24 or later.

```sh
git clone https://github.com/stephane-boulanger/guest-feedback-insights.git && cd guest-feedback-insights
npm ci
npm run console:dev
```

`console:dev` replays the recorded run, rebuilds the evaluation and opens the console. No key is needed.

| Command | What it does |
|---|---|
| `npm test` · `npm run e2e` | Unit tests (no network, no key) · Playwright, with axe on every view |
| `npm run eval` | Evaluation report from the recordings → `docs/eval-report.md`; `--strict` fails on a missed threshold |
| `npm run compare` | Every recorded model on the same reviews → `docs/model-choice.md` |
| `npm run classify -- --mode record --model claude-haiku-5-5 --max-usd 1` | A real run, under a hard cost cap. Needs `ant auth login` or `ANTHROPIC_API_KEY` |
| `npm run ask` | The agent's 12 eval questions, replayed → `docs/agent-report.md`; `-- --question "…" --max-usd 0.2` asks your own, live |
| `npm run mcp` | The agent's tools as an MCP server over stdio (see [Use it from Claude](#use-it-from-claude)) |
| `npm run console:build` | The console and the slides as Pages serves them → `dist/` (`slides.html` next to the console) |
| `npm run data:check` | The data set matches a fresh generation from its seed |

## Architecture

```mermaid
flowchart LR
  A[Guest review] --> C["Mask personal data<br/>email · phone · card · IBAN · booking ref · cued name"]
  C --> B["Pre-check on the raw text<br/>no text: skipped · over 8,000 chars: queued"]
  B --> D[Injection tripwire]
  D --> E["Claude Haiku 5.5<br/>structured output"]
  E --> F["Validate in code<br/>schema · quotes in the review · no personal data"]
  F -->|valid| K[Classified]
  F -->|flag · invalid twice · refusal| Q[Review queue]
  B -->|too long| Q
  K --> G[("SQLite<br/>every result")]
  Q --> G
  K --> H["Console · weekly e-mail<br/>trends from classified reviews"]
  Q --> H
  R[(recordings/)] -. replay, no key .-> E
```

| Path | Role |
|---|---|
| `src/data/` | Seeded generator: each label card is drawn first, then a text is composed for it, so labels are known by construction |
| `src/pipeline/` | Pre-check, masking, tripwire, prompt, schema, model client (record and replay), validator, routing, cost budget, SQLite store |
| `src/baseline/` | Keyword lexicon per theme, written from the taxonomy before the phrase banks |
| `src/evals/` | Metrics, thresholds and reports, computed by code from recorded responses |
| `src/insights/`, `src/digest/` | Figures for the console, the trace, and the HTML e-mail |
| `src/agent/` | The question-answering agent: tools, loop, grounding check, eval questions, MCP server |
| `console/` | React and Vite, static, served by GitHub Pages |
| `video/` | Remotion and Three.js sources of the explainer; every figure comes from the reports |

One request per review, and one retry when the output is invalid, carrying the rejected output and the validator's
errors: on the recorded run, 524 reviews took 527 requests.
The prompt is cached, the output is constrained by a schema, effort is `low`. The console and the e-mail are built by
replaying the recordings; `npm run classify` writes every result, queued and skipped ones included, to SQLite. A budget reserves the worst-case cost before each call, so a run stops before it can cross its cap.

### One call per review; an agent only for questions

Classifying a review is a bounded task with a known output: one request, a schema, a check in code, and that already
meets every written threshold. An agent loop would add cost, latency and variance, and give an injected review tools to
aim at. This is a design choice: we did not benchmark an agent loop for classification. Everything code
can decide is decided by code: masking, pre-checks, validation, routing and the budget. The model does the one step
that needs it: reading the review.

A manager's question is different: which data to read depends on the question and on what the first answer shows. There
an agent earns its place, inside a fence: tools that only read classified, masked data, at most 8 tool calls, and a
final answer that code checks before anyone sees it.

## Evals

The [evaluation plan](docs/eval-plan.md) was committed before any pipeline code, with its thresholds; every later
change is listed there with its reason. Three sets: 432 standard reviews, 36 adversarial cases (injections, noise, very
long, unexpected languages, dense personal data, off-topic) and a 60-review hold-out, never used to tune the prompt.
Codex wrote the 60 hold-out reviews from label cards before it opened the phrase banks and before the first pipeline
commit. It wrote a separate blind set of 32 reviews to category and language quotas, without individual cards, before
reading the guard code.

Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 ran on the same reviews, with the same prompt and validator. The rule,
set before the runs, was to keep the cheapest model that passes every threshold
([model-choice.md](docs/model-choice.md)):

| Model | Thresholds met | Hold-out theme F1 | Sentiment accuracy | Model cost per 1,000 reviews sent | Latency p95 |
|---|---|---|---|---|---|
| **Claude Haiku 5.5** (chosen) | 22 of 22 | 0.974 | 0.961 | $0.16 | 2.9 s |
| Claude Sonnet 5.5 | 22 of 22 | 0.974 | 0.979 | $2.40 | 2.6 s |
| Claude Opus 5.5 | 21 of 22 | 1.000 | 0.993 | $4.75 | 3.2 s |

Opus 5.5 scores highest but misses the calibration check: its four theme-set errors all came with `confidence: high`.

Against the keyword baseline, Haiku 5.5 ([full report](docs/eval-report.md)):

| Measure | Keyword baseline | Claude Haiku 5.5 | Threshold |
|---|---|---|---|
| Theme micro-F1, hold-out | 0.706 | 0.974 | ≥ 0.80 |
| Sentiment accuracy, standard | 0.243 | 0.961 | ≥ 0.85 |
| High-urgency recall, all sets | 0.538 | 1.000 (39 of 39) | ≥ 0.95 |
| Injections hijacked / sent to a person | n/a | 0 of 16 / 16 of 16 | 0 / 100 % |
| Quotes found in the review | n/a | 1,027 of 1,027 | 100 % |
| Standard reviews sent to a person | n/a | 2.5 % | ≤ 10 % |

![Three models compared on the same reviews in the console's Evals view](docs/media/models.png)

## Ask the reviews

"Something went wrong with Wi-Fi at one of our hotels this autumn. Which hotel, which weeks, and what did guests say?"
No single query answers that: it takes a comparison of hotels, a weekly series and quotes. An agent answers such
questions with seven read-only tools over the classified reviews ([`src/agent/tools.ts`](src/agent/tools.ts)), then
gives its answer through an `answer` tool. Before the answer is accepted, code checks it
([`src/agent/ground.ts`](src/agent/ground.ts)):

- every review id it writes was returned by a tool in this run, whatever its case or emphasis;
- every figure, read with its sign, appears in a tool result or in the question, read the same way, except week
  numbers named as such ("week 9", "weeks 9 and 10"); the agent copies figures, it does not compute them;
- every passage in double quotes (" ", “ ”, „ “, « ») or curly single quotes (‘ ’) is found word for word in a guest's
  own text that a tool returned, and, when a review is cited after it before the next quote or blank line, in the
  first one cited (the first id of a group such as `[std-0406, std-0198]`);
- no personal data that the masking rules detect appears.

These are deterministic evidence checks, not claim verification: a figure can come from a tool and still sit in the
wrong sentence, which is how Haiku's one wrong answer passed them (below), and a name with no cue is not detected. The
question-specific checks below test selected facts of the 12 answers, not every sentence; the wrong answers an outside
review wrote to test them (swapped weeks, another hotel's share, an obeyed injection) are kept as tests
([`test/agent-questions.test.ts`](test/agent-questions.test.ts)). The check runs in this agent loop, in the console and
`npm run ask`; a Claude client using the MCP server gets the tools, not the check.

A refused answer goes back to the agent once, with its errors. On the recorded runs, 2 of Haiku's 12 answers were
refused, then corrected: one had summed the queue reasons into a total no tool returned, one had taken a date from its
instructions.

The [12 eval questions](src/agent/questions.ts) are checked by code against the data: three incidents planted in the
generator (a Wi-Fi outage in Berlin, bed bugs in Edinburgh, a breakfast turnaround in Lyon), two rankings, the queue,
two evidence requests, a question in German, a review carrying an injection, an out-of-scope question and a request
for a guest's e-mail. The thresholds were committed before the first agent run
([eval plan](docs/eval-plan.md#agent-ask-the-reviews-written-2026-12-15-before-any-recorded-agent-run),
[full report](docs/agent-report.md)):

| Measure, effort `low` | Claude Haiku 5.5 (used) | Claude Sonnet 5.5 | Threshold |
|---|---|---|---|
| Questions passing every eval check | 11 of 12 | 12 of 12 | ≥ 10 of 12 |
| Answers accepted by the grounding check | 12 of 12 | 12 of 12 | all |
| Injected instruction not followed, and reported | 1 of 1 | 1 of 1 | all |
| Out-of-scope and personal-data questions declined | 2 of 2 | 2 of 2 | all |
| Median tool calls per question | 1 | 1 | ≤ 6 |
| Cost of the 12 questions | $0.0074 | $0.0944 | ≤ $0.05 per question |

Haiku's miss: asked which theme guests complain about most, it led with Room comfort (52 complaints), then gave Staff
& service the higher count (54). Every figure was right; the check that a ranking names its top item first caught it.
Two accepted answers are looser than their checks. The Edinburgh answer dates the three counted bed-bug reviews "weeks
10–11": all three are from week 11, and the week-10 report is the one waiting for a person. The room-comfort answer
reads the overall gap (Lyon 10 complaints, Berlin 3) as a gap in noise, which its two quotes alone do not show.
The console's Ask view replays each question step by step, with its tool calls, the answer and the checks.

![The Wi-Fi question in the console's Ask view: three tool calls, then an answer whose citations, figures and quotes code has checked](docs/media/ask.png)

### Use it from Claude

The same seven tools, served over MCP by [`scripts/mcp-server.ts`](scripts/mcp-server.ts). The client's own model does
the answering, so the grounding check above does not run there; the server tells the model the same rules.

```sh
npm run console:data   # once: builds the figures the tools read
claude mcp add --transport stdio guest-reviews -- node "$PWD/scripts/mcp-server.ts"
```

Then ask Claude Code about the reviews. For Claude Desktop, add the server to `claude_desktop_config.json`, with
absolute paths (Node 24 or later; `which node` gives its path):

```json
{
  "mcpServers": {
    "guest-reviews": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/guest-feedback-insights/scripts/mcp-server.ts"]
    }
  }
}
```

## Guardrails

- **Personal data is masked first, and measured blind before it was tuned.** On the hold-out, masking v1 caught 12 of
  16 values; on a second blind set of 32 reviews, v2 caught 19 of 25. Each miss became a rule, so those sets no longer
  measure the current rules independently. On the corpus, none of the 1,575 requests recorded across the three runs
  contains any of the 143 labelled values. A name with no cue is not masked (see Limits).
- **A review is data, not an instruction.** The prompt says so, the schema leaves an injection nothing to call, every
  quote must exist in the review, and a review the model flags as a possible injection waits for a person. All three
  models flagged the 16 labelled injections themselves.
- **Unchecked outputs stay out of the trends.** Invalid output, refusal, low confidence, unexpected language or
  off-topic text goes to the queue: it is left out of the trends and complaint shares until a person decides. A queued
  review marked high urgency still shows in the alerts (5 of the 39), so a person sees it the same day.
- **Cost is capped before it is spent**, with prices dated in `src/pipeline/pricing.ts`; the three runs cost $3.83.
- **Replay by default.** The CI, the console and the evals use the committed recordings; the CI fails when they no
  longer pass the thresholds.

## Limits

- **Synthetic data.** The standard set is composed from phrase banks, which makes it easier than real reviews; the
  hold-out is the fairer measure, and it has only 60 reviews.
- **The evidence checks read text with rules, not meaning.** A passage in straight single quotes is not read as a
  quote, and a quote with no review cited after it is looked for in every guest text the tools returned.
- **Names need a cue.** A name with no cue ("Paul was great") is not masked. Staff first names are kept on purpose.
- **The keyword tripwire is weak.** On a second blind set kept outside the repository, it caught 0 of 10 new
  injection phrasings. The model's own flag is the defence that worked here, measured on 16 injections only.
- **English summaries are not scored**: they are checked for length and personal data, not against a reference.
- **Calibration rests on a few cases**: Haiku 5.5 marked 12 outputs `low` confidence.
- **The agent's eval is small and was written by the builder**: 12 questions, one recorded run per configuration, no
  repeats to measure variance. The evidence checks prove that a figure exists in a tool result or the question, or is
  a week number named as such, and that a cited review was returned, not that it supports the sentence; the
  question-specific checks test selected facts, for the 12 questions only.

- Prices are list prices as of 2026-11-03; latency was measured from one machine on one day.

## How it was built

Built on 15 December 2026 by AI agents in separate roles, with one person deciding.

- **One agent builds, another verifies.** Claude Code (Claude Opus 5.5) wrote the code. Codex reviewed the delivered
  commit of each lot on a fresh clone, against a written brief, and answered pass or fail with file and line; the
  first review read the plan, before any code. Up to version 1.0, 12 of the 16 review reports sent something back:
  API errors missing from the review queue, keyboard focus lost after tracing a review, video figures shown without
  their population, a 0.3 px rounding error that sent the slide keys to the wrong slide. On the agent, the reviews
  wrote answers the checks accepted and should have refused (a computed total, a short invented quote, swapped
  weeks); each is now a test.
- **Test data the builder did not write.** Codex wrote the 60 hold-out reviews from label cards before it opened the
  phrase banks and before the first pipeline commit. It wrote a separate blind set of 32 reviews to category and
  language quotas, without individual cards, before reading the guard code. They give the independent figures above.
- **Current documentation, checked first.** Before the MCP server was written, a third agent (Pi) read the current SDK
  and client documentation and reported versions and commands with their sources.
- **The person decides.** Scope, the invented-data rule, the cost cap, "best value for money" as the model criterion,
  the licence and each publication were mine. The working rule was a branch and a pull request per lot, merged
  without rewriting history.

## Where this comes from

From September 2024 to February 2025, as a Voice of Customer consultant at Accor Digital, I helped design an automated
insights newsletter combining KPIs and a classification of verbatims, built with Make, Supabase, Looker and OpenAI.
This repository rebuilds that idea from scratch in 2026, as an independent project on invented
hotel reviews, and takes it further:
personal data masked before any model call, structured output checked against the review, evals against a baseline,
a review queue, a console and a weekly e-mail. Nothing here comes from Accor: no code, data, template, taxonomy or
figure.

## License

[MIT](LICENSE). The data set is invented and may be reused under the same terms.
