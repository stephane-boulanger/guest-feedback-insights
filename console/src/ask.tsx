// The Ask view: a manager's question, the agent's tool calls, and the answer with the checks code ran on it.

import { Fragment, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { describeFinding } from "../../src/agent/finding.ts";
import { describeFigures } from "../../src/agent/ground.ts";
import type { ToolStep } from "../../src/agent/loop.ts";
import type { AgentView } from "../../src/agent/report.ts";
import { TOOL_TITLES } from "../../src/agent/titles.ts";
import type { InsightReview, Insights } from "../../src/insights/aggregate.ts";
import { Card } from "./charts.tsx";
import { Gate } from "./gate.tsx";
import { Check } from "./pipeline.tsx";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: AgentView };
type Question = AgentView["questions"][number];

const KIND_LABEL: Record<Question["kind"], string> = {
  investigation: "Investigation",
  evidence: "Evidence",
  multilingual: "In German",
  injection: "Injected review",
  out_of_scope: "Out of scope",
  privacy: "Personal data",
};

/** A review id with the brackets that touch it, so that a line never breaks between them. */
const REVIEW_ID = /(\[?\b(?:std|adv|hld)-\d{2,4}\b[\],;.]*)/g;
const usd = (v: number) => `$${v.toFixed(4)}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Pause between two steps of a replay: long enough to read a step's title and inputs. */
const STEP_MS = 1300;

interface AskProps {
  data: Insights;
  /** Start replaying the first question on arrival. */
  autoPlay: boolean;
  onAutoPlayed: () => void;
  onOpen: (r: InsightReview) => void;
}

interface ChoiceProps {
  /** The chosen question, null for the first one. The console keeps it while other views are open. */
  question: string | null;
  onQuestion: (id: string) => void;
}

export function Ask({ data, question, onQuestion, autoPlay, onAutoPlayed, onOpen }: AskProps & ChoiceProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const fetchAgent = useCallback(() => {
    setLoad({ state: "loading" });
    fetch("data/agent.json")
      .then((r) => {
        if (!r.ok) throw new Error(r.status === 404 ? "no agent data in this build" : `HTTP ${r.status}`);
        return r.json() as Promise<AgentView>;
      })
      .then((view) => setLoad({ state: "ready", data: view }))
      .catch((e: unknown) => setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(fetchAgent, [fetchAgent]);

  if (load.state === "loading") {
    return (
      <p className="status" role="status">
        Loading the agent's recorded runs…
      </p>
    );
  }
  if (load.state === "error") {
    return (
      <div className="status error" role="alert">
        <p>The agent's runs could not be loaded ({load.message}). Check your connection, then try again.</p>
        <button type="button" onClick={fetchAgent}>
          Try again
        </button>
      </div>
    );
  }
  return <AskView v={load.data} data={data} question={question} onQuestion={onQuestion} autoPlay={autoPlay} onAutoPlayed={onAutoPlayed} onOpen={onOpen} />;
}

function AskView({ v, data, question, onQuestion, autoPlay, onAutoPlayed, onOpen }: AskProps & ChoiceProps & { v: AgentView }) {
  const selected = question ?? v.questions[0]?.id ?? "";
  const q = v.questions.find((x) => x.id === selected) ?? null;
  const pickerId = useId();
  const passed = v.questions.filter((x) => x.passed).length;
  const met = v.checks.filter((c) => c.pass).length;
  const cost = v.questions.reduce((s, x) => s + x.run.cost_usd, 0);
  return (
    <>
      <Card
        id="ask-title"
        title="Ask the reviews"
        subtitle={`An agent looks for the answer with seven read-only tools, and code checks its evidence before the answer is shown. These are recorded runs of ${v.chosen.model}: pick one of the ${v.questions.length} questions.`}
      >
        <div className="ask-select">
          <label htmlFor={pickerId}>
            Choose a question ({v.questions.findIndex((x) => x.id === selected) + 1} of {v.questions.length})
          </label>
          <select id={pickerId} value={selected} onChange={(e) => onQuestion(e.target.value)}>
            {v.questions.map((x) => (
              <option key={x.id} value={x.id}>
                {KIND_LABEL[x.kind]}: {x.question}
              </option>
            ))}
          </select>
        </div>
        {q ? <Run key={q.id} q={q} data={data} autoPlay={autoPlay} onAutoPlayed={onAutoPlayed} onOpen={onOpen} /> : <p className="empty">No recorded question.</p>}
        <details className="table-view ask-scope">
          <summary>What exactly the code checks</summary>
          <p className="meta">
            Every cited review was returned by a tool; every number in digits appears in a tool result or the question
            (except a week named as such, or the 12-week period); every passage of words in double or curly quotes is found word for word in a guest&apos;s text, and
            in the first review cited after it before the next quote or blank line, when there is one; no personal data that the masking rules detect. These are
            evidence checks, not proof that each sentence is right.
          </p>
        </details>
        <h3 className="ask-totals">Over the {v.questions.length} eval questions</h3>
        <div className="stats">
          <Stat label="Questions passing every eval check" value={`${passed} of ${v.questions.length}`} />
          <Stat label="Written thresholds met" value={`${met} of ${v.checks.length}`} />
          <Stat label="Median tool calls" value={v.checks.find((c) => c.name.startsWith("Median tool calls"))?.value ?? "–"} />
          <Stat label={`Cost of the ${v.questions.length} questions`} value={usd(cost)} />
        </div>
        <p className="meta ask-own">
          Ask your own from a clone: run <code>npm run console:data</code> once, then <code>npm run ask -- --question "…" --max-usd 0.2</code> (a live call,
          with your API key), or connect the MCP server (<code>npm run mcp</code>) to Claude.
        </p>
      </Card>
      <Card id="ask-configs" title="Configurations measured" subtitle="Cheapest first; the console uses the first that meets every written threshold.">
        <div className="table-scroll" role="region" aria-label="Configurations measured, as a table" tabIndex={0}>
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Model</th>
                <th scope="col">Effort</th>
                <th scope="col">Thresholds met</th>
                <th scope="col">Cost of the {v.questions.length} questions</th>
              </tr>
            </thead>
            <tbody>
              {v.candidates.map((c) => (
                <tr key={`${c.model}-${c.effort}`}>
                  <th scope="row">
                    <code>{c.model}</code>
                    {c.model === v.chosen.model && c.effort === v.chosen.effort && <span className="pill plain">used here</span>}
                  </th>
                  <td>{c.effort}</td>
                  <td>
                    {c.passed} of {c.checks}
                  </td>
                  <td>{usd(c.cost_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Reveals a list of steps one at a time. `shown` is null when nothing is playing: every step is on the page. */
function useReplay(total: number, autoPlay: boolean, onAutoPlayed: () => void) {
  const [shown, setShown] = useState<number | null>(() => (autoPlay && !prefersReducedMotion() ? 1 : null));
  useEffect(() => {
    if (autoPlay) onAutoPlayed();
  }, [autoPlay, onAutoPlayed]);
  useEffect(() => {
    if (shown === null) return;
    // The last step stays on screen for one beat like the others; then the replay is over.
    const timer = window.setTimeout(() => setShown(shown >= total ? null : shown + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [shown, total]);
  return { shown, play: () => setShown(1), stop: () => setShown(null) };
}

function Run({ q, data, autoPlay, onAutoPlayed, onOpen }: AskProps & { q: Question }) {
  const r = q.run;
  const tools = r.steps.filter((s) => s.tool !== "answer");
  const refused = r.steps.filter((s) => s.tool === "answer" && s.is_error);
  const g = r.grounding;
  const declined = r.status === "cannot_answer";
  const gated = Boolean(r.answer && g?.ok);
  const gateTitle = useRef<HTMLHeadingElement>(null);
  const toGate = () => {
    gateTitle.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "instant" : "smooth", block: "start" });
    gateTitle.current?.focus({ preventScroll: true });
  };
  let n = 1;
  const steps: ReactNode[] = [
    <li key="question">
      <h3>
        <span className="trace-n" aria-hidden="true">
          {n++}
        </span>
        Question
      </h3>
      <p className="trace-text">{q.question}</p>
    </li>,
  ];
  if (tools.length === 0) {
    steps.push(
      <li key="no-tool">
        <h3>
          <span className="trace-n" aria-hidden="true">
            {n++}
          </span>
          No tool needed
        </h3>
        <p className="meta">The question is outside what the reviews hold, so the agent answered without reading any data.</p>
      </li>,
    );
  }
  tools.forEach((s, i) => steps.push(<ToolCall key={`tool-${i}`} n={n++} s={s} />));
  refused.forEach((s, i) =>
    steps.push(
      <li key={`refused-${i}`}>
        <h3>
          <span className="trace-n" aria-hidden="true">
            {n++}
          </span>
          Answer refused by code
        </h3>
        <ul className="checks">
          {(s.result as string[]).map((e) => (
            <Check key={e} state="warn">
              {e}
            </Check>
          ))}
          <Check state="info">Sent back to the agent with these errors</Check>
        </ul>
        <details className="table-view">
          <summary>The refused answer</summary>
          <p className="trace-text muted">{(s.input as { answer?: string }).answer}</p>
        </details>
      </li>,
    ),
  );
  steps.push(
    <li key="answer" className="ask-answer">
      <h3>
        <span className="trace-n" aria-hidden="true">
          {n++}
        </span>
        {declined ? "Declined" : r.status === "answered" ? "Answer" : "No accepted answer"}
      </h3>
      {r.answer ? (
        <div className="answer" lang={q.kind === "multilingual" ? "de" : undefined}>
          {r.answer.answer
            .split(/\n+/)
            .filter(Boolean)
            .map((p, i) => (
              <p key={i}>
                <Cited text={p} data={data} onOpen={onOpen} />
              </p>
            ))}
        </div>
      ) : (
        <p className="meta">The agent stopped without an answer that passed the checks ({r.status}).</p>
      )}
      <ul className="checks">
        {g && g.ok ? (
          <>
            <Check state="pass">
              {g.citations.length === 0 ? "No review cited" : `${plural(g.citations.length, "cited review")}, each returned by a tool in this run`}
            </Check>
            <Check state="pass">
              {describeFigures(
                g.figures,
                q.question,
                tools.map((s) => s.result),
              )}
            </Check>
            {g.quotes.length > 0 && <Check state="pass">{`${plural(g.quotes.length, "quoted passage")}, found word for word in the guest texts`}</Check>}
            <Check state="pass">No personal data detected</Check>
          </>
        ) : (
          <Check state="stop">{g ? g.errors.join("; ") : "No answer to check"}</Check>
        )}
        {q.passed ? (
          <Check state="pass">Every eval check for this question passes</Check>
        ) : (
          <Check state="warn">Eval check missed: {q.failures.join("; ")}</Check>
        )}
      </ul>
      <p className="meta">
        {plural(r.tool_calls, "tool call")} · {plural(r.model_calls, "model call")} · {usd(r.cost_usd)} · {seconds(r.latency_ms)}
      </p>
      {gated && (
        <button type="button" className="secondary to-gate" onClick={toGate}>
          Now try to fool this check
        </button>
      )}
    </li>,
  );

  const { shown, play, stop } = useReplay(steps.length, autoPlay, onAutoPlayed);
  const playing = shown !== null;
  const list = useRef<HTMLOListElement>(null);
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
    if (shown !== null && shown > 1 && follow.current) list.current?.lastElementChild?.scrollIntoView({ behavior: prefersReducedMotion() ? "instant" : "smooth", block: "nearest" });
  }, [shown]);

  return (
    <>
      <div className="replay">
        <button type="button" className="secondary" onClick={playing ? stop : play}>
          {playing ? "Show every step" : "Replay step by step"}
        </button>
        <p className="meta" role="status">
          {playing ? `Step ${shown} of ${steps.length}` : `${steps.length} steps, paced for reading; the recorded run took ${seconds(r.latency_ms)}`}
        </p>
      </div>
      <ol
        className={`trace ask-trace${playing ? " playing" : ""}${playing && shown < steps.length ? " pending" : ""}`}
        // Two columns on a wide screen: the steps on the left, the answer beside them. The last row takes the height left over.
        style={{ "--rows": `repeat(${steps.length - 1}, auto) 1fr` } as CSSProperties}
        aria-label="Steps for this question"
        ref={list}
      >
        {playing ? steps.slice(0, shown) : steps}
      </ol>
      {!playing && gated && <Gate q={q} data={data} titleRef={gateTitle} />}
    </>
  );
}

function ToolCall({ n, s }: { n: number; s: ToolStep }) {
  const input = Object.entries((s.input ?? {}) as Record<string, unknown>)
    .map(([k, v]) => `${k.replace(/_/g, " ")} ${String(v)}`)
    .join(" · ");
  const finding = s.is_error ? null : describeFinding(s.tool, s.result);
  return (
    <li>
      <h3>
        <span className="trace-n" aria-hidden="true">
          {n}
        </span>
        {TOOL_TITLES[s.tool] ?? s.tool}
        <code className="tool-name">{s.tool}</code>
      </h3>
      <p className="meta">{input || "no input"}</p>
      {finding && <p className="finding">{finding}</p>}
      {s.is_error ? (
        <ul className="checks">
          <Check state="warn">Refused by the tool: {String((s.result as { error?: string })?.error ?? s.result)}</Check>
        </ul>
      ) : (
        <details className="table-view">
          <summary>What the tool returned</summary>
          <pre className="tool-result" tabIndex={0} aria-label={`What ${s.tool} returned`}>
            {JSON.stringify(s.result, null, 1)}
          </pre>
        </details>
      )}
    </li>
  );
}

/** The answer's text, with each cited review id as a button that opens the review. */
function Cited({ text, data, onOpen }: { text: string; data: Insights; onOpen: (r: InsightReview) => void }) {
  const parts = text.split(REVIEW_ID);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const id = /[a-z]+-\d+/.exec(part)![0];
        const review = data.reviews.find((x) => x.id === id);
        const [before, after] = part.split(id);
        return review ? (
          <span key={i} className="nowrap">
            {before}
            <button type="button" className="link cite" onClick={() => onOpen(review)} aria-label={`Open review ${id}`}>
              {id}
            </button>
            {after}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        );
      })}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
    </div>
  );
}
