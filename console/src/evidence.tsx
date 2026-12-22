// What the agent's tools returned, drawn as slips of paper: every value of a slip can be pointed at by its place in the
// tool result (data-cell), so that a figure or a quote of the answer leads to where the check found it.

import { Fragment, useId, type ReactNode } from "react";
import type { ToolStep } from "../../src/agent/loop.ts";
import { describeFinding } from "../../src/agent/finding.ts";
import { recordAt, type Mark, type Place } from "../../src/agent/locate.ts";
import { TOOL_TITLES } from "../../src/agent/titles.ts";
import { Check } from "./pipeline.tsx";

type Row = Record<string, unknown>;

export const cellKey = (p: Place) => `${p.step}/${p.path.join("/")}`;
const words = (key: string) => key.replace(/_/g, " ").replace(/ pct$/, " %");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A column is as narrow as its numbers: the longest names are shortened. The tool's own names are in the JSON. */
const HEAD: Record<string, string> = { classified_reviews: "reviews", negative_share_pct: "negative %", length: "quotes returned", label: "theme", week_start: "starts" };

/** The element that shows a place, or the nearest one around it: a value the slip leaves out belongs to its card. */
export function elementAt(board: ParentNode, p: Place): HTMLElement | null {
  for (let n = p.path.length; n >= 0; n--) {
    const el = board.querySelector<HTMLElement>(`[data-cell="${CSS.escape([p.step, ...p.path.slice(0, n)].join("/"))}"]`);
    if (el) return el;
  }
  return null;
}

interface SlipProps {
  n: number;
  index: number;
  step: ToolStep;
  lit: ReadonlySet<string>;
  /** Closed, a slip keeps its title and its finding: the investigation reads in a few lines. */
  open: boolean;
  onToggle: () => void;
  onReview: (id: string) => void;
}

export function Slip({ n, index, step, lit, open, onToggle, onReview }: SlipProps) {
  const bodyId = useId();
  const result = step.result as Row;
  const cell = (...path: (string | number)[]) => {
    const key = [index, ...path].join("/");
    return { "data-cell": key, className: lit.has(key) ? "lit" : undefined };
  };
  const title = TOOL_TITLES[step.tool] ?? step.tool;
  const finding = step.is_error ? null : describeFinding(step.tool, step.result);
  return (
    <li className="slip" data-cell={index}>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <span className="slip-n" aria-hidden="true">
            {n}
          </span>
          {title}
        </button>
        {!step.is_error && (
          <small>
            {typeof result.label === "string" && <span>{result.label}</span>}
            {typeof result.hotel === "string" && !("review_id" in result) && <span>{result.hotel}</span>}
            {typeof result.from_week === "number" && (
              <span>
                weeks <span {...cell("from_week")}>{result.from_week}</span> to <span {...cell("to_week")}>{String(result.to_week)}</span>
              </span>
            )}
          </small>
        )}
      </h3>
      {finding && (
        <p className="finding">
          <Finding text={finding} result={result} cell={cell} />
        </p>
      )}
      <div id={bodyId} hidden={!open}>
        {step.is_error ? (
          <ul className="checks">
            <Check state="warn">Refused by the tool: {String((result as { error?: string } | null)?.error ?? result)}</Check>
          </ul>
        ) : "review_id" in result ? (
          <OneReview r={result} cell={cell} onReview={onReview} />
        ) : (
          Object.entries(result).map(([name, value]) => {
            if (!value || typeof value !== "object") return null;
            if (!Array.isArray(value)) return <Totals key={name} name={name} row={value as Row} cell={cell} />;
            const rows = value as Row[];
            if (rows.length === 0) return null;
            const label = `${title}, result ${n}`;
            if (name === "weeks") return <Weeks key={name} label={label} name={name} rows={rows} cell={cell} />;
            if ("review_id" in rows[0]!) return <Reviews key={name} name={name} rows={rows} index={index} lit={lit} cell={cell} onReview={onReview} />;
            return <Table key={name} label={label} name={name} rows={rows} cell={cell} />;
          })
        )}
        <details className="raw">
          <summary>
            <code>{step.tool}</code>
            {" call, as JSON"}
          </summary>
          <pre className="tool-result" tabIndex={0} aria-label={`What ${step.tool} received and returned`}>
            {JSON.stringify({ input: step.input, result: step.result }, null, 1)}
          </pre>
        </details>
      </div>
    </li>
  );
}

/** The single counts of a result, in the order its finding says them. */
const COUNTS = ["total_matches", "total", "total_counted", "total_waiting_for_a_person", "high_urgency"];

