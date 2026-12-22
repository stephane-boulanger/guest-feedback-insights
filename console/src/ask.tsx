// The Agent view, the site's first screen: one recorded question on the board, then how the agent did over all of them.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentView } from "../../src/agent/report.ts";
import type { InsightReview, Insights } from "../../src/insights/aggregate.ts";
import { Board } from "./board.tsx";
import { Card } from "./charts.tsx";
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

const usd = (v: number) => `$${v.toFixed(4)}`;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

interface AskProps {
  data: Insights;
  /** The chosen question, null for the first one. The console keeps it while other views are open. */
  question: string | null;
  onQuestion: (id: string) => void;
  onOpen: (r: InsightReview) => void;
}

export function Ask(props: AskProps) {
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
  const languages = useMemo(() => new Set(props.data.reviews.map((r) => r.language).filter(Boolean)).size, [props.data]);
  return (
    <>
      <div className="claim">
        <h1>
          <span>An AI agent answers.</span> <span>Code checks its evidence.</span>
        </h1>
        <p className="lead">A demo on invented reviews of {props.data.hotels.length} invented hotels, in {languages} languages.</p>
      </div>
      {load.state === "loading" ? (
        <p className="status" role="status">
          Loading the agent&apos;s recorded runs…
        </p>
      ) : load.state === "error" ? (
        <div className="status error" role="alert">
          <p>The agent&apos;s runs could not be loaded ({load.message}). Check your connection, then try again.</p>
          <button type="button" onClick={fetchAgent}>
            Try again
          </button>
        </div>
      ) : (
        <AskView v={load.data} {...props} />
      )}
    </>
  );
}

function AskView({ v, data, question, onQuestion, onOpen }: AskProps & { v: AgentView }) {
  const selected = question ?? v.questions[0]?.id ?? "";
  const q = v.questions.find((x) => x.id === selected);
  const passed = v.questions.filter((x) => x.passed).length;
  const met = v.checks.filter((c) => c.pass).length;
  const cost = v.questions.reduce((s, x) => s + x.run.cost_usd, 0);
  const openById = (id: string) => {
    const review = data.reviews.find((r) => r.id === id);
    if (review) onOpen(review);
  };
  const picker = (
    <label className="question-picker">
      <span>
        Choose a question ({v.questions.findIndex((x) => x.id === selected) + 1} of {v.questions.length})
      </span>
      <select value={selected} onChange={(e) => onQuestion(e.target.value)}>
        {v.questions.map((x) => (
          <option key={x.id} value={x.id}>
            {KIND_LABEL[x.kind]}: {x.question}
          </option>
        ))}
      </select>
    </label>
  );
  if (!q) return <p className="empty">No recorded question.</p>;
  return (
    <>
      <Board key={q.id} q={q} data={data} picker={picker} onReview={openById} />
      <Card id="run-title" title="This run, and all of them" subtitle={`Recorded with ${v.chosen.model}, then replayed here. The check runs in your browser.`}>
        <ul className="checks">
          {q.passed ? (
            <Check state="pass">Every eval check for this question passes</Check>
          ) : (
            <Check state="warn">Eval check missed: {q.failures.join("; ")}</Check>
          )}
          <Check state="info">
            {plural(q.run.tool_calls, "tool call")} · {plural(q.run.model_calls, "model call")} · {usd(q.run.cost_usd)} · {seconds(q.run.latency_ms)}
          </Check>
        </ul>
        <h3 className="ask-totals">Over the {v.questions.length} eval questions</h3>
        <div className="stats">
          <Stat label="Questions passing every eval check" value={`${passed} of ${v.questions.length}`} />
          <Stat label="Written thresholds met" value={`${met} of ${v.checks.length}`} />
          <Stat label="Median tool calls" value={v.checks.find((c) => c.name.startsWith("Median tool calls"))?.value ?? "–"} />
          <Stat label={`Cost of the ${v.questions.length} questions`} value={usd(cost)} />
        </div>
        <details className="table-view ask-scope">
          <summary>What exactly the code checks</summary>
          <p className="meta">
            Every cited review was returned by a tool; every number in digits appears in a tool result or the question
            (except a week named as such, or the 12-week period); every passage of words in double or curly quotes is found word
            for word in a guest&apos;s text, and in the first review cited after it before the next quote or blank line, when
            there is one; no personal data that the masking rules detect; no word from a short list, such as
            &ldquo;mostly&rdquo;, that stands for a count without giving it; at least one figure, quote or cited review,
            unless the agent declines the question; and, once the answer writes the number of urgent reviews in digits just
            before the word (&ldquo;11 urgent reviews&rdquo;) and names some, every one of them, when a tool returned the full
            list. These are evidence checks, not proof that each sentence is right: on a new question, a person still has to
            read the answer.
          </p>
        </details>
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
    </div>
  );
}
