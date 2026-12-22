# Data

Everything here is **synthetic**: the hotel group (Corvane Hotels), its six hotels, the guests, their names,
e-mails, phone numbers, cards and booking references are fictional. Phone numbers use fiction or unassigned ranges,
cards are public test numbers, e-mail domains are reserved `example.*` domains.

| File | Content |
|---|---|
| `reviews.jsonl` | What the pipeline reads: `id`, `hotel_id`, `date`, `channel`, `rating`, `text`. No labels. |
| `labels.jsonl` | Ground truth, kept apart so it can never reach a prompt: language, sentiment, urgency, themes with polarity, the personal-data strings present in the text, adversarial kind and injection target. |
| `holdout/cards.json` | Label cards for the independent holdout. |
| `holdout/reviews.jsonl` | Holdout texts written from the cards by an independent author who never saw the phrase banks. |

Labels are known **by construction**: the generator (`src/data/generate.ts`, seed `20261215`) draws a label card,
then composes the text from phrase banks tagged by theme, polarity and urgency (`src/data/banks/*.json`). Adversarial
cases (`src/data/adversarial.ts`) were written card first, text second. No label comes from the model under test.

Regenerate with `npm run data:generate`; `npm run data:check` fails if the committed files drift from the generator.
