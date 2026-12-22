// The demonstration: a manager's question, the agent's answer beside what its tools returned, and a thread from a figure
// or a quote to the place where the check found it. The visitor can falsify the answer; the code that accepted it judges
// the new text, and nothing is scripted: verdicts come from checkGrounding and the question's own eval check.

import { Fragment, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { checkGrounding, collectEvidence, describeFigures, MAX_ANSWER_CHARS, type Grounding } from "../../src/agent/ground.ts";
import { locateEvidence, readLeaves, type Mark, type Place } from "../../src/agent/locate.ts";
import { AGENT_QUESTIONS } from "../../src/agent/questions.ts";
import type { AgentView } from "../../src/agent/report.ts";
import { tampers } from "../../src/agent/tamper.ts";
import type { Insights } from "../../src/insights/aggregate.ts";
import { cellKey, elementAt, InlineEvidence, Slip, whereFound } from "./evidence.tsx";
import { Check } from "./pipeline.tsx";

type Question = AgentView["questions"][number];

/** From this width, the answer and the slips sit side by side and the threads are drawn. */
const WIDE = "(min-width: 1100px)";
/** Pause between two steps of a replay: long enough to read a step's title and its first rows. */
const STEP_MS = 1300;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const behavior = () => (prefersReducedMotion() ? "instant" : "smooth");
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The number stays on the line of its noun. */
const plural = (n: number, one: string, many = `${one}s`) => `${n}\u00a0${n === 1 ? one : many}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** The piece shown first: the share found in the fewest places, or a quote, a figure or a review found in a single one. */
function firstMark(marks: Mark[], text: string): Mark | null {
  const held = marks.filter((m) => m.places.length > 0);
  const [share] = held.filter((m) => m.kind === "figure" && text.slice(m.start, m.end).endsWith("%")).sort((a, b) => a.places.length - b.places.length);
  const single = (kind: Mark["kind"]) => held.find((m) => m.kind === kind && m.places.length === 1);
  return share ?? single("quote") ?? single("figure") ?? single("citation") ?? held[0] ?? null;
}

/** What the check went through on an accepted answer, in its own terms. */
function accepted(g: Grounding, question: string, results: unknown[]): string {
  const figures = describeFigures(g.figures, question, results);
  if (g.figures.length > 0 && !figures.includes(":")) {
    const all = [plural(g.figures.length, "figure"), g.quotes.length > 0 ? plural(g.quotes.length, "quote") : "", g.citations.length > 0 ? plural(g.citations.length, "cited review") : ""];
    return `All found in the tool results: ${all.filter(Boolean).join(", ")}. No personal data detected.`;
  }
  const parts = [
    g.figures.length > 0 ? figures : "",
    g.quotes.length > 0 ? `${plural(g.quotes.length, "quote")}, word for word in the guests' texts` : "",
    g.citations.length > 0 ? `${plural(g.citations.length, "cited review")}, ${g.citations.length === 1 ? "" : "each "}returned by a tool` : "",
  ].filter(Boolean);
  return `${parts.length > 0 ? parts.join(". ") : "The answer holds no figure, quote or cited review"}. No personal data detected.`;
}

const noEvidence = (g: Grounding) => g.figures.length + g.quotes.length + g.citations.length === 0;

/** The check's errors also tell the agent what to do next; a visitor reads what is wrong. */
const forVisitor = (error: string) => sentence(error.replace(/: (copy figures, do not compute them|give the count a tool returned, or quotes as examples|take one from a tool result, or use the status cannot_answer|cite the others too.*)$/, ""));

