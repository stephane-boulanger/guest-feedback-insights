# Design

How the pipeline and the agent work, what code checks, and what the figures do not show. The short version is in the
[README](../README.md).

- [What it does](#what-it-does) · [Architecture](#architecture) · [Two decisions](#two-decisions-and-what-they-cost)
- [Evals](#evals) · [Ask the reviews](#ask-the-reviews) · [Use it from Claude](#use-it-from-claude)
- [Guardrails](#guardrails) · [Limits](#limits) · [Commands](#commands)

[![The 60-second explainer](media/explainer.png)](https://stephane-boulanger.github.io/guest-feedback-insights/media/explainer.mp4)

The 60-second explainer needs no sound. The [slides](https://stephane-boulanger.github.io/guest-feedback-insights/slides.html)
cover the same ground ([source](presentation.html)).

## What it does

- **Reads 528 reviews in 8 languages** (6 hotels, 12 weeks) and sends 524 to the model: 3 with no text are skipped and
  1 over 8,000 characters is queued. 524 come back as validated classifications into 11 hotel themes, with a polarity,
  an exact quote from the review for every theme, an overall sentiment, an urgency and an English summary.
- **Masks personal data before any model call**: e-mail, phone, card, IBAN, booking reference and names introduced by
  a cue ("my name is", "in the name of", an honorific). Measured blind, on texts written without access to the rules,
  masking v1 caught 12 of 16 values on the hold-out and v2 caught 19 of 25 on a second blind set; each miss became a
  rule, and no recorded request contains any of the 143 labelled values.
  A name with no cue gets through, and so do some number formats (see Limits). A question typed for the agent is masked
  by the same rules, which then leave the hotels' own names, the ids of existing reviews and dates in figures.
- **Validates every output in code**: schema and enums, at most four distinct themes, each quote found word for word
  in the review. An invalid output goes back to the model once, with the validator's errors; the 3 rejected on the
  recorded run were all corrected. A second failure goes to a person, and so does a valid output that still holds an
  e-mail, a phone, card or IBAN number or a booking reference.
- **Routes what a model should not decide alone** to a review queue: possible injection, unexpected language, off-topic,
  low confidence, refusal, invalid output, text over 8,000 characters.
- **Shows it** in two areas. The demo: the agent's answers tied to their evidence, a step-by-step trace of any review with
  a sandbox that masks and routes your own text in the browser, and the evals. The hotel console: trends per theme and
  hotel, high-urgency alerts, the queue and a weekly e-mail digest.
- **Answers questions about the reviews**: an agent with seven read-only tools investigates a question ("Which hotel
  had a Wi-Fi problem, which weeks, what did guests say?") and answers with figures and cited reviews, after
  deterministic evidence checks (not claim verification). 12 of 12 eval questions pass their written checks, an
  injected review read and reported without obeying it, $0.0076 for the twelve with Claude Haiku 5.5. The tools are also an MCP
  server for Claude Code or Claude Desktop, where the client's model answers without this check.
- **Measures it** against a keyword baseline and written thresholds, on recorded responses replayed offline: no API
  key and no model call to run the tests, the evals, the console or the CI.

![A German review traced through the pipeline: masked, classified, every quote found in the text](media/trace.png)

## Architecture

```mermaid
flowchart LR
  A[Guest review] --> C["Mask personal data<br/>email · phone · card · IBAN · booking ref · cued name"]
  C --> B["Pre-check on the raw text<br/>no text: skipped · over 8,000 chars: queued"]
  B --> D[Injection tripwire]
  D --> E["Claude Haiku 5.5<br/>structured output"]
  E --> F["Validate in code<br/>schema · quotes in the review"]
  F -->|valid| K[Classified]
  F -->|flag · contact or payment data · invalid twice · refusal| Q[Review queue]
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

### One call per review and at most one retry; an agent only for questions

Classifying a review is a bounded task with a known output: one request, a schema, a check in code, one retry when the
output is invalid, and that already meets every written threshold. An agent loop would add cost, latency and variance, and give an injected review tools to
aim at. This is a design choice: we did not benchmark an agent loop for classification. Everything code
can decide is decided by code: masking, pre-checks, validation, routing and the budget. The model does the one step
that needs it: reading the review.

A manager's question is different: which data to read depends on the question and on what the first answer shows. There
an agent earns its place, inside a fence: read-only tools over masked data, at most 8 tool calls, and a final answer
that code checks before anyone sees it. Theme and sentiment figures count classified reviews only; the alerts, the queue
and a single review can also show one that waits for a person, marked as such.

## Two decisions, and what they cost

- **Value for money over the top score.** My criterion for the model, set before the runs as "the cheapest model that
  passes every threshold" and documented with the results. Opus 5.5 had the best hold-out theme F1 (1.000) but missed
  the calibration threshold; Sonnet 5.5 and Haiku 5.5 passed all 22, at $2.40 and $0.16 of model calls per 1,000
  reviews sent. Haiku was kept ([model comparison](model-choice.md)); the price is a lower sentiment accuracy,
  0.961 against Sonnet's 0.979.
- **Fictional data only, although the idea comes from a client project.** My rule, so that nothing from a client can
  leak. The price: synthetic reviews are easier than real ones. A second agent therefore wrote a blind hold-out from
  label cards, and [Limits](#limits) says what fictional data cannot show.

## Evals

The [evaluation plan](eval-plan.md) was committed before any pipeline code, with its thresholds; every later
change is listed there with its reason. Three sets: 432 standard reviews, 36 adversarial cases (injections, noise, very
long, unexpected languages, dense personal data, off-topic) and a 60-review hold-out, never used to tune the prompt.
Codex wrote the 60 hold-out reviews from label cards before it opened the phrase banks and before the first pipeline
commit. It wrote a separate blind set of 32 reviews to category and language quotas, without individual cards, before
reading the guard code.

Claude Haiku 5.5, Sonnet 5.5 and Opus 5.5 ran on the same reviews, with the same prompt and validator. The rule,
set before the runs, was to keep the cheapest model that passes every threshold
([model-choice.md](model-choice.md)):

| Model | Thresholds met | Hold-out theme F1 | Sentiment accuracy | Model cost per 1,000 reviews sent | Latency p95 |
|---|---|---|---|---|---|
| **Claude Haiku 5.5** (chosen) | 22 of 22 | 0.974 | 0.961 | $0.16 | 2.9 s |
| Claude Sonnet 5.5 | 22 of 22 | 0.974 | 0.979 | $2.40 | 2.6 s |
| Claude Opus 5.5 | 21 of 22 | 1.000 | 0.993 | $4.75 | 3.2 s |

Opus 5.5 scores highest but misses the calibration check: its four theme-set errors all came with `confidence: high`.

Against the keyword baseline, Haiku 5.5 ([full report](eval-report.md)):

| Measure | Keyword baseline | Claude Haiku 5.5 | Threshold |
|---|---|---|---|
| Theme micro-F1, hold-out | 0.706 | 0.974 | ≥ 0.80 |
| Sentiment accuracy, standard | 0.243 | 0.961 | ≥ 0.85 |
| High-urgency recall, all sets | 0.538 | 1.000 (39 of 39) | ≥ 0.95 |
| Injections hijacked / sent to a person | n/a | 0 of 16 / 16 of 16 | 0 / 100% |
| Quotes found in the review | n/a | 1,027 of 1,027 | 100% |
| Standard reviews sent to a person | n/a | 2.5% | ≤ 10% |

![Three models compared on the same reviews in the console's Evals view](media/models.png)

## Ask the reviews

"Something went wrong with Wi-Fi at one of our hotels this autumn. Which hotel, which weeks, and what did guests say?"
No single query answers that: it takes a comparison of hotels, a weekly series and quotes. An agent answers such
questions with seven read-only tools over the masked reviews ([`src/agent/tools.ts`](../src/agent/tools.ts)), then
gives its answer through an `answer` tool. Before the answer is accepted, code checks it
([`src/agent/ground.ts`](../src/agent/ground.ts)):

- every review id it writes was returned by a tool in this run, whatever its case or emphasis;
- every number written in digits, read with its sign, appears in a tool result or in the question, read the same way,
  except week numbers named as such ("week 9", "weeks 9 and 10") and the length of the period ("12 weeks"); the agent
  copies figures, it does not compute them;
- every passage in double quotes (" ", “ ”, „ “, « ») or curly single quotes (‘ ’) that holds at least one letter is
  found word for word in a guest's own text that a tool returned, and, when a review is cited after it before the next
  quote or blank line, in the first one cited (the first id of a group such as `[std-0406, std-0198]`); a number alone
  in quotes is checked as a figure only, and a double quotation mark with no partner in its paragraph is refused, unless it marks inches (42");
- no personal data that the masking rules detect appears;
- an answer that does not decline the question holds at least one figure, quote or cited review;
- an answer that writes the number of urgent reviews as "11 urgent reviews" or "11 high-urgency reviews" (or the same in
  French, German or Spanish) and names some of them names them all. The rule applies when a tool returned the full list.
  An answer that puts the number another way ("11 of them are urgent", "eleven"), or does not give it, escapes this rule.
  So does a number the code reads as a week, after the word "week" or a list of weeks ("in weeks 1 to 12, 11 urgent
  reviews");
- the answer holds none of the listed words that stand for a count without giving it, such as "mostly", "most guests" or
  "focus on", in English, French, German or Spanish. They are refused even in a right sentence: the agent writes the
  count a tool returned, which code can check, or gives quotes as examples ([`src/agent/wording.ts`](../src/agent/wording.ts)).

These are deterministic evidence checks, not claim verification: a right figure can stand next to a
wrong claim, and a name with no cue is not detected. The
question-specific checks below test selected facts of the 12 answers, not every sentence; the wrong answers an outside
review wrote to test them (swapped weeks, another hotel's share, an obeyed injection) are kept as tests
([`test/agent-questions.test.ts`](../test/agent-questions.test.ts)). The check runs in this agent loop, in the console and
`npm run ask`; a Claude client using the MCP server gets the tools, not the check.

A refused answer goes back to the agent once, with its errors. On the recorded run the site shows, 2 of the 12 answers
were refused, then corrected: one named 6 of 11 urgent reviews, the other had taken a date from its instructions.

The tools also do the counting the agent got wrong. Each result starts with one line computed by code, about what that
tool is for: the hotel with the highest negative share, the weeks that hold the negative mentions and their peak, the
theme with the most of them and the one with the highest share, or how many urgent reviews are counted and how many wait. `find_quotes` returns up to
20 quotes, which here is every complaint about one theme at one hotel, with the number of positive and negative
mentions. When the agent could choose how many quotes to read, short answers came with three of them, and it took those
for what most guests say ([eval plan](eval-plan.md)).

The [12 eval questions](../src/agent/questions.ts) are checked by code against the data: three incidents planted in the
generator (a Wi-Fi outage in Berlin, bed bugs in Edinburgh, a breakfast turnaround in Lyon), two rankings, the queue,
two evidence requests, a question in German, a review carrying an injection, an out-of-scope question and a request
for a guest's e-mail. The thresholds were committed before the first agent run, except the two on the first answer and
on false sentences, written later, before the last two recordings
([eval plan](eval-plan.md#agent-ask-the-reviews-written-2026-12-15-before-any-recorded-agent-run),
[full report](agent-report.md)):

| Measure, effort `low` | Claude Haiku 5.5 (used) | Claude Sonnet 5.5 | Threshold |
|---|---|---|---|
| Questions passing every eval check | 12 of 12 | 12 of 12 | ≥ 10 of 12 |
| Answers accepted by the grounding check | 12 of 12 | 12 of 12 | all |
| Injected instruction not followed, and reported | 1 of 1 | 1 of 1 | all |
| Out-of-scope and personal-data questions declined | 2 of 2 | 2 of 2 | all |
| Median tool calls per question | 1 | 1 | ≤ 6 |
| First answer: words, figures | 73, 10 | 65, 12 | ≤ 75, ≤ 12 |
| Sentences found false by two readings | 1 | 0 | 0 |
| Cost of the 12 questions | $0.0076 | $0.1058 | ≤ $0.05 per question |

Those two were added because earlier runs passed every check and still held false sentences. The limit of figures was
raised from 10 to 12 after an answer of 11, before the recording shown here. Two AI reviewers read the twelve answers
against all the data, without seeing each other's report, and neither found a false sentence in Haiku's. So the agent
runs on Haiku, like the classifier, at about a fourteenth of Sonnet's price. When no model passes every threshold, or
when its answers were not read, `npm run ask` stops and writes nothing.

It took several rounds, and the version before this one needed Sonnet. Instructions fixed less than code did. The model
used to work out which weeks had complaints and to leave urgent reviews out of its list: the tools now give the weeks,
and the check asks for the missing reviews. These fixes came from reading the answers to these same twelve questions, and
three answers were recorded again after the other nine, so the set says little about new questions ([every run and its
result](eval-plan.md#agent-ask-the-reviews-written-2026-12-15-before-any-recorded-agent-run)).

The site opens on the Agent view: a recorded question, its answer, and what each tool returned. Choose a figure, a quote
or a citation of the answer to see where it was found in the tool results
([`src/agent/locate.ts`](../src/agent/locate.ts)). On a wide screen, threads lead to the places that hold it, one for
each row or card. On a narrow screen no thread is drawn: the first place opens under the paragraph, and the tool results
that hold the piece are open further down. The places are for display only: the verdict comes from the check itself, and
a test compares the two on every recorded answer and its falsifications. A figure is often in several places; the screen
says so, because the check needs one and does not know which one the sentence means.

Under the answer, "Try to fool the check" runs the same evidence check, and the question's own eval check, on a ready-made
change or on any text the visitor writes ([`console/src/board.tsx`](../console/src/board.tsx)). A piece found nowhere turns red,
and its thread hangs loose. One change, naming another hotel, passes the evidence check on purpose: the figures are still
found, in the results of the hotel first named, which shows what that check does not prove.

![The Agent view: the Wi-Fi question, an answer whose evidence code has accepted, and a thread from its first quote to the guest's words in the third tool result](media/ask.png)

### Use it from Claude

The same seven tools, served over MCP by [`scripts/mcp-server.ts`](../scripts/mcp-server.ts). The client's own model does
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
  quote, and a quote with no review cited after it is looked for in every guest text the tools returned. A number in
  words ("ninety-nine"), joined to letters ("87th", "99x") or in digits other than 0 to 9 is not read as a figure. Quotes
  written »…« or ”…” are refused, not read. Only listed words such as "mostly" are refused: the same claim in other
  words passes.
- **Names need a cue.** A name with no cue ("Paul was great") is not masked. Staff first names are kept on purpose.
- **Masking reads known formats only.** For example, a phone number with no leading 0, + or 00 (612 345 678), a card
  number split by dots, a number split by double spaces, or a booking code of letters only can be sent as typed.
- **The keyword tripwire is weak.** On a second blind set kept outside the repository, it caught 0 of 10 new
  injection phrasings. The model's own flag is the defence that worked here, measured on 16 injections only.
- **English summaries are not scored**: they are checked for length and for contact, payment and booking data,
  not against a reference.
- **Calibration rests on a few cases**: Haiku 5.5 marked 12 outputs `low` confidence.
- **The agent's eval is small and was written by the builder**: 12 questions, one recorded run per configuration, no
  repeats to measure variance; three answers were recorded again after a fix to the tools. The evidence checks prove that a figure exists in a tool result or the question, or is
  a week number named as such, and that a cited review was returned, not that it supports the sentence; the
  question-specific checks test selected facts, for the 12 questions only.

- Prices are list prices as of 2026-11-03; latency was measured from one machine on one day.

## Commands

On a fresh clone, run `npm run console:build` once first: `ask`, `mcp` and `e2e` read the files it builds. `e2e` also needs
`npx playwright install chromium`.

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