/** The finding, each single count tied to its field: only the number is lit, not the sentence. */
function Finding({ text, result, cell }: { text: string; result: Row; cell: Cell }) {
  const out: ReactNode[] = [];
  let at = 0;
  const tie = (number: RegExp, ...path: string[]) => {
    const found = number.exec(text.slice(at));
    if (!found) return;
    const start = at + found.index;
    out.push(
      <Fragment key={path.join("/")}>
        {text.slice(at, start)}
        <span {...cell(...path)}>{found[0]}</span>
      </Fragment>,
    );
    at = start + found[0].length;
  };
  for (const key of COUNTS) if (typeof result[key] === "number") tie(new RegExp(`\\b${result[key]}\\b`), key);
  if (Array.isArray(result.quotes)) tie(/\b\d+(?= quotes? returned)/, "quotes", "length");
  return (
    <>
      {out}
      {text.slice(at)}
    </>
  );
}

/** Counts over all the rows, on one line: "all weeks: 12 mentions, 9 negative, 3 positive, 75% negative". */
function Totals({ name, row, cell }: { name: string; row: Row; cell: Cell }) {
  return (
    <p className="slip-total">
      {name === "all_mentions" ? "any polarity" : words(name)}:{" "}
      {Object.entries(row).map(([k, v], i) => (
        <Fragment key={k}>
          {i > 0 && ", "}
          <span {...cell(name, k)}>{String(v ?? "–")}</span>
          {k.endsWith("_share_pct") ? `% ${words(k.replace("_share_pct", ""))}` : ` ${words(k)}`}
        </Fragment>
      ))}
    </p>
  );
}

type Cell = (...path: (string | number)[]) => { "data-cell": string; className: string | undefined };

