// The weekly digest as e-mail HTML: tables, inline styles, no script, no external asset, readable without images.

import {
  alerts,
  awaitingReview,
  formatDay,
  inScope,
  type InsightReview,
  type Insights,
  kpis,
  movers,
  previousWeeks,
  QUEUE_REASON_LABELS,
  queueReasonCounts,
  representativeVoices,
  suggestedActions,
} from "../insights/aggregate.ts";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const INK = "#191919";
const MUTED = "#5c5c5c";
const LINE = "#e7e7e7";
const PAGE = "#f4f4f4";
const CRITICAL = "#b42318";

const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : "±"}${Math.abs(v).toFixed(1)}`;

function section(title: string, body: string): string {
  return `<tr><td style="padding:24px 20px 0 20px;">
<h2 style="margin:0 0 12px 0;font-size:16px;line-height:22px;color:${INK};">${esc(title)}</h2>${body}</td></tr>`;
}

function quoteOf(r: InsightReview): string {
  const negative = r.themes.find((t) => t.polarity === "negative") ?? r.themes[0];
  return negative?.quote ?? r.text.slice(0, 160);
}

export function renderDigest(insights: Insights, week: number): string {
  const hotelName = new Map(insights.hotels.map((h) => [h.id, h.name]));
  const themeLabel = new Map(insights.themes.map((t) => [t.id, t.label]));
  const thisWeek = insights.reviews.filter((r) => inScope(r, { hotel: "all", fromWeek: week, toWeek: week }));
  const previous = insights.reviews.filter((r) => inScope(r, { hotel: "all", fromWeek: Math.max(1, week - 4), toWeek: week - 1 }));
  const k = kpis(thisWeek);
  const before = week > 1 ? kpis(previous).negativeShare : null;
  const start = insights.period.week_starts[week - 1] ?? insights.period.start;
  const range = `${formatDay(start)} to ${formatDay(addDaysIso(start, 6))}`;

  const delta =
    k.negativeShare !== null && before !== null
      ? `${signed((k.negativeShare - before) * 100)} pts vs ${previousWeeks(Math.min(4, week - 1))}`
      : "no earlier week to compare";

  const figures = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
${[
    [
      ["Reviews analysed", String(k.analysed)],
      ["With a complaint", pct(k.negativeShare)],
    ],
    [
      ["High-urgency alerts", String(k.alerts)],
      ["Waiting for review", String(k.queued)],
    ],
  ]
    .map(
      (row) =>
        `<tr>${row
          .map(
            ([label, value]) => `<td style="padding:10px 12px;border:1px solid ${LINE};width:50%;vertical-align:top;">
<div style="font-size:12px;line-height:16px;color:${MUTED};">${esc(label!)}</div>
<div style="font-size:22px;line-height:28px;font-weight:600;color:${INK};">${esc(value!)}</div></td>`,
          )
          .join("")}</tr>`,
    )
    .join("")}</table>
<p style="margin:8px 0 0 0;font-size:13px;line-height:18px;color:${MUTED};">Share of analysed reviews with a complaint: ${esc(delta)}.</p>`;

  const urgent = alerts(thisWeek);
  const alertRows =
    urgent.length === 0
      ? `<p style="margin:0;font-size:14px;line-height:20px;color:${MUTED};">No high-urgency review this week.</p>`
      : urgent
          .map(
            (r) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 10px 0;">
<tr><td style="border-left:3px solid ${CRITICAL};padding:4px 0 4px 12px;">
<div style="font-size:12px;line-height:16px;color:${CRITICAL};font-weight:600;">&#9888; High urgency${awaitingReview(r) ? " · in review" : ""}</div>
<div style="font-size:14px;line-height:20px;color:${INK};font-weight:600;">${esc(hotelName.get(r.hotel_id) ?? r.hotel_id)} · ${esc(formatDay(r.date))}</div>
<div style="font-size:14px;line-height:20px;color:${INK};">${esc(r.summary || r.themes.map((t) => themeLabel.get(t.theme)).join(", "))}</div>
<div style="font-size:13px;line-height:18px;color:${MUTED};font-style:italic;">“${esc(quoteOf(r))}”</div>
</td></tr></table>`,
          )
          .join("");

  // The reference is the mean of the weeks before, up to four: none in the first week, so no rise to report.
  const earlier = Math.min(4, week - 1);
  const rising = earlier === 0 ? [] : movers(insights.reviews, insights.themes.map((t) => t.id), week).filter((m) => m.change >= 1).slice(0, 3);
  const referenceHead = earlier === 1 ? "Previous week" : `Weekly average, previous ${earlier} weeks`;
  const moverRows =
    earlier === 0
      ? `<p style="margin:0;font-size:14px;line-height:20px;color:${MUTED};">First week of the period: no earlier week to compare with.</p>`
      : rising.length === 0
      ? `<p style="margin:0;font-size:14px;line-height:20px;color:${MUTED};">No theme rose by one complaint or more against ${previousWeeks(earlier)}.</p>`
      : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
<tr><th align="left" style="font-size:12px;color:${MUTED};font-weight:600;padding:6px 0;border-bottom:1px solid ${LINE};">Theme</th>
<th align="right" style="font-size:12px;color:${MUTED};font-weight:600;padding:6px 0;border-bottom:1px solid ${LINE};">This week</th>
<th align="right" style="font-size:12px;color:${MUTED};font-weight:600;padding:6px 0;border-bottom:1px solid ${LINE};">${referenceHead}</th></tr>
${rising
  .map(
    (m) => `<tr><td style="font-size:14px;color:${INK};padding:6px 0;border-bottom:1px solid ${LINE};">${esc(themeLabel.get(m.theme) ?? m.theme)}</td>
<td align="right" style="font-size:14px;color:${INK};padding:6px 0;border-bottom:1px solid ${LINE};">${m.thisWeek}</td>
<td align="right" style="font-size:14px;color:${MUTED};padding:6px 0;border-bottom:1px solid ${LINE};">${m.reference.toFixed(1)}</td></tr>`,
  )
  .join("")}</table>`;

  const themeIds = insights.themes.map((t) => t.id);
  const voices = representativeVoices(insights.reviews, themeIds, week)
    .map(
      (v) => `<p style="margin:0 0 10px 0;font-size:14px;line-height:20px;color:${INK};">“${esc(v.quote)}”<br>
<span style="font-size:13px;color:${MUTED};">${v.polarity === "negative" ? "Complaint" : "Praise"} · ${esc(themeLabel.get(v.theme) ?? v.theme)} · ${esc(hotelName.get(v.review.hotel_id) ?? v.review.hotel_id)}</span></p>`,
    )
    .join("");

  const actions = suggestedActions(insights.reviews, themeIds, week, (t) => themeLabel.get(t) ?? t, (id) => hotelName.get(id) ?? id);
  const actionRows =
    actions.length === 0
      ? `<p style="margin:0;font-size:14px;line-height:20px;color:${MUTED};">No action stands out this week.</p>`
      : actions
          .map(
            (a) => `<p style="margin:0 0 8px 0;font-size:14px;line-height:20px;color:${INK};"><span style="font-size:11px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${MUTED};border:1px solid ${LINE};padding:1px 6px;">Suggestion</span> ${esc(a)}</p>`,
          )
          .join("") +
        `<p style="margin:4px 0 0 0;font-size:12px;line-height:18px;color:${MUTED};">Simple rules on the figures above, not a model; the team decides.</p>`;

  const reasons = queueReasonCounts(thisWeek);
  const queueLine =
    reasons.length === 0
      ? "Nothing waiting for a person."
      : reasons.map(([q, n]) => `${QUEUE_REASON_LABELS[q] ?? q}: ${n}`).join(" · ");

  const source =
    insights.source.kind === "llm"
      ? `Classified by ${insights.source.model} (effort ${insights.source.effort}, prompt ${insights.source.prompt_version}).`
      : "Demo data from the keyword baseline: no model recordings yet.";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>${esc(insights.group)} guest feedback · week ${week}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE};font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">