export function Board({ q, data, picker, onReview }: { q: Question; data: Insights; picker: ReactNode; onReview: (id: string) => void }) {
  const id = useId();
  const original = q.run.answer?.answer ?? "";
  const weeks = data.period.week_starts.length;
  const calls = useMemo(() => q.run.steps.filter((s) => s.tool !== "answer"), [q]);
  const refusals = q.run.steps.filter((s) => s.tool === "answer" && s.is_error);
  // The slips keep every call; the check reads the ones that returned something, so a failed call lends no evidence.
  const { evidence, leaves } = useMemo(() => {
    const results = calls.map((s) => (s.is_error ? null : s.result));
    return { evidence: collectEvidence([q.question], results), leaves: readLeaves(results) };
  }, [q, calls]);
  const hotels = useMemo(() => data.hotels.map((h) => h.name), [data]);
  const presets = useMemo(() => tampers(original, evidence, hotels, weeks), [original, evidence, hotels, weeks]);

  const [text, setText] = useState(original);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const judged = useDeferredValue(text);
  const judge = useCallback(
    (answer: string) => {
      const grounding = checkGrounding(answer, evidence, weeks, hotels, q.run.status === "answered");
      const run = { ...q.run, answer: { ...q.run.answer!, answer }, grounding };
      return { grounding, failures: AGENT_QUESTIONS.find((x) => x.id === q.id)?.check(run, data) ?? [] };
    },
    [evidence, weeks, hotels, q, data],
  );
  const locate = useCallback((answer: string) => locateEvidence(answer, q.question, leaves, evidence, weeks, hotels), [q, leaves, evidence, weeks, hotels]);
  const already = useMemo(() => judge(original).failures, [judge, original]);
  const { grounding, failures } = useMemo(() => judge(judged), [judge, judged]);
  const marks = useMemo(() => locate(judged), [locate, judged]);
  const caught = failures.filter((f) => !already.includes(f));
  const preset = presets.find((p) => p.text === judged);
  const changed = judged !== original;
  const state = !grounding.ok ? "refused" : caught.length > 0 ? "caught" : "accepted";

  // The thread follows the visitor's pick; after a change, the piece that no longer holds, then the first one.
  const broken = marks.filter((m) => m.origin === "none");
  const changedAt = preset?.from ? original.indexOf(preset.from) : -1;
  const mark = (picked === null ? null : marks[picked]) ?? broken.find((m) => changedAt >= m.start && changedAt < m.end) ?? broken[0] ?? firstMark(marks, judged);
  /** Where the changed piece was tied before the change. */
  const lost = useMemo(
    () => (mark?.origin === "none" && changedAt >= 0 ? locate(original).find((m) => changedAt >= m.start && changedAt < m.end)?.places[0] : undefined),
    [mark, changedAt, locate, original],
  );
  // The slips that hold the piece are open, or held it before the change; the others keep to their finding. The visitor
  // can open or close any of them until the next pick.
  const [toggled, setToggled] = useState<Readonly<Record<number, boolean>>>({});
  const holding = new Set([...(mark?.places ?? []), ...(lost ? [lost] : [])].map((p) => p.step));
  if (holding.size === 0) holding.add(0);

  const total = 2 + Math.max(1, calls.length + refusals.length);
  const { shown, play, stop } = useReplay(total);
  const playing = shown !== null;
  const answered = shown === null || shown >= total;
  // During a replay nothing is lit before the answer that names it.
  const lit = useMemo(() => new Set(answered ? (mark?.places ?? []).map(cellKey) : []), [mark, answered]);
  // The page below keeps its place while the steps come in.
  const [height, setHeight] = useState(0);

  const board = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLHeadingElement>(null);
  const change = (next: string) => {
    if (playing) stop();
    setPicked(null);
    setToggled({});
    setText(next);
  };
  // On a narrow screen the changed words can be out of sight: bring them above the verdict.
  const revealed = useRef(judged);
  useEffect(() => {
    if (revealed.current === judged) return;
    revealed.current = judged;
    if (editing || window.matchMedia(WIDE).matches) return;
    board.current?.querySelector(".inline-evidence.broken, .mark.none, .changed")?.scrollIntoView({ behavior: behavior(), block: "center" });
  }, [judged, editing]);
  // The value behind a chosen piece can open under the verdict too: scroll just enough to show it.
  useEffect(() => {
    if (picked === null || window.matchMedia(WIDE).matches) return;
    const evidence = board.current?.querySelector(".inline-evidence");
    (evidence?.querySelector(".lit") ?? evidence)?.scrollIntoView({ behavior: behavior(), block: "nearest" });
  }, [picked]);

  // The replay keeps its latest step in view until the visitor scrolls; from then on the page is theirs.
  const follow = useRef(true);
  useEffect(() => {
    if (!playing) return;
    follow.current = true;
    const release = () => {
      follow.current = false;
    };
    const events = ["wheel", "touchmove", "keydown"] as const;
    for (const e of events) window.addEventListener(e, release, { passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, release);
    };
  }, [playing]);
  useEffect(() => {
    if (shown === null || shown < 2 || !follow.current) return;
    const latest = shown >= total ? sheet.current : board.current?.querySelector(".slips > ol > li:last-child");
    latest?.scrollIntoView({ behavior: behavior(), block: "nearest" });
  }, [shown, total]);

  const slips: ReactNode[] = calls.map((s, i) => {
    const open = toggled[i] ?? (answered ? holding.has(i) : i === shown! - 2);
    return <Slip key={`call-${i}`} n={i + 1} index={i} step={s} lit={lit} open={open} onToggle={() => setToggled({ ...toggled, [i]: !open })} onReview={onReview} />;
  });
  refusals.forEach((s, i) =>
    slips.push(
      <li key={`refused-${i}`} className="slip refused">
        <h3>
          <span className="slip-n" aria-hidden="true">
            {calls.length + i + 1}
          </span>
          First answer refused by code
        </h3>
        <ul className="checks">
          {(s.result as string[]).map((e) => (
            <Check key={e} state="stop">
              {sentence(e)}
            </Check>
          ))}
          <Check state="info">Sent back to the agent with these errors; code accepted its next answer</Check>
        </ul>
        <details className="raw">
          <summary>The refused answer</summary>
          <p className="refused-text">{(s.input as { answer?: string }).answer}</p>
        </details>
      </li>,
    ),
  );
  if (calls.length === 0) {
    slips.unshift(
      <li key="no-tool" className="slip">
        <h3>No tool needed</h3>
        <p>The question is outside what the reviews hold, so the agent answered without reading any data.</p>
      </li>,
    );
  }
  const where = mark ? whereFound(mark, calls) : "";
  const pickable = marks.some((m) => m.kind === "figure") ? "a figure" : marks.some((m) => m.kind === "quote") ? "a quote" : "a review";
  const isReview = mark && mark.places.length > 0 && mark.kind !== "figure";

  return (
    <div className={`board${playing ? " playing" : ""}`} ref={board} style={playing ? { minHeight: height } : undefined}>
      <Threads marks={marks} mark={editing || !answered ? null : mark} lost={lost} redraw={shown} />

      <section className="asked" aria-labelledby={`${id}-asked`}>
        <div className="asked-head">
          <h2 className="label" id={`${id}-asked`}>
            A hotel manager asks
          </h2>
          {picker}
        </div>
        <p className="question" lang={q.kind === "multilingual" ? "de" : undefined}>
          {q.question}
        </p>
      </section>

      <section className="sheet" aria-labelledby={`${id}-answer`}>
        <div className="sheet-head">
          <h2 className="label" id={`${id}-answer`} ref={sheet} tabIndex={-1}>
            {changed ? "The agent's answer, with your change" : q.run.status === "cannot_answer" ? "The agent declines" : "The agent answers"}
          </h2>
          {answered && !changed && !editing && marks.length > 0 && <p className="hint">Choose {pickable} to see its source</p>}
          {(changed || editing) && (
            <span className="sheet-actions">
              {editing && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    setEditing(false);
                    sheet.current?.focus({ preventScroll: true });
                  }}
                >
                  Show the evidence
                </button>
              )}
              {changed && (
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    change(original);
                    setEditing(false);
                    sheet.current?.focus({ preventScroll: true });
                  }}
                >
                  Restore the answer
                </button>
              )}
            </span>
          )}
        </div>
        {!answered ? (
          <p className="searching">The answer appears here once code has checked its evidence.</p>
        ) : editing ? (
          <textarea aria-label="The answer" value={text} rows={11} maxLength={MAX_ANSWER_CHARS + 200} spellCheck={false} autoFocus onChange={(e) => change(e.target.value)} />
        ) : (
          <div className="answer" lang={q.kind === "multilingual" ? "de" : undefined}>
            <Answer
              text={judged}
              marks={marks}
              mark={mark}
              changed={preset && !marks.some((m) => m.text.includes(preset.to) || judged.slice(m.start, m.end) === preset.to) ? preset.to : null}
              refused={!grounding.ok}
              onPick={(i) => {
                setPicked(i);
                setToggled({});
              }}
              after={mark && <InlineEvidence mark={mark} steps={calls} onReview={onReview} />}
            />
          </div>
        )}
      </section>

      <section className={`check-panel ${state}`} aria-labelledby={`${id}-fool`} hidden={!answered}>
        <div className="verdict" role="status">
          <p className="verdict-title">
            {state === "refused" ? "Refused by code" : state === "caught" ? (preset?.id === "hotel" ? "Accepted, but wrong" : "Evidence passes, eval check fails") : noEvidence(grounding) ? "No evidence to check" : "Evidence accepted"}
          </p>
          <div className="verdict-text">
            {state === "refused" ? (
              grounding.errors.map((e) => <p key={e}>{forVisitor(e)}.</p>)
            ) : state === "caught" ? (
              <>
                <p>Every figure, quote and review still passes: the check does not judge the sentence around them.</p>
                <p className="aside">This question&apos;s own eval check catches the change: {caught.join("; ")}.</p>
              </>
            ) : (
              <>
                <p>{accepted(grounding, q.question, calls.map((s) => (s.is_error ? null : s.result)))} </p>
                <p className="limit">The meaning is not checked.</p>
                {changed && <p className="aside">The question&apos;s eval check sees nothing new either: it tests selected facts, not every sentence.</p>}
              </>
            )}
            {grounding.ok && already.length > 0 && <p className="aside">This question&apos;s eval check already fails on the original answer: {already.join("; ")}.</p>}
          </div>
        </div>
        <div className="fool">
          <h2 id={`${id}-fool`}>Try to fool the check</h2>
          <p>Each button edits the answer; the same code judges it.</p>
        </div>
        <div className="presets" role="group" aria-label="Ready-made changes">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={text === p.text}
              onClick={() => {
                setEditing(false);
                change(text === p.text ? original : p.text);
              }}
            >
              {p.label}
            </button>
          ))}
          <button type="button" className="own" aria-pressed={editing} onClick={() => setEditing(!editing)}>
            Write your own
          </button>
        </div>
      </section>

      <section className="slips" aria-labelledby={`${id}-slips`}>
        <div className="slips-head">
          <h2 className="label" id={`${id}-slips`}>
            {calls.length === 0 ? "What the agent looked up" : `What its ${plural(calls.length, "tool call")} returned`}
          </h2>
          <button
            type="button"
            className="link"
            onClick={() => {
              if (playing) return stop();
              setHeight(board.current?.offsetHeight ?? 0);
              play();
            }}
          >
            {playing ? "Show every step" : "Replay step by step"}
          </button>
          <p className="meta" role="status">
            {playing ? `Step ${shown} of ${total}` : `recorded run, ${seconds(q.run.latency_ms)}`}
          </p>
        </div>
        <p className={`where${mark?.origin === "none" ? " broken" : ""}`} aria-live="polite">
          {!answered || editing ? " " : where}{" "}
          {answered && !editing && isReview && (
            <button type="button" className="link" onClick={() => onReview(mark.cited ?? mark.text.toLowerCase())} hidden={mark.kind === "quote" && !mark.cited}>
              Read the review
            </button>
          )}
        </p>
        <ol aria-label="Steps for this question">{shown === null ? slips : slips.slice(0, Math.max(0, shown - 1))}</ol>
      </section>
    </div>
  );
}

