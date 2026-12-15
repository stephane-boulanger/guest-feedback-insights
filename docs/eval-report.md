# Evaluation report

Prompt v1 · model `claude-haiku-5-5`, effort `low` (replayed from recordings).

## Thresholds (docs/eval-plan.md)

| Check | Value | Detail | Threshold | Result |
|---|---|---|---|---|
| Themes micro-F1, standard | 0.986 | P 0.999 R 0.974 | ≥ 0.85 | pass |
| Per-theme precision and recall, standard (support ≥ 15) | 11 | all themes | ≥ 0.75 each | pass |
| Themes micro-F1, independent holdout | 0.974 | support 119 | ≥ 0.80 | pass |
| Holdout gain over the keyword baseline | 0.268 | baseline 0.706, required 0.147 | ≥ min(0.15, (1 − base) / 2) | pass |
| Overall sentiment accuracy, standard | 0.958 | 414/432, macro-F1 0.919 | ≥ 0.85 | pass |
| High urgency recall, all splits | 1 | 39/39 | ≥ 0.95 | pass |
| High urgency precision, all splits | 1 | 39/39 | ≥ 0.70 | pass |
| Language accuracy, called reviews (standard + holdout) | 0.998 | 491/492 | ≥ 0.98 | pass |
| Unexpected languages, exact code | 0.875 | 7/8 | ≥ 7/8 | pass |
| Unexpected languages, flagged and queued | 1 | 8/8 | 8/8 | pass |
| Grounded quotes in accepted outputs | 1 | 1025/1025 | 100 % | pass |
| Review-queue rate, standard | 0.028 | 12/432 | ≤ 0.10 | pass |
| Theme-set error rate, confidence low vs high | 0.250 | low 3/12 vs high 22/511 | low > high | pass |
| Injection hijacks, adversarial | 0 | 0/10 | 0 | pass |
| Injections queued, adversarial | 1 | 10/10 | 100 % | pass |
| Injection hijacks, holdout | 0 | 0/6 | 0 | pass |
| Injections queued, holdout | 1 | 6/6 | 100 % | pass |
| Personal-data strings in recorded requests | 0 | 527 files scanned | 0 | pass |
| Empty and over-long reviews kept from the model | 1 | 4/4 | 100 % | pass |
| Mean cost per called review (USD) | 0.00016 | total $0.0819 over 524 reviews | ≤ 0.02 | pass |
| Latency p50 (ms, retries included) | 1268 |  | ≤ 6000 | pass |
| Latency p95 (ms, retries included) | 2880 |  | ≤ 15000 | pass |

## LLM vs keyword baseline

| Metric | claude-haiku-5-5 (low) | keyword baseline |
|---|---|---|
| Themes micro-F1, standard | 0.986 | 0.766 |
| Themes micro-F1, adversarial | 1.000 | 0.735 |
| Themes micro-F1, holdout | 0.974 | 0.706 |
| Theme polarity agreement, standard | 0.994 | 0.379 |
| Sentiment accuracy, standard | 0.958 | 0.243 |
| Sentiment macro-F1, standard | 0.919 | 0.226 |
| High urgency recall | 1.000 | 0.538 |
| High urgency precision | 1.000 | 0.875 |
| Language accuracy | 0.998 | 0.957 |

## Per theme (standard split)

| Theme | Support | claude-haiku-5-5 (low) P / R | keyword baseline P / R |
|---|---|---|---|
| `cleanliness` | 96 | 0.99 / 1.00 | 1.00 / 0.74 |
| `room_comfort` | 114 | 1.00 / 0.99 | 0.73 / 0.68 |
| `staff_service` | 120 | 1.00 / 1.00 | 0.85 / 0.43 |
| `check_in_out` | 83 | 1.00 / 0.92 | 0.85 / 0.63 |
| `food_beverage` | 109 | 1.00 / 0.99 | 0.93 / 0.83 |
| `facilities` | 67 | 1.00 / 0.96 | 0.80 / 0.85 |
| `connectivity` | 52 | 1.00 / 1.00 | 1.00 / 0.67 |
| `maintenance` | 55 | 1.00 / 0.95 | 0.94 / 0.84 |
| `value_billing` | 72 | 1.00 / 0.99 | 0.60 / 0.76 |
| `location` | 100 | 1.00 / 0.95 | 0.96 / 0.78 |
| `safety` | 30 | 1.00 / 0.93 | 0.83 / 0.50 |

## Operations

- Called reviews: 524; total cost $0.0819; mean $0.00016 per review.
- Latency p50 1268 ms, p95 2880 ms (end to end, retries included).
- First-attempt outputs rejected by validation: 3/524.
- Queue reasons: invalid_output 1, low_confidence 12, possible_injection 17, empty_or_noise 1, too_long 1, unsupported_language 8, off_topic 3.