function Table({ label, name, rows, cell }: { label: string; name: string; rows: Row[]; cell: Cell }) {
  const keys = Object.keys(rows[0]!).filter((k) => k !== "hotel_id" && !(k === "theme" && "label" in rows[0]!));
  return (
    <div className="slip-scroll" role="group" aria-label={label} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {keys.map((k) => (
              <th key={k} scope="col">
                {HEAD[k] ?? words(k)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {keys.map((k, c) =>
                c === 0 ? (
                  <th key={k} scope="row" {...cell(name, i, k)}>
                    {String(r[k])}
                  </th>
                ) : (
                  <td key={k} {...cell(name, i, k)}>
                    {String(r[k] ?? "–")}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A week per column: the twelve weeks read as a timeline. The year, the same for all, is said once, and the count of
 * reviews read each week shows only when a figure was found there; the JSON has it.
 */
function Weeks({ label, name, rows, cell }: { label: string; name: string; rows: Row[]; cell: Cell }) {
  const year = String(rows[0]!.week_start).slice(0, 5);
  return (
    <div className="slip-scroll" role="group" aria-label={label} tabIndex={0}>
      <table className="weeks">
        <tbody>
          {Object.keys(rows[0]!)
            .filter((k) => k !== "classified_reviews" || rows.some((_, i) => cell(name, i, k).className))
            .map((k) => (
              <tr key={k}>
                <th scope="row">{k === "week_start" ? `starts ${year}` : (HEAD[k] ?? words(k))}</th>
                {rows.map((r, i) => (
                  <td key={i} {...cell(name, i, k)}>
                    {k === "week_start" ? String(r[k]).replace(year, "") : String(r[k])}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

function Reviews({ name, rows, index, lit, cell, onReview }: { name: string; rows: Row[]; index: number; lit: ReadonlySet<string>; cell: Cell; onReview: (id: string) => void }) {
  return (
    <ul className="slip-reviews">
      {rows.map((r, i) => {
        const own = `${index}/${name}/${i}`;
        const inside = [...lit].filter((k) => k.startsWith(`${own}/`));
        const quote = typeof r.quote === "string" ? r.quote : null;
        const notes = [...((r.reasons ?? r.themes ?? []) as string[])].map((x) => words(String(x)));
        // A quote's card leaves its summary out, unless the figure was found there.
        const summary = !quote || inside.some((k) => k.endsWith("/summary_en"));
        return (
          <li key={i} data-cell={own} className={inside.length > 0 ? "lit" : undefined}>
            <p className="slip-id">
              {typeof r.polarity === "string" && <i className={`paper ${r.polarity}`} aria-hidden="true" />}
              <button type="button" className="link" onClick={() => onReview(String(r.review_id))} aria-label={`Open review ${String(r.review_id)}`}>
                <span {...cell(name, i, "review_id")}>{String(r.review_id)}</span>
              </button>
              <span {...cell(name, i, "date")}>{String(r.date)}</span>
              <span {...cell(name, i, "week")}>week {String(r.week)}</span>
            </p>
            {quote && <q {...cell(name, i, "quote")}>{quote}</q>}
            {summary && <p {...cell(name, i, "summary_en")}>{String(r.summary_en ?? "")}</p>}
            {notes.length > 0 && <p className="slip-notes">{notes.join(", ")}</p>}
          </li>
        );
      })}
    </ul>
  );
}

function OneReview({ r, cell, onReview }: { r: Row; cell: Cell; onReview: (id: string) => void }) {
  const text = typeof r.guest_text === "string" ? r.guest_text : null;
  const facts = Object.entries(r).filter(([k, v]) => !["guest_text", "summary_en"].includes(k) && (typeof v !== "object" || (Array.isArray(v) && typeof v[0] !== "object")) && v !== null && String(v) !== "");
  return (
    <div className="slip-review">
      <dl>
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{words(k)}</dt>
            <dd {...cell(k)}>
              {k === "review_id" ? (
                <button type="button" className="link" onClick={() => onReview(String(v))} aria-label={`Open review ${String(v)}`}>
                  {String(v)}
                </button>
              ) : (
                (Array.isArray(v) ? v : [v]).map((x) => words(String(x))).join(", ")
              )}
            </dd>
          </div>
        ))}
      </dl>
      {text && <q {...cell("guest_text")}>{text}</q>}
    </div>
  );
}

/** Where a piece of the answer was found, in one sentence. Never more than presence: the check knows no more. */
export function whereFound(mark: Mark, steps: ToolStep[]): string {
  const n = mark.places.length;
  const tool = (p: Place) => TOOL_TITLES[steps[p.step]!.tool] ?? steps[p.step]!.tool;
  const all = steps.length === 1 ? "the tool result" : "the tool results";
  if (mark.kind === "quote") {
    if (n === 0) return mark.cited ? `These words are not in ${mark.cited}.` : "These words are in no guest text that a tool returned.";
    return mark.cited ? `These words are in ${mark.cited}, word for word.` : `These words are in ${plural(n, "guest text")}, word for word.`;
  }
  if (mark.kind === "citation") {
    if (n === 0) return `${mark.text} was returned by no tool.`;
    return `${mark.text} was returned by ${[...new Set(mark.places.map(tool))].join(" and ")}.`;
  }
  if (mark.origin === "question") return `${mark.text} is in the question.`;
  if (mark.origin === "week") return `${mark.text} is a week number, recognised by its wording.`;
  if (n === 0) {
    const none = steps.length === 0 ? "in no tool result" : steps.length === 1 ? "neither in the tool result" : `in none of the ${steps.length} tool results`;
    return `${mark.text} is found ${none}, nor in the question.`;
  }
  if (n > 1) return `${mark.text} is in ${n} data fields. The check needs one: it does not know which one the sentence means.`;
  const p = mark.places[0]!;
  const { record, field } = recordAt(steps[p.step]!.result, p.path);
  const name = [record.hotel, record.label, record.reason, record.review_id, record.week === undefined ? undefined : `week ${String(record.week)}`].filter((x) => typeof x === "string" && x !== "");
  return `${mark.text} is in one data field of ${all}: ${[tool(p), ...name.slice(0, 2), HEAD[field] ?? words(field)].join(", ")}.`;
}

/** On a narrow screen the slips are far below: the tool's own record opens under the paragraph instead. */
export function InlineEvidence({ mark, steps, onReview }: { mark: Mark; steps: ToolStep[]; onReview: (id: string) => void }) {
  const first = mark.places[0];
  let body: ReactNode = null;
  if (first) {
    const { record, field } = recordAt(steps[first.step]!.result, first.path);
    const value = record[field];
    const review = typeof record.review_id === "string" ? record.review_id : null;
    if (typeof value === "string" && review) {
      const text = mark.kind === "citation" ? String(record.quote ?? record.guest_text ?? record.summary_en ?? "") : value;
      body = (
        <>
          <q>
            <Marked text={text} part={mark.text} />
          </q>
          <button type="button" className="link" onClick={() => onReview(review)}>
            Read review {review}
          </button>
        </>
      );
    } else {
      // The sentence above already names the row when the figure is in one place.
      const names = mark.places.length > 1 ? ["hotel", "label", "reason"] : [];
      // The value found comes right after the name of its row, so that it shows above the verdict.
      const rank = (k: string) => (names.includes(k) ? 0 : k === field ? 1 : 2);
      const shown = Object.entries(record)
        .filter(([k, v]) => (typeof v === "number" || k === field || names.includes(k)) && typeof v !== "object")
        .sort(([a], [b]) => rank(a) - rank(b));
      body = (
        <dl>
          {shown.map(([k, v]) => (
            <div key={k} className={k === field ? "lit" : undefined}>
              <dt>{HEAD[k] ?? words(k)}</dt>
              <dd>{String(v)}</dd>
            </div>
          ))}
        </dl>
      );
    }
  } else if (mark.origin === "none" && mark.kind === "figure") {
    body = (
      <dl>
        {steps.map((s, i) => (
          <div key={i}>
            <dt>{TOOL_TITLES[s.tool] ?? s.tool}</dt>
            <dd>no {mark.text}</dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <div className={`inline-evidence${mark.origin === "none" ? " broken" : ""}`}>
      <p>{whereFound(mark, steps)}</p>
      {body}
    </div>
  );
}

function Marked({ text: raw, part: piece }: { text: string; part: string }) {
  const [text, part] = [raw, piece].map((s) => s.replace(/\s+/g, " ")) as [string, string];
  const at = text.indexOf(part);
  if (at < 0) return <Fragment>{text}</Fragment>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{part}</mark>
      {text.slice(at + part.length)}
    </>
  );
}