<div style="display:none;max-height:0;overflow:hidden;">${esc(`${k.alerts} high-urgency alert${k.alerts === 1 ? "" : "s"}, ${pct(k.negativeShare)} of reviews with a complaint.`)}</div>
<div role="main">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAGE};">
<tr><td align="center" style="padding:24px 8px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid ${LINE};border-collapse:collapse;">
<tr><td style="padding:28px 20px 0 20px;">
<div style="font-size:12px;line-height:16px;color:${MUTED};letter-spacing:0.04em;text-transform:uppercase;">Weekly guest feedback digest</div>
<h1 style="margin:4px 0 0 0;font-size:22px;line-height:28px;color:${INK};">${esc(insights.group)} · week ${week}</h1>
<p style="margin:4px 0 0 0;font-size:14px;line-height:20px;color:${MUTED};">${esc(range)} · ${insights.hotels.length} hotels · trends and complaint shares from classified reviews only</p>
</td></tr>
${section("This week in numbers", figures)}
${section("Needs attention today", alertRows)}
${section("Rising complaints", moverRows)}
${voices ? section("Three reviews that sum up the week", voices) : ""}
${section("Suggested actions", actionRows)}
${section("Review queue", `<p style="margin:0;font-size:14px;line-height:20px;color:${INK};">${esc(queueLine)}</p>`)}
<tr><td style="padding:24px 20px 28px 20px;">
<p style="margin:0;font-size:12px;line-height:18px;color:${MUTED};border-top:1px solid ${LINE};padding-top:12px;">${esc(source)} Recognised personal data is masked before any model call. All reviews, hotels and guests are invented for this demo.</p>
</td></tr>
</table>
</td></tr>
</table>
</div>
</body>
</html>
`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