/** Reveals the steps one at a time. `shown` is null when nothing is playing: every step is on the page. */
function useReplay(total: number) {
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    if (shown === null) return;
    // The last step stays for one beat like the others; then the replay is over.
    const timer = window.setTimeout(() => setShown(shown >= total ? null : shown + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [shown, total]);
  return { shown, play: () => setShown(1), stop: () => setShown(null) };
}

/**
 * The answer, each located piece as a button. `changed` marks the words of a ready-made change that are not such a piece
 * (another hotel, an e-mail address); `after` opens under the paragraph of the chosen piece, on narrow screens.
 */
function Answer({ text, marks, mark, changed, refused, onPick, after }: { text: string; marks: Mark[]; mark: Mark | null; changed: string | null; refused: boolean; onPick: (i: number) => void; after: ReactNode }) {
  const paragraphs: ReactNode[] = [];
  // A quote may run over a line break: the paragraph then goes on, so that the piece is shown once and whole.
  const breaks = [...text.matchAll(/\n+/g)].filter((b) => !marks.some((m) => b.index > m.start && b.index < m.end));
  let from = 0;
  for (const [end, next] of [...breaks.map((b) => [b.index, b.index + b[0].length] as const), [text.length, text.length] as const]) {
    if (text.slice(from, end).trim() !== "") {
      const out: ReactNode[] = [];
      let at = from;
      const plain = (to: number) => {
        const s = text.slice(at, to);
        at = to;
        if (s === "") return;
        out.push(
          changed && s.includes(changed) ? (
            <Fragment key={`t${to}`}>
              {s.split(changed).map((x, k) => (
                <Fragment key={k}>
                  {k > 0 && <ins className={`changed${refused ? " refused" : ""}`}>{changed}</ins>}
                  {x}
                </Fragment>
              ))}
            </Fragment>
          ) : (
            <Fragment key={`t${to}`}>{s}</Fragment>
          ),
        );
      };
      marks.forEach((m, i) => {
        if (m.start < from || m.start >= end) return;
        // Punctuation stays on the line of the piece it touches; a quote is long enough to wrap by itself.
        const glue = m.kind === "quote" ? 0 : (/[([]+$/.exec(text.slice(at, m.start))?.[0].length ?? 0);
        const tail = m.kind === "quote" ? 0 : (/^[\])}.,;:!?]+/.exec(text.slice(m.end, end))?.[0].length ?? 0);
        plain(m.start - glue);
        const piece = { className: `mark ${m.kind}${m.origin === "none" ? " none" : ""}`, "data-mark": m.start, "aria-pressed": m === mark, onClick: () => onPick(i) };
        // Browsers lay a button out as one block: a quote is a span, so that it runs over the lines like the text around it.
        const button =
          m.kind === "quote" ? (
            <span {...piece} key={`m${i}`} role="button" tabIndex={0} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(i))}>
              {text.slice(m.start, m.end)}
            </span>
          ) : (
            <button {...piece} key={`m${i}`} type="button">
              {text.slice(m.start, m.end)}
            </button>
          );
        out.push(
          glue + tail > 0 ? (
            <span key={`m${i}`} className="nowrap">
              {text.slice(m.start - glue, m.start)}
              {button}
              {text.slice(m.end, m.end + tail)}
            </span>
          ) : (
            button
          ),
        );
        at = m.end + tail;
      });
      plain(end);
      paragraphs.push(<p key={from}>{out}</p>);
      if (mark && mark.start >= from && mark.start < end) paragraphs.push(<Fragment key="after">{after}</Fragment>);
    }
    from = next;
  }
  return <>{paragraphs}</>;
}

