// The Evals view: the latest offline evaluation report, model against the keyword baseline.

import { useCallback, useEffect, useState } from "react";
import { formatCheckValue } from "../../src/evals/format.ts";
import { HEADLINE_METRICS, type EvalCheckRow, type EvalMetricRow, type EvalView, type ModelChoice } from "../../src/insights/eval-view.ts";
import { Card } from "./charts.tsx";

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: EvalView };

const two = (v: number | null) => (v === null ? "–" : v.toFixed(2));
const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

export function Evals() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const fetchReport = useCallback(() => {
    setLoad({ state: "loading" });
    fetch("data/evals.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<EvalView>;
      })
      .then((data) => setLoad({ state: "ready", data }))
      .catch((e: unknown) => setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(fetchReport, [fetchReport]);

  if (load.state === "loading") {
    return (
      <p className="status" role="status">
        Loading the evaluation report…
      </p>
    );
  }
  if (load.state === "error") {
    return (
      <div className="status error" role="alert">
        <p>The evaluation report could not be loaded ({load.message}). Check your connection, then try again.</p>
        <button type="button" onClick={fetchReport}>
          Try again
        </button>
      </div>
    );
  }
  return <Report v={load.data} />;
}

function Report({ v }: { v: EvalView }) {
  const evaluable = v.checks.filter((c) => c.pass !== null);
  const met = evaluable.filter((c) => c.pass).length;
  const modelName = v.model ?? "Model";
  return (
    <>
      <Card
        id="evals-title"
        main
        title="Evaluation report"
        subtitle={
          v.llm_available
            ? `${v.model} · effort ${v.effort} · prompt ${v.prompt_version} · replayed from the committed recordings, no network. Covers the whole data set.`
            : `Keyword baseline only: the model's figures appear once its recorded run is committed (${v.missing_recordings} reviews have no recording yet). Covers the whole data set.`
        }
      >
        {v.llm_available && (
          <div className="stats">
            <Stat label="Written thresholds met" value={`${met} of ${evaluable.length}`} />
            <Stat label="Cost per review" value={v.operations.mean_usd === null ? "–" : `$${v.operations.mean_usd.toFixed(4)}`} />
            <Stat label="Latency, 95th percentile" value={v.operations.p95_ms === null ? "–" : `${(v.operations.p95_ms / 1000).toFixed(1)} s`} />
            <Stat label="Standard reviews sent to a person" value={percent(v.operations.queue_rate)} note={v.checks.find((c) => c.id === "queue_rate")?.detail.replace("/", " of ")} />
          </div>
        )}
        <Compare rows={HEADLINE_METRICS.map((id) => v.metrics.find((m) => m.id === id)!).filter(Boolean)} modelName={modelName} />
      </Card>

      {v.choice && v.choice.models.length > 1 && <Choice c={v.choice} />}

      <Card id="metrics-title" title="Every metric" subtitle="Same reviews, same labels, both systems behind the same local guards">
        <div className="table-scroll" role="region" aria-label="Every metric, as a table" tabIndex={0}>
          <table className="data-table">
            <caption className="sr-only">Every metric, keyword baseline against the model</caption>
            <thead>
              <tr>
                <th scope="col">Metric</th>
                <th scope="col">Reviews</th>
                <th scope="col" className="num">
                  Keyword baseline
                </th>
                <th scope="col" className="num">
                  {modelName}
                </th>
              </tr>
            </thead>
            <tbody>
              {v.metrics.map((m) => (
                <tr key={m.id}>
                  <th scope="row">{m.label}</th>
                  <td>{m.population}</td>
                  <td className="num">{two(m.baseline)}</td>
                  <td className="num">{v.llm_available ? two(m.model) : "pending"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {v.checks.length > 0 && (
        <Card id="checks-title" title="Written thresholds" subtitle="Set before any model call; a miss stays a miss and is explained in the report">
          <div className="table-scroll" role="region" aria-label="Thresholds and results, as a table" tabIndex={0}>
            <table className="data-table">
              <caption className="sr-only">Thresholds and results</caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col" className="num">
                    Value
                  </th>
                  <th scope="col">Threshold</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                {v.checks.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      {c.metric}
                      {c.detail && <span className="cell-note">{c.detail}</span>}
                    </th>
                    <td className="num">{formatCheckValue(c.value, "–", c.threshold)}</td>
                    <td>{c.threshold}</td>
                    <td>
                      <Result pass={c.pass} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}

function Choice({ c }: { c: ModelChoice }) {
  const top = Math.max(...c.models.map((m) => m.usd_per_1000 ?? 0));
  const missed = c.models.filter((m) => m.misses.length > 0);
  return (
    <Card
      id="choice-title"
      title={`${c.models.length} models, one rule`}
      subtitle={`The same ${c.reviews} reviews, prompt ${c.prompt_version}, effort ${c.effort} and validator for each. Rule set before the runs: keep the cheapest model that passes every threshold.`}
    >
      <div className="table-scroll" role="region" aria-label="Models compared, as a table" tabIndex={0}>
        <table className="data-table choice-table">
          <caption className="sr-only">Models compared on the same reviews, cheapest first</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" className="num">
                Thresholds met
              </th>
              <th scope="col" className="num">
                Hold-out theme F1
              </th>
              <th scope="col" className="num">
                Sentiment accuracy
              </th>
              <th scope="col">Model cost per 1,000 reviews sent</th>
              <th scope="col" className="num">
                Latency p95
              </th>
            </tr>
          </thead>
          <tbody>
            {c.models.map((m) => (
              <tr key={m.model} className={m.model === c.chosen ? "chosen" : undefined}>
                <th scope="row">
                  <code>{m.model}</code>
                  {m.model === c.chosen && <span className="chosen-tag">Chosen</span>}
                </th>
                <td className="num">
                  {m.passed} of {m.checks}
                </td>
                <td className="num">{two(m.themes_holdout)}</td>
                <td className="num">{two(m.sentiment)}</td>
                <td>
                  <span className="cost-cell">
                    <span className="cost-track" aria-hidden="true">
                      <span className="bar model" style={{ width: `${top > 0 ? Math.max(((m.usd_per_1000 ?? 0) / top) * 100, 1) : 0}%` }} />
                    </span>
                    {m.usd_per_1000 === null ? "–" : `$${m.usd_per_1000.toFixed(2)}`}
                  </span>
                </td>
                <td className="num">{m.p95_ms === null ? "–" : `${(m.p95_ms / 1000).toFixed(1)} s`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="choice-note">
        {c.chosen ? (
          <>
            <code>{c.chosen}</code> is the cheapest model that passes every threshold.
          </>
        ) : (
          "No model passes every threshold."
        )}{" "}
        {missed.map((m) => `${m.model} missed ${m.misses.map((x) => `${x.metric.charAt(0).toLowerCase()}${x.metric.slice(1)} (${x.detail})`).join("; ")}.`).join(" ")}
      </p>
    </Card>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {note && <p className="stat-note">{note}</p>}
    </div>
  );
}

function Result({ pass }: { pass: EvalCheckRow["pass"] }) {
  if (pass === null) return <span className="result na">– Not evaluable</span>;
  return pass ? <span className="result met">✓ Met</span> : <span className="result missed">✗ Missed</span>;
}

/** Headline comparison: two thin bars per metric on a 0 to 1 scale, values written next to them. */
function Compare({ rows, modelName }: { rows: EvalMetricRow[]; modelName: string }) {
  return (
    <figure className="compare">
      <figcaption>
        <span className="key baseline">Keyword baseline</span>
        <span className="key model">{modelName}</span>
      </figcaption>
      {rows.map((m) => (
        <div className="compare-row" key={m.id}>
          <p className="compare-label">
            {m.label}, {m.population}
          </p>
          <Bar value={m.baseline} kind="baseline" />
          <Bar value={m.model} kind="model" />
        </div>
      ))}
    </figure>
  );
}

function Bar({ value, kind }: { value: number | null; kind: "baseline" | "model" }) {
  const who = kind === "baseline" ? "Keyword baseline" : "Model";
  if (value === null) {
    return <p className="compare-pending">{who}: pending the recorded run</p>;
  }
  return (
    <div className="compare-bar">
      {/* The track holds the scale, the number sits outside it: 0.85 and 1.00 never draw the same length. */}
      <span className="compare-track" aria-hidden="true">
        <span className={`bar ${kind}`} style={{ width: `${Math.max(value, 0.005) * 100}%` }} />
      </span>
      <span className="compare-value">
        <span className="sr-only">{who}: </span>
        {value.toFixed(2)}
      </span>
    </div>
  );
}
