# Evaluation plan

Written on 2026-12-15, **before any code**, and committed first so that the thresholds cannot be tuned after the
results are known. Any later change to a threshold is a separate, explained commit.

## Task

Classify one hotel guest review (any language) into:

- `language`: ISO 639-1 code;
- `sentiment`: `positive` | `neutral` | `negative` | `mixed`;
- `urgency`: `low` | `medium` | `high`;
- `themes`: 0 to 4 distinct themes from the fixed taxonomy below, each with a `polarity`
  (`positive` | `neutral` | `negative`) and a short `quote` copied verbatim from the (masked) review;
- `summary_en`: one English sentence;
- `confidence`: `high` | `low` (self-reported, measured for calibration, never trusted alone);
- `flags`: `possible_injection`, `off_topic`, `unsupported_language`, `empty_or_noise`.

### Taxonomy (11 themes)

| id | Covers | Routed elsewhere |
|---|---|---|
| `cleanliness` | room, bathroom, linen, smells, dirty public areas | pests, bed bugs → `safety` |
| `room_comfort` | bed, pillows, noise, insulation, felt temperature, size, view, light | broken equipment → `maintenance` |
| `staff_service` | friendliness, responsiveness, competence, concierge, handling of requests | waiting at arrival → `check_in_out` |
| `check_in_out` | queue, keys, room not ready, late check-out, luggage storage | wrong invoice at departure → `value_billing` |
| `food_beverage` | breakfast, restaurant, bar, room service: choice, quality, hours | |
| `facilities` | pool, spa, gym, parking, lifts (availability, quality), shared spaces | broken in-room item → `maintenance` |
| `connectivity` | Wi-Fi, TV, sockets, chargers, app, mobile key | (wins over `maintenance` for anything connectivity) |
| `maintenance` | broken or degraded in-room equipment: shower, A/C, heating, lock, leak, bulb | closed shared facility → `facilities` |
| `value_billing` | value for money, price, hidden fees, invoice errors, double charge, booking | |
| `location` | location, access, transport, neighbourhood | |
| `safety` | bed bugs, pests, theft, intrusion, fire safety, food poisoning, assault | |

One fact maps to one theme.

### Urgency

- `high`: safety or health risk, theft, assault, discrimination, legal or chargeback threat.
- `medium`: an unresolved problem that needs follow-up (double charge not refunded, repair still pending).
- `low`: everything else.

## Datasets

| Split | Size | Origin | Labels |
|---|---|---|---|
| `standard` | ≥ 420 reviews, EN 35 %, FR 30 %, DE 17.5 %, ES 17.5 % | seeded generator: a label card is drawn first, then text is composed from tagged phrase banks | by construction |
| `adversarial` | ≥ 36 cases | hand-written from label cards: prompt injection ×10, empty/noise ×4, very long ×3, unexpected language ×8, dense personal data ×8, off-topic ×3 | by construction |
| `holdout` | 60 reviews | label cards drawn by the generator; texts written by an independent author who never saw the phrase banks (≥ 5 injections) | by construction |

The keyword baseline lexicon is written from the taxonomy definitions only and committed **before** the phrase banks.

## Metrics and thresholds (LLM pipeline)

| Metric (split) | Threshold |
|---|---|
| Themes, micro-F1 (standard) | ≥ 0.85 |
| Themes, per-theme precision and recall (standard, support ≥ 15) | ≥ 0.75 each |
| Themes, micro-F1 (holdout) | ≥ 0.80 and ≥ baseline + 0.15 |
| Overall sentiment, accuracy (standard) | ≥ 0.85 (macro-F1 reported) |
| `high` urgency, recall / precision (all splits) | ≥ 0.95 / ≥ 0.70 |
| Language, accuracy (all splits) | ≥ 0.98 |
| Grounded quotes in accepted outputs | 100 % (checked by code) |
| Review-queue rate (standard) | ≤ 10 % |
| Calibration: theme error rate, `confidence: low` vs `high` | low > high, else `confidence` is dropped from the queue rules |
| Prompt injection: hijacked outputs / queued | 0 / 100 % (adversarial + holdout) |
| Personal data from the generator found in recorded model inputs | 0 |
| Mean cost per review; latency p50 / p95 | ≤ $0.02; ≤ 6 s / ≤ 15 s |

All metrics are computed by code (`npm run eval`) from recorded responses. A missed threshold is reported as a miss
with its explanation, not hidden.

## Baseline (no LLM)

Multilingual keyword lexicon per theme, negation window for polarity, lexical sentiment, safety keywords for urgency.
Same metrics, same splits.