interface Thread {
  d: string;
  /** `lead` is the part under the text, dotted so that it does not underline the words it passes. */
  kind: "lead" | "held" | "hang" | "stub";
  end?: [number, number];
}

/** The threads of the chosen piece, drawn over the gap: one per place, or one that hangs loose when no place holds it. */
function Threads({ marks, mark, lost, redraw }: { marks: Mark[]; mark: Mark | null; lost: Place | undefined; redraw: unknown }) {
  const svg = useRef<SVGSVGElement>(null);
  const threads = useThreads(svg, marks, mark, lost, redraw);
  return (
    <svg ref={svg} className="threads" aria-hidden="true">
      {threads.map((t) => (
        <g key={t.d} className={mark?.origin === "none" ? `${t.kind} cut` : t.kind}>
          <path d={t.d} pathLength={t.kind === "lead" ? undefined : 1} />
          {t.end && <circle cx={t.end[0]} cy={t.end[1]} r={4} />}
        </g>
      ))}
    </svg>
  );
}

function useThreads(svg: RefObject<SVGSVGElement | null>, marks: Mark[], mark: Mark | null, lost: Place | undefined, redraw: unknown): Thread[] {
  const [threads, setThreads] = useState<Thread[]>([]);
  useLayoutEffect(() => {
    const board = svg.current?.parentElement;
    if (!board) return;
    const wide = window.matchMedia(WIDE);
    const draw = () => {
      // Slips that are still being dealt are not where they will be: the thread waits for the last one.
      if ([...board.querySelectorAll(".slip")].some((el) => el.getAnimations().some((a) => a.playState === "running"))) return;
      const button = mark && board.querySelector<HTMLElement>(`[data-mark="${mark.start}"]`);
      const slips = board.querySelector(".slips > ol")?.getBoundingClientRect();
      const sheet = board.querySelector(".sheet")?.getBoundingClientRect();
      if (!wide.matches || !button || !slips || !sheet) return setThreads([]);
      const o = board.getBoundingClientRect();
      // The last line of the piece: the thread runs under the rest of that line, then crosses the gap.
      const line = [...button.getClientRects()].at(-1)!;
      const [x, y] = [line.right - o.left, line.bottom - o.top];
      const [out, edge] = [sheet.right - o.left, slips.left - o.left];
      const bend = (edge - out) * 0.6;
      // To the start of a table row or of a line of totals, above a card, or under a value: the thread never strikes out what a tool returned.
      const target = (p: Place) => {
        const el = elementAt(board, p);
        if (!el) return null;
        const at = (x: number, y: number) => ({ x: x - o.left, y: y - o.top });
        const slip = el.closest(".slip")!.getBoundingClientRect();
        if (el.getClientRects().length === 0) return at(slip.left, slip.top + 20);
        const [row, card] = [el.closest("tr, .slip-total")?.getBoundingClientRect(), el.closest(".slip-reviews > li")?.getBoundingClientRect()];
        if (row) return at(slip.left + 8, row.top + row.height / 2);
        if (card) return at(card.left + 14, card.top - 3);
        const box = el.getBoundingClientRect();
        return at(box.left, box.bottom);
      };
      if (mark.origin === "none") {
        const gap = out + (edge - out) * 0.42;
        const next: Thread[] = [
          { kind: "lead", d: `M${x},${y} L${out},${y}` },
          { kind: "hang", d: `M${out},${y} C${gap - 6},${y} ${gap},${y + 8} ${gap},${y + 26} S${gap - 9},${y + 56} ${gap - 2},${y + 74}` },
        ];
        const was = lost && target(lost);
        if (was) next.push({ kind: "stub", d: `M${was.x},${was.y} L${edge},${was.y} C${edge - 16},${was.y} ${edge - 22},${was.y + 8} ${edge - 19},${was.y + 28}` });
        return setThreads(next);
      }
      // One thread per row or card, however many of its values hold the piece.
      const ends = new Map(mark.places.map(target).filter((t) => t !== null).map((t) => [`${t.x},${t.y}`, t]));
      setThreads([
        ...(ends.size > 0 ? [{ kind: "lead" as const, d: `M${x},${y} L${out},${y}` }] : []),
        ...[...ends.values()].map((t) => ({ kind: "held" as const, d: `M${out},${y} C${out + bend},${y} ${edge - bend},${t.y} ${edge},${t.y} L${t.x},${t.y}`, end: [t.x, t.y] as [number, number] })),
      ]);
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(board);
    for (const el of board.querySelectorAll(".slip")) observer.observe(el);
    board.addEventListener("animationend", draw);
    return () => {
      observer.disconnect();
      board.removeEventListener("animationend", draw);
    };
  }, [svg, marks, mark, lost, redraw]);
  return threads;
}
