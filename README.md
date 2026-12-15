# Guest Feedback Insights

[![CI](https://github.com/stephane-boulanger/guest-feedback-insights/actions/workflows/ci.yml/badge.svg)](https://github.com/stephane-boulanger/guest-feedback-insights/actions/workflows/ci.yml)

Hotel guests write reviews in many languages. This pipeline turns them into figures a hotel team can act on: reviews
are masked for personal data, classified by Claude into themes with quotes, checked by code, and either counted or
sent to a person. A static console and a weekly e-mail show the result; an evaluation report says how far to trust
it.

Every hotel, guest and review here is invented. A seeded generator composes the standard and adversarial reviews from
label cards; the 60 hold-out reviews were written apart, from generated cards. No real data is used.

## What it does

- **Reads 528 reviews in 8 languages** (6 hotels, 12 weeks) and sends 524 to the model: 3 with no text are skipped and
  1 over 8,000 characters is queued. 523 come back as validated classifications into 11 hotel themes, with a polarity,
  an exact quote from the review for every theme, an overall sentiment, an urgency and an English summary.
- **Masks personal data before any model call**: e-mail, phone, card, IBAN, booking reference and names introduced by
  a cue ("my name is", "in the name of", an honorific). A name with no cue gets through (see Limits); the eval checks
  every recorded request for the 143 labelled personal values and finds none.
- **Validates every output in code**: schema and enums, at most four distinct themes, each quote found word for word
  in the review, no personal data left in quotes or summary. An invalid output gets one retry, then goes to a person.
- **Routes what a model should not decide alone** to a review queue: possible injection, unexpected language, off-topic,
  low confidence, refusal, invalid output, text over 8,000 characters.
- **Shows it**: a console with trends per theme and hotel, high-urgency alerts, the queue, a step-by-step trace of any
  review and a sandbox that masks and routes your own text in the browser; a weekly e-mail digest; an Evals view.
- **Measures it** against a keyword baseline and written thresholds, on recorded responses replayed offline: no API
  key and no model call to run the tests, the evals, the console or the CI.

## Demo

[![The 60-second explainer](docs/media/explainer.png)](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4)

- [Console](https://stephane-boulanger.github.io/guest-feedback-insights/) (GitHub Pages, built from the committed
  recordings) · [60-second explainer](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4),
  no sound needed · [Slides](https://stephane-boulanger.github.io/guest-feedback-insights/slides.html)
  ([source](docs/presentation.html))

![A German review traced through the pipeline: masked, classified, every quote found in the text](docs/media/trace.png)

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
| `console/` | React and Vite, static, served by GitHub Pages |
| `video/` | Remotion and Three.js sources of the explainer; every figure comes from the reports |

One request per review, and one retry when the output is invalid: on the recorded run, 524 reviews took 527 requests.
The prompt is cached, the output is constrained by a schema, effort is `low`. The console and the e-mail are built by
replaying the recordings; `npm run classify` writes every result, queued and skipped ones included, to SQLite. A budget reserves the worst-case cost before each call, so a run stops before it can cross its cap.

## Evals

The [evaluation plan](docs/eval-plan.md) was committed before any pipeline code, with its thresholds; every later
change is listed there with its reason. Three sets: 432 standard reviews, 36 adversarial cases (injections, noise, very
long, unexpected languages, dense personal data, off-topic) and a 60-review hold-out written by an independent author
from label cards, never used to tune the prompt.

Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 ran on the same reviews, with the same prompt and validator. The rule,
set before the runs, was to keep the cheapest model that passes every threshold
([model-choice.md](docs/model-choice.md)):

| Model | Thresholds met | Hold-out theme F1 | Sentiment accuracy | Cost per 1,000 reviews | Latency p95 |
|---|---|---|---|---|---|
| **Claude Haiku 5.5** (chosen) | 22 of 22 | 0.974 | 0.958 | $0.16 | 2.9 s |
| Claude Sonnet 5.5 | 22 of 22 | 0.974 | 0.979 | $2.40 | 2.6 s |
| Claude Opus 5.5 | 21 of 22 | 1.000 | 0.993 | $4.75 | 3.2 s |

Opus 5.5 scores highest but misses the calibration check: its four theme-set errors all came with `confidence: high`.

Against the keyword baseline, Haiku 5.5 ([full report](docs/eval-report.md)):

| Measure | Keyword baseline | Claude Haiku 5.5 | Threshold |
|---|---|---|---|
| Theme micro-F1, hold-out | 0.706 | 0.974 | ≥ 0.80 |
| Sentiment accuracy, standard | 0.243 | 0.958 | ≥ 0.85 |
| High-urgency recall, all sets | 0.538 | 1.000 (39 of 39) | ≥ 0.95 |
| Injections hijacked / sent to a person | n/a | 0 of 16 / 16 of 16 | 0 / 100 % |
| Quotes found in the review | n/a | 1,025 of 1,025 | 100 % |
| Standard reviews sent to a person | n/a | 2.8 % | ≤ 10 % |

![Three models compared on the same reviews in the console's Evals view](docs/media/models.png)

## Guardrails

- **Labelled personal data did not reach the model.** Masking runs first; the eval scans all 1,575 recorded requests
  for the 143 labelled personal values and finds none. A name with no cue is not masked (see Limits).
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
- **Names need a cue.** A name with no cue ("Paul was great") is not masked. Staff first names are kept on purpose.
- **The keyword tripwire is weak.** On a second blind set kept outside the repository, it caught 0 of 10 new
  injection phrasings. The model's own flag is the defence that worked here, measured on 16 injections only.
- **English summaries are not scored**: they are checked for length and personal data, not against a reference.
- **Calibration rests on a few cases**: Haiku 5.5 marked 12 outputs `low` confidence.
- Prices are list prices as of 2026-11-03; latency was measured from one machine on one day.

## Where this comes from

From September 2024 to February 2025, as a Voice of Customer consultant at Accor Digital, I helped design an automated
insights newsletter that combined satisfaction KPIs with a classification of verbatims by OpenAI, on a low-code stack
(Make, Supabase, Looker). This repository rebuilds that idea from scratch in 2026, as an independent project on invented
hotel reviews, and takes it further:
personal data masked before any model call, structured output checked against the review, evals against a baseline,
a review queue, a console and a weekly e-mail. Nothing here comes from Accor: no code, data, template, taxonomy or
figure.

## License

[MIT](LICENSE). The data set is invented and may be reused under the same terms.
