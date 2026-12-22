// Hand-made SVG charts: thin marks, recessive axes, a hover and focus tooltip, and a table view for every chart.

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ThemeBalance, WeekPoint } from "../../src/insights/aggregate.ts";
import type { ThemeId } from "../../src/taxonomy.ts";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

interface Tip {
  x: number;
  y: number;
  value: string;
  label: string;
}

/**
 * One tooltip per chart; values lead, labels follow. Decorative for assistive tech: marks carry their own names.
 * Centred on its mark, then pushed back inside the chart's width so it never leaves a narrow screen.
 */
function Tooltip({ tip, bound }: { tip: Tip | null; bound: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    const w = el.offsetWidth;
    el.style.left = `${Math.max(0, Math.min(tip.x - w / 2, bound - w))}px`;
  }, [tip, bound]);
  if (!tip) return null;
  return (
    <div ref={ref} className="tooltip" aria-hidden="true" style={{ left: tip.x, top: tip.y }}>
      <strong>{tip.value}</strong>
      <span>{tip.label}</span>
    </div>
  );
}

export function TableView({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="table-view">
      <summary>Show the data as a table</summary>
      <div className="table-scroll" role="region" aria-label={`${caption}, as a table`} tabIndex={0}>
        <table>
          <caption>{caption}</caption>
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} scope="col" className={i > 0 ? "num" : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row[0])}>
                {row.map((cell, i) =>
                  i === 0 ? (
                    <th key={i} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={i} className="num">
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const pct = (v: number | null) => (v === null ? "no review" : `${Math.round(v * 100)}%`);
const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / step) * step;
};

/** Columns: share of analysed reviews with a complaint, per week, with the period average as a reference line. */
export function WeeklyChart({ points, weekName }: { points: WeekPoint[]; weekName: (w: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const height = 240;
  const m = { top: 20, right: 12, bottom: 28, left: 40 };
  const plotW = Math.max(0, width - m.left - m.right);
  const plotH = height - m.top - m.bottom;
  const shares = points.map((p) => p.share ?? 0);
  const total = points.reduce((s, p) => s + p.analysed, 0);
  const average = total === 0 ? null : points.reduce((s, p) => s + p.negative, 0) / total;
  const yMax = Math.min(1, niceMax(Math.max(0.1, ...shares, average ?? 0) * 1.1));
  const y = (v: number) => m.top + plotH - (v / yMax) * plotH;
  const band = points.length === 0 ? 0 : plotW / points.length;
  const barW = Math.min(24, band * 0.6);
  const ticks = [0, yMax / 2, yMax];
  const peak = points.reduce<WeekPoint | null>((best, p) => (p.share !== null && (!best || p.share > (best.share ?? 0)) ? p : best), null);

  const show = (p: WeekPoint, x: number) =>
    setTip({ x: m.left + x + barW / 2, y: y(p.share ?? 0) - 8, value: pct(p.share), label: `${weekName(p.week)} · ${p.negative} of ${p.analysed} reviews` });

  return (
    <div className="chart" ref={ref}>
      {average !== null && (
        <p className="ref-key">
          <i aria-hidden="true" /> Period average {pct(average)}
        </p>
      )}
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-label="Share of reviews with a complaint, per week">
          {ticks.map((t) => (
            <g key={t} aria-hidden="true">
              <line className="grid" x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} />
              <text className="tick" x={m.left - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {Math.round(t * 100)}%
              </text>
            </g>
          ))}
          {points.map((p, i) => {
            const x = i * band + (band - barW) / 2;
            const top = y(p.share ?? 0);
            const h = Math.max(0, m.top + plotH - top);
            const label = `${weekName(p.week)}: ${pct(p.share)} of reviews with a complaint (${p.negative} of ${p.analysed})`;
            return (
              <g
                key={p.week}
                className="mark"
                tabIndex={0}
                role="img"
                aria-label={label}
                onPointerEnter={() => show(p, x)}
                onPointerLeave={() => setTip(null)}
                onFocus={() => show(p, x)}
                onBlur={() => setTip(null)}
              >
                <rect className="hit" x={m.left + i * band} y={m.top} width={band} height={plotH} />
                {h > 0 && <path className="bar neg grow" d={columnPath(m.left + x, top, barW, h)} />}
                {p === peak && p.share !== null && (
                  <text className="value" x={m.left + x + barW / 2} y={top - 6} textAnchor="middle">
                    {pct(p.share)}
                  </text>
                )}
                <text className="tick" x={m.left + x + barW / 2} y={height - 10} textAnchor="middle" aria-hidden="true">
                  {band >= 28 || p.week % 2 === 0 ? `W${p.week}` : ""}
                </text>
              </g>
            );
          })}
          <line className="baseline" x1={m.left} x2={width - m.right} y1={m.top + plotH} y2={m.top + plotH} />
          {average !== null && <line className="reference" aria-hidden="true" x1={m.left} x2={width - m.right} y1={y(average)} y2={y(average)} />}
        </svg>
      )}
      <Tooltip tip={tip} bound={width} />
    </div>
  );
}

/** A column with a 4px rounded data end and a square baseline. */
function columnPath(x: number, top: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}Z`;
}

/** A horizontal bar growing from a centre baseline, rounded at its data end only. */
function barPath(x0: number, x1: number, y: number, h: number): string {
  const left = x1 < x0;
  const w = Math.abs(x1 - x0);
  const r = Math.min(4, w, h / 2);
  if (w === 0) return "";
  return left
    ? `M${x0},${y}H${x1 + r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 + r},${y + h}H${x0}Z`
    : `M${x0},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${y + h - r}Q${x1},${y + h} ${x1 - r},${y + h}H${x0}Z`;
}

/** Complaints to the left, praise to the right, per theme. Each row selects the theme's quotes. */
export function ThemeBars({
  rows,
  labelOf,
  selected,
  onSelect,
}: {
  rows: ThemeBalance[];
  labelOf: (t: ThemeId) => string;
  selected: ThemeId | null;
  onSelect: (t: ThemeId) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const max = niceMax(Math.max(1, ...rows.flatMap((r) => [r.negative, r.positive])));
  const labelW = width < 520 ? 104 : 140;
  const valueRoom = 30;
  const svgW = Math.max(0, width - labelW);
  const half = Math.max(0, (svgW - valueRoom * 2) / 2);
  const centre = valueRoom + half;
  const scale = (v: number) => (v / max) * half;

  return (
    <div className="theme-bars" ref={ref}>
      <div className="legend" aria-hidden="true">
        <span>
          <i className="swatch neg" /> Complaints
        </span>
        <span>
          <i className="swatch pos" /> Praise
        </span>
      </div>
      {width > 0 && (
        <ul className="theme-rows">
          {rows.map((r) => (
            <li key={r.theme}>
              <button
                type="button"
                className="theme-row"
                style={{ gridTemplateColumns: `${labelW}px 1fr` }}
                aria-pressed={selected === r.theme}
                onClick={() => onSelect(r.theme)}
              >
                <span className="row-name">{labelOf(r.theme)}</span>
                <span className="sr-only">
                  : {r.negative} complaints, {r.positive} praise, {r.neutral} neutral mentions
                </span>
                <svg width={svgW} height={30} aria-hidden="true">
                  <path className="bar neg grow-x" d={barPath(centre - 1, centre - 1 - scale(r.negative), 7, 16)} />
                  <path className="bar pos grow-x" d={barPath(centre + 1, centre + 1 + scale(r.positive), 7, 16)} />
                  <line className="baseline" x1={centre} x2={centre} y1={3} y2={27} />
                  <text className="value" x={centre - 1 - scale(r.negative) - 6} y={19} textAnchor="end">
                    {r.negative}
                  </text>
                  <text className="value" x={centre + 1 + scale(r.positive) + 6} y={19}>
                    {r.positive}
                  </text>
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const RAMP_STEPS = 7;

/** A long label on two lines, cut at the space that best balances them ("Check-in &" / "check-out"). */
export function splitLabel(label: string, max = 12): string[] {
  if (label.length <= max) return [label];
  const words = label.split(" ");
  let best = [label];
  let score = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const s = Math.max(...lines.map((l) => l.length));
    if (s < score) [best, score] = [lines, s];
  }
  return best;
}

/** Negative mentions per theme and week on a one-hue ramp; zero stays a near-surface gray. */
export function Heatmap({
  weeks,
  cells,
  max,
  labelOf,
  weekName,
}: {
  weeks: number[];
  cells: { theme: ThemeId; counts: number[] }[];
  max: number;
  labelOf: (t: ThemeId) => string;
  weekName: (w: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const narrow = width < 520;
  const labelW = narrow ? 112 : 150;
  const top = 22;
  const cellW = weeks.length === 0 ? 0 : Math.max(0, (width - labelW) / weeks.length);
  const cellH = narrow ? 32 : 24;
  const height = top + cells.length * cellH;
  const step = (v: number) => (v === 0 || max === 0 ? 0 : 1 + Math.min(RAMP_STEPS - 1, Math.floor(((v - 1) / Math.max(1, max - 1)) * (RAMP_STEPS - 1))));

  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label="Complaints per theme and week. The table view below lists every value." onPointerLeave={() => setTip(null)}>
          {weeks.map((w, i) => (
            <text key={w} className="tick" x={labelW + i * cellW + cellW / 2} y={14} textAnchor="middle">
              {cellW >= 26 || w % 2 === 0 ? `W${w}` : ""}
            </text>
          ))}
          {cells.map((row, r) => (
            <g key={row.theme}>
              <text className="row-label" x={0} y={top + r * cellH + cellH / 2} dominantBaseline="middle">
                {narrow ? (
                  splitLabel(labelOf(row.theme)).map((line, l, all) => (
                    <tspan key={l} x={0} dy={l === 0 ? `${-(all.length - 1) * 0.55}em` : "1.1em"}>
                      {line}
                    </tspan>
                  ))
                ) : (
                  labelOf(row.theme)
                )}
              </text>
              {row.counts.map((v, i) => (
                <rect
                  key={i}
                  className={`cell s${step(v)}`}
                  x={labelW + i * cellW + 1}
                  y={top + r * cellH + 1}
                  width={Math.max(0, cellW - 2)}
                  height={cellH - 2}
                  rx={3}
                  onPointerEnter={() =>
                    setTip({
                      x: labelW + i * cellW + cellW / 2,
                      y: top + r * cellH - 4,
                      value: `${v} complaint${v === 1 ? "" : "s"}`,
                      label: `${labelOf(row.theme)} · ${weekName(weeks[i]!)}`,
                    })
                  }
                />
              ))}
              {cellW >= 26 &&
                row.counts.map((v, i) =>
                  v === 0 ? null : (
                    <text key={i} className={`cell-count on-s${step(v)}`} x={labelW + i * cellW + cellW / 2} y={top + r * cellH + cellH / 2} dy="0.35em" textAnchor="middle">
                      {v}
                    </text>
                  ),
                )}
            </g>
          ))}
        </svg>
      )}
      <div className="ramp-legend" aria-hidden="true">
        <span>0</span>
        {Array.from({ length: RAMP_STEPS + 1 }, (_, i) => (
          <i key={i} className={`cell-swatch s${i}`} />
        ))}
        <span>{max}</span>
      </div>
      <Tooltip tip={tip} bound={width} />
    </div>
  );
}

/** `main` makes its title the page's: a view of the demonstration has no other heading above it. */
export function Card({ title, subtitle, children, id, main = false }: { title: string; subtitle?: string; children: ReactNode; id?: string; main?: boolean }) {
  const Title = main ? "h1" : "h2";
  return (
    <section className="card" aria-labelledby={id}>
      <Title id={id}>{title}</Title>
      {subtitle && <p className="subtitle">{subtitle}</p>}
      {children}
    </section>
  );
}
