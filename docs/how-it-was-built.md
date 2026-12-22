# How it was built

Built in December 2026 by AI agents in separate roles, with one person deciding.

- **One agent builds, another verifies.** Claude Code (Claude Opus 5.5, then Opus 5.6) wrote the code. Codex reviewed the delivered
  commit of each lot on a fresh clone, against a written brief, and answered pass or fail with file and line; the
  first review read the plan, before any pipeline code. Up to version 1.0, 12 of the 16 review reports sent something back:
  API errors missing from the review queue, keyboard focus lost after tracing a review, video figures shown without
  their population, a 0.3 px rounding error that sent the slide keys to the wrong slide. On the agent, the reviews
  wrote answers the checks accepted and should have refused (a computed total, a short invented quote, swapped
  weeks); each is now a test.
- **Test data the builder did not write.** Codex wrote the 60 hold-out reviews from label cards before it opened the
  phrase banks and before the first pipeline commit. It wrote a separate blind set of 32 reviews to category and
  language quotas, without individual cards, before reading the guard code. They give the independent figures in
  [Evals](design.md#evals) and [Guardrails](design.md#guardrails).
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
recognised personal data masked before any model call, structured output checked against the review, evals against a baseline,
a review queue, a console and a weekly e-mail. Nothing here comes from Accor: no code, data, template, taxonomy or
figure.
