import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  alerts,
  analysed,
  awaitingReview,
  formatDay,
  inScope,
  kpis,
  negativeHeat,
  QUEUE_REASON_LABELS,
  queueReasonCounts,
  reviewQueue,
  themeBalance,
  weekLabel,
  weeklyNegativeShare,
  type Filter,
  type InsightReview,
  type Insights,
} from "../../src/insights/aggregate.ts";
import type { ThemeId } from "../../src/taxonomy.ts";
import { Card, Heatmap, TableView, ThemeBars, WeeklyChart } from "./charts.tsx";
import { Ask } from "./ask.tsx";
import { Evals } from "./evals.tsx";
import { Pipeline, RichText } from "./pipeline.tsx";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "pipeline", label: "Pipeline" },
  { id: "ask", label: "Ask" },
  { id: "themes", label: "Themes" },
  { id: "alerts", label: "Alerts" },
  { id: "queue", label: "Review queue" },
  { id: "digest", label: "Weekly digest" },
  { id: "evals", label: "Evals" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const REPO_URL = "https://github.com/stephane-boulanger/guest-feedback-insights";

const PERIODS = [
  { id: "all", label: "All 12 weeks", weeks: 12 },
  { id: "8", label: "Last 8 weeks", weeks: 8 },
  { id: "4", label: "Last 4 weeks", weeks: 4 },
  { id: "1", label: "Last week", weeks: 1 },
] as const;

type Load = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; data: Insights };

const tabFromHash = (): TabId => {
  const id = window.location.hash.slice(1);
  return TABS.some((t) => t.id === id) ? (id as TabId) : "overview";
};

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

export function App() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const fetchData = useCallback(() => {
    setLoad({ state: "loading" });
    fetch("data/insights.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<Insights>;
      })
      .then((data) => setLoad({ state: "ready", data }))
      .catch((e: unknown) => setLoad({ state: "error", message: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(fetchData, [fetchData]);

  return (
    <>
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          // Move the focus without touching the URL: the hash names the active tab.
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true" />
          <div>
            <p className="product">Guest Feedback Insights</p>
            <p className="tagline">Multilingual guest reviews: masked, classified, checked</p>
          </div>
        </div>
        <div className="top-actions">
          <a className="source-link" href={REPO_URL}>
            Source on GitHub
          </a>
          <ThemeSelect />
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        {load.state === "loading" && (
          <p className="status" role="status">
            Loading the insights…
          </p>
        )}
        {load.state === "error" && (
          <div className="status error" role="alert">
            <p>The insights could not be loaded ({load.message}). Check your connection, then try again.</p>
            <button type="button" onClick={fetchData}>
              Try again
            </button>
          </div>
        )}
        {load.state === "ready" && <Console data={load.data} />}
      </main>
      <footer className="foot">
        <p>
          Every review, guest and hotel here is invented. Code hides the personal data it recognises before any model call,
          and computes the figures. Trends and complaint shares count classified reviews only; the alerts also include urgent
          reviews waiting for a person.
        </p>
      </footer>
    </>
  );
}

function ThemeSelect() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? "system");
  const change = (value: string) => {
    setTheme(value);
    if (value === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = value;
    try {
      if (value === "system") localStorage.removeItem("gfi-theme");
      else localStorage.setItem("gfi-theme", value);
    } catch {
      /* private mode: the choice lasts for the visit */
    }
  };
  return (
    <label className="theme-select">
      <span>Theme</span>
      <select value={theme} onChange={(e) => change(e.target.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

function Console({ data }: { data: Insights }) {
  const [tab, setTab] = useState<TabId>(tabFromHash);
  // These views cover the whole data set: they state their scope where the others have their filters.
  const wholeDataSet = tab === "ask" || tab === "digest" || tab === "evals";
  const [hotel, setHotel] = useState("all");
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["id"]>("all");
  const [openReview, setOpenReview] = useState<InsightReview | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const lastWeek = data.period.week_starts.length;

  useEffect(() => {
    // Back and forward: a dialog belongs to the view it was opened from, so it closes with it.
    const onHash = () => {
      const id = tabFromHash();
      // The focus follows the view shown, once an open dialog has closed: the next arrow key starts from its tab.
      const inside = document.activeElement?.closest("[role=tab], [role=tabpanel], dialog");
      setOpenReview(null);
      setTab(id);
      if (inside) requestAnimationFrame(() => document.getElementById(`tab-${id}`)?.focus({ preventScroll: true }));
    };
    window.addEventListener("popstate", onHash);
    return () => window.removeEventListener("popstate", onHash);
  }, []);

  const span = PERIODS.find((p) => p.id === period)!.weeks;
  const filter: Filter = { hotel, fromWeek: Math.max(1, lastWeek - span + 1), toWeek: lastWeek };
  const previous: Filter = { hotel, fromWeek: Math.max(1, filter.fromWeek - span), toWeek: filter.fromWeek - 1 };
  // A few hundred reviews: filtering on every render is cheaper than caching it.
  const scoped = data.reviews.filter((r) => inScope(r, filter));
  const before = data.reviews.filter((r) => inScope(r, previous));

  const hotelName = useCallback((id: string) => data.hotels.find((h) => h.id === id)?.name ?? id, [data]);
  const labelOf = useCallback((t: ThemeId) => data.themes.find((x) => x.id === t)?.label ?? t, [data]);
  const weekName = useCallback((w: number) => weekLabel(data, w), [data]);

  const k = kpis(scoped);
  const kBefore = previous.toWeek >= 1 ? kpis(before) : null;
  const alertList = alerts(scoped);
  const queue = reviewQueue(scoped);

  // Set by the welcome card, so the first run plays once on arrival; opening the tab itself never starts a replay.
  const [askReplay, setAskReplay] = useState(false);
  const clearAskReplay = useCallback(() => setAskReplay(false), []);
  // Each view shown is a history entry, however it was opened, so the browser's Back button returns to the one before.
  const select = (id: TabId) => {
    setAskReplay(false);
    setTab(id);
    try {
      if (tabFromHash() !== id) history.pushState(null, "", `#${id}`);
    } catch {
      /* Safari refuses more than 100 entries in 10 seconds (an arrow key held down): the view still changes. */
    }
  };
  // Set when a dialog hands a review to the pipeline view; the view moves the focus to its trace once, then clears it,
  // so a later visit or a filter change leaves the focus where the user put it.
  const [traceFocus, setTraceFocus] = useState(false);
  const clearTraceFocus = useCallback(() => setTraceFocus(false), []);
  const trace = (id: string) => {
    setOpenReview(null);
    setTraceId(id);
    setTraceFocus(true);
    select("pipeline");
  };

  // The welcome card unmounts with its view, so the focus moves to the tab it opened instead of falling back to the page.
  const open = (id: TabId) => {
    select(id);
    document.getElementById(`tab-${id}`)?.focus();
  };
  // Kept here so the Ask view finds the chosen question again after a visit to another one.
  const [question, setQuestion] = useState<string | null>(null);
  const watchAgent = () => {
    setQuestion(null);
    open("ask");
    setAskReplay(true);
  };

  return (
    <>
      <div className="intro">
        <div>
          <h1>{data.group}</h1>
          <p className="subtitle">
            Invented hotel group · {data.hotels.length} hotels · {formatDay(data.period.week_starts[wholeDataSet ? 0 : filter.fromWeek - 1]!)} to{" "}
            {formatDay(addDays(data.period.week_starts[lastWeek - 1]!, 6))}
          </p>
        </div>
        <SourceBadge data={data} />
      </div>

      {wholeDataSet ? (
        <p className="filters scope">
          Scope: all {data.hotels.length} hotels, {lastWeek} weeks
        </p>
      ) : (
        <form className="filters" aria-label="Filters" onSubmit={(e) => e.preventDefault()}>
          <label>
            <span>Period</span>
            <select value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
              {PERIODS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Hotel</span>
            <select value={hotel} onChange={(e) => setHotel(e.target.value)}>
              <option value="all">All hotels</option>
              {data.hotels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
        </form>
      )}

      <Tabs tab={tab} onSelect={select} counts={{ alerts: alertList.length, queue: queue.length }} />

      <div className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} key={`${tab}-${hotel}-${period}`}>
        {tab === "overview" && <Welcome data={data} onReplay={watchAgent} onSelect={open} />}
        {tab === "overview" && (
          <Overview k={k} kBefore={kBefore} span={span} scoped={scoped} filter={filter} weekName={weekName} alertList={alertList} hotelName={hotelName} onOpen={setOpenReview} onAll={() => open("alerts")} />
        )}
        {tab === "pipeline" && (
          <Pipeline data={data} scoped={scoped} traceId={traceId} focusTrace={traceFocus} onTraceFocused={clearTraceFocus} onTrace={setTraceId} labelOf={labelOf} hotelName={hotelName} alerts={alertList.length} />
        )}
        {tab === "ask" && <Ask data={data} question={question} onQuestion={setQuestion} autoPlay={askReplay} onAutoPlayed={clearAskReplay} onOpen={setOpenReview} />}
        {tab === "themes" && <Themes data={data} scoped={scoped} filter={filter} labelOf={labelOf} weekName={weekName} hotelName={hotelName} onOpen={setOpenReview} />}
        {tab === "alerts" && <AlertList list={alertList} hotelName={hotelName} labelOf={labelOf} onOpen={setOpenReview} />}
        {tab === "queue" && <Queue scoped={scoped} queue={queue} hotelName={hotelName} onOpen={setOpenReview} />}
        {tab === "digest" && <Digest data={data} />}
        {tab === "evals" && <Evals />}
      </div>

      <ReviewDialog review={openReview} hotelName={hotelName} labelOf={labelOf} onClose={() => setOpenReview(null)} onTrace={trace} />
    </>
  );
}

function SourceBadge({ data }: { data: Insights }) {
  const s = data.source;
  return s.kind === "llm" ? (
    <p className="badge">
      <span className="wide-only">Classified by </span>
      <code>{s.model}</code>
      <span className="wide-only">
        {" "}
        · effort {s.effort} · prompt {s.prompt_version}
      </span>{" "}
      · replayed offline
    </p>
  ) : (
    <p className="badge warn">
      <span aria-hidden="true">◐ </span>Demo data from the keyword baseline: no model recordings in this build
    </p>
  );
}

function Tabs({ tab, onSelect, counts }: { tab: TabId; onSelect: (t: TabId) => void; counts: { alerts: number; queue: number } }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const last = TABS.length - 1;
    const next = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (next === null) return;
    e.preventDefault();
    onSelect(TABS[next]!.id);
    refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label="Views">
      {TABS.map((t, i) => {
        const count = t.id === "alerts" ? counts.alerts : t.id === "queue" ? counts.queue : null;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => onSelect(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
            {count !== null && <span className="count">{count}</span>}
          </button>
        );
      })}
    </div>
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

function deltaNote(now: number | null, before: number | null | undefined, span: number) {
  if (now === null || before === null || before === undefined) return "No earlier period to compare";
  const pts = Math.round((now - before) * 100);
  const window = span === 1 ? "the week before" : `the ${span} weeks before`;
  return pts === 0 ? `Unchanged vs ${window}` : `${pts > 0 ? "▲ +" : "▼ −"}${Math.abs(pts)} pts vs ${window}`;
}

/** What a first-time visitor is looking at, and the three views worth opening. */
function Welcome({ data, onReplay, onSelect }: { data: Insights; onReplay: () => void; onSelect: (t: TabId) => void }) {
  // Reviews with no text or too long never reach the model, so the headline counts the ones it read.
  const llm = data.source.kind === "llm";
  const read = llm ? data.reviews.filter((r) => (r.trace?.attempts ?? 0) > 0) : data.reviews;
  return (
    <section className="welcome" aria-labelledby="welcome-title">
      <div>
        <h2 id="welcome-title">
          <span>{read.length} hotel reviews.</span>{" "}
          <span>{llm ? "Claude reads them, code checks every output." : "A keyword baseline reads them."}</span>
        </h2>
        <p>
          Before any model sees a review, code hides the personal data it recognises. Every quote must be found in the review.
          Doubtful results, and reviews in languages other than English, French, German and Spanish, wait for a person.
        </p>
      </div>
      <div className="welcome-actions">
        <button type="button" className="primary" onClick={onReplay}>
          <span aria-hidden="true">▶ </span>Watch the agent investigate
        </button>
        <button type="button" className="secondary" onClick={() => onSelect("pipeline")}>
          Trace one review
        </button>
        <button type="button" className="secondary" onClick={() => onSelect("evals")}>
          See how it is measured
        </button>
      </div>
    </section>
  );
}

function Overview(props: {
  k: ReturnType<typeof kpis>;
  kBefore: ReturnType<typeof kpis> | null;
  span: number;
  scoped: InsightReview[];
  filter: Filter;
  weekName: (w: number) => string;
  alertList: InsightReview[];
  hotelName: (id: string) => string;
  onOpen: (r: InsightReview) => void;
  onAll: () => void;
}) {
  const { k, kBefore, span, scoped, filter, weekName, alertList, hotelName, onOpen, onAll } = props;
  const points = weeklyNegativeShare(scoped, filter.fromWeek, filter.toWeek);
  if (scoped.length === 0) return <p className="empty">No review for this hotel and period.</p>;
  return (
    <>
      <div className="stats">
        <Stat label="Reviews analysed" value={String(k.analysed)} note={`${k.received} received`} />
        <Stat label="With a complaint" value={pct(k.negativeShare)} note={kBefore ? deltaNote(k.negativeShare, kBefore.negativeShare, span) : `${Math.round((k.negativeShare ?? 0) * k.analysed)} of ${k.analysed} reviews`} />
        <Stat label="High-urgency alerts" value={String(k.alerts)} note="Safety, health, threats, legal" />
        <Stat label="In the review queue" value={String(k.queued)} note="Waiting for a person" />
      </div>
      <Card id="weekly-title" title="Share of reviews with a complaint" subtitle="Analysed reviews with at least one negative mention, per week">
        <WeeklyChart points={points} weekName={weekName} />
        <TableView
          caption="Share of reviews with a complaint, per week"
          head={["Week", "Reviews analysed", "With a complaint", "Share"]}
          rows={points.map((p) => [weekName(p.week), p.analysed, p.negative, pct(p.share)])}
        />
      </Card>
      <Card id="latest-alerts" title="Latest high-urgency alerts">
        {alertList.length === 0 ? (
          <p className="empty">No high-urgency review in this period.</p>
        ) : (
          <>
            <ul className="alert-list compact">
              {alertList.slice(0, 3).map((r) => (
                <AlertItem key={r.id} r={r} hotelName={hotelName} onOpen={onOpen} />
              ))}
            </ul>
            {alertList.length > 3 && (
              <button type="button" className="link" onClick={onAll}>
                See all {alertList.length} alerts
              </button>
            )}
          </>
        )}
      </Card>
    </>
  );
}

const FEW_QUOTES = 4;

function Themes(props: {
  data: Insights;
  scoped: InsightReview[];
  filter: Filter;
  labelOf: (t: ThemeId) => string;
  weekName: (w: number) => string;
  hotelName: (id: string) => string;
  onOpen: (r: InsightReview) => void;
}) {
  const { data, scoped, filter, labelOf, weekName, hotelName, onOpen } = props;
  const ids = data.themes.map((t) => t.id);
  const balance = themeBalance(scoped, ids);
  const [selected, setSelected] = useState<ThemeId | null>(balance[0]?.negative ? balance[0].theme : null);
  const heat = negativeHeat(scoped, ids, filter.fromWeek, filter.toWeek);
  const [allQuotes, setAllQuotes] = useState(false);
  // Guests can write the same sentence twice; the list shows it once.
  const mentions = selected
    ? scoped
        .filter((r) => analysed(r))
        .flatMap((r) => r.themes.filter((t) => t.theme === selected).map((t) => ({ r, t })))
        .sort((a, b) => b.r.date.localeCompare(a.r.date))
        .filter(({ t }, i, all) => all.findIndex((x) => x.t.quote === t.quote) === i)
        .slice(0, 12)
    : [];
  return (
    <>
      <Card id="balance-title" title="Complaints and praise by theme" subtitle="Mentions in analysed reviews. Select a theme to read what guests wrote.">
        <ThemeBars rows={balance} labelOf={labelOf} selected={selected} onSelect={setSelected} />
        <TableView caption="Mentions by theme" head={["Theme", "Complaints", "Praise", "Neutral"]} rows={balance.map((b) => [labelOf(b.theme), b.negative, b.positive, b.neutral])} />
      </Card>
      {selected && (
        <Card id="quotes-title" title={`What guests said about ${labelOf(selected).toLowerCase()}`} subtitle="Latest mentions, masked as the model saw them">
          <ul className="quotes" aria-live="polite">
            {mentions.slice(0, allQuotes ? mentions.length : FEW_QUOTES).map(({ r, t }) => (
              <li key={`${r.id}-${t.theme}`}>
                <span className={`pill ${t.polarity}`}>{t.polarity === "negative" ? "Complaint" : t.polarity === "positive" ? "Praise" : "Neutral"}</span>
                <blockquote>“{t.quote}”</blockquote>
                <p className="meta">
                  {hotelName(r.hotel_id)} · {formatDay(r.date)} ·{" "}
                  <button type="button" className="link" onClick={() => onOpen(r)}>
                    Read the review
                  </button>
                </p>
              </li>
            ))}
          </ul>
          {mentions.length > FEW_QUOTES && (
            <button type="button" className="secondary more" aria-expanded={allQuotes} onClick={() => setAllQuotes(!allQuotes)}>
              {allQuotes ? "Show fewer quotes" : `Show ${mentions.length - FEW_QUOTES} more quotes`}
            </button>
          )}
        </Card>
      )}
      <Card id="heat-title" title="Complaints per theme and week" subtitle="Each cell counts complaints; the scale runs from none to the most in view">
        <Heatmap weeks={heat.weeks} cells={heat.cells} max={heat.max} labelOf={labelOf} weekName={weekName} />
        <TableView caption="Complaints per theme and week" head={["Theme", ...heat.weeks.map((w) => `W${w}`)]} rows={heat.cells.map((c) => [labelOf(c.theme), ...c.counts])} />
      </Card>
    </>
  );
}

function AlertItem({ r, hotelName, onOpen }: { r: InsightReview; hotelName: (id: string) => string; onOpen: (r: InsightReview) => void }) {
  const quote = r.themes.find((t) => t.polarity === "negative")?.quote ?? r.themes[0]?.quote;
  return (
    <li className="alert">
      <p className="alert-head">
        <span className="critical">
          <span aria-hidden="true">⚠</span> High urgency
        </span>
        {awaitingReview(r) && <span className="pill neutral">In review</span>}
        <span className="meta">
          {hotelName(r.hotel_id)} · {formatDay(r.date)}
        </span>
      </p>
      {r.summary && <p className="summary">{r.summary}</p>}
      {quote && <blockquote>“{quote}”</blockquote>}
      <button type="button" className="link" onClick={() => onOpen(r)}>
        Read the review <span className="sr-only">from {hotelName(r.hotel_id)}, {formatDay(r.date)}</span>
      </button>
    </li>
  );
}

function AlertList({ list, hotelName, labelOf, onOpen }: { list: InsightReview[]; hotelName: (id: string) => string; labelOf: (t: ThemeId) => string; onOpen: (r: InsightReview) => void }) {
  if (list.length === 0) return <p className="empty">No high-urgency review in this period.</p>;
  const byTheme = new Map<ThemeId, number>();
  for (const r of list) for (const t of r.themes) if (t.polarity === "negative") byTheme.set(t.theme, (byTheme.get(t.theme) ?? 0) + 1);
  return (
    <Card id="alerts-title" title={`${list.length} high-urgency review${list.length === 1 ? "" : "s"}`} subtitle={[...byTheme.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${labelOf(t)} ${n}`).join(" · ")}>
      <ul className="alert-list">
        {list.map((r) => (
          <AlertItem key={r.id} r={r} hotelName={hotelName} onOpen={onOpen} />
        ))}
      </ul>
    </Card>
  );
}

function Queue({ scoped, queue, hotelName, onOpen }: { scoped: InsightReview[]; queue: InsightReview[]; hotelName: (id: string) => string; onOpen: (r: InsightReview) => void }) {
  const reasons = queueReasonCounts(scoped);
  const skipped = scoped.filter((r) => r.status === "skipped").length;
  return (
    <Card id="queue-title" title={`${queue.length} review${queue.length === 1 ? "" : "s"} waiting for a person`} subtitle={`Queued reviews stay out of the trends and complaint shares; one marked high urgency still shows in the alerts.${skipped ? ` ${skipped} empty review${skipped === 1 ? " was" : "s were"} skipped without a model call.` : ""}`}>
      {reasons.length > 0 && (
        <ul className="reason-chips" aria-label="Queue reasons">
          {reasons.map(([q, n]) => (
            <li key={q}>
              {QUEUE_REASON_LABELS[q] ?? q} <strong>{n}</strong>
            </li>
          ))}
        </ul>
      )}
      {queue.length === 0 ? (
        <p className="empty">The queue is empty.</p>
      ) : (
        <div className="table-scroll" role="region" aria-label="Reviews in the queue" tabIndex={0}>
          <table className="queue-table">
            <caption className="sr-only">Reviews in the queue</caption>
            <thead>
              <tr>
                <th scope="col">Received</th>
                <th scope="col">Hotel</th>
                <th scope="col">Why</th>
                <th scope="col">Excerpt (masked)</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((r) => (
                <tr key={r.id}>
                  <td>{formatDay(r.date)}</td>
                  <td>{hotelName(r.hotel_id)}</td>
                  <td>{r.queue_reasons.map((q) => QUEUE_REASON_LABELS[q] ?? q).join(", ")}</td>
                  <td>
                    <button type="button" className="link excerpt" onClick={() => onOpen(r)}>
                      {r.text.length > 110 ? `${r.text.slice(0, 110)}…` : r.text || "(empty)"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Digest({ data }: { data: Insights }) {
  const weeks = data.period.week_starts.length;
  const [week, setWeek] = useState(weeks);
  const [check, setCheck] = useState<{ week: number; state: "checking" | "ok" | "missing"; attempt: number }>({ week, state: "checking", attempt: 0 });
  const file = `digest/week-${String(week).padStart(2, "0")}.html`;
  // The frame shows whatever the server returns, a 404 included: check the file first.
  useEffect(() => {
    let live = true;
    setCheck((c) => ({ ...c, week, state: "checking" }));
    fetch(file, { method: "HEAD", cache: "no-store" })
      .then((r) => live && setCheck((c) => ({ ...c, state: r.ok ? "ok" : "missing" })))
      .catch(() => live && setCheck((c) => ({ ...c, state: "missing" })));
    return () => {
      live = false;
    };
  }, [file, week, check.attempt]);
  return (
    <Card id="digest-title" title="Weekly digest" subtitle="The e-mail a guest-experience team would receive every Monday, built from the same figures">
      <div className="digest-bar">
        <label>
          <span>Week</span>
          <select value={week} onChange={(e) => setWeek(Number(e.target.value))}>
            {data.period.week_starts.map((_, i) => (
              <option key={i} value={i + 1}>
                {weekLabel(data, i + 1)}
              </option>
            ))}
          </select>
        </label>
        {check.state === "ok" && check.week === week && (
          <a href={file} target="_blank" rel="noopener">
            Open the e-mail HTML<span className="sr-only"> (new tab)</span>
          </a>
        )}
      </div>
      {check.week !== week ? (
        <p className="status" role="status">
          Loading the digest…
        </p>
      ) : check.state === "missing" ? (
        <div className="status error" role="alert">
          <p>The digest for {weekLabel(data, week)} is not available in this build. Pick another week, or try again.</p>
          <button type="button" onClick={() => setCheck((c) => ({ ...c, attempt: c.attempt + 1 }))}>
            Try again
          </button>
        </div>
      ) : check.state === "ok" ? (
        <iframe className="digest-frame" src={file} title={`Weekly digest preview, week ${week}`} sandbox="" loading="lazy" />
      ) : (
        <p className="status" role="status">
          Loading the digest…
        </p>
      )}
    </Card>
  );
}

function ReviewDialog({
  review,
  hotelName,
  labelOf,
  onClose,
  onTrace,
}: {
  review: InsightReview | null;
  hotelName: (id: string) => string;
  labelOf: (t: ThemeId) => string;
  onClose: () => void;
  onTrace: (id: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (review && !d.open) d.showModal();
    if (!review && d.open) d.close();
  }, [review]);
  return (
    <dialog ref={ref} className="review-dialog" aria-labelledby="dialog-title" onClose={onClose}>
      {review && (
        <>
          <h2 id="dialog-title">
            {hotelName(review.hotel_id)} · {formatDay(review.date)}
          </h2>
          <p className="meta">
            Rating {review.rating}/5 · language {review.language ?? "unknown"} · {awaitingReview(review) ? `in review (${review.queue_reasons.map((q) => QUEUE_REASON_LABELS[q] ?? q).join(", ")})` : review.status}
          </p>
          <p className="review-text">{review.text ? <RichText text={review.text} themes={review.themes} labelOf={labelOf} /> : "(empty review)"}</p>
          {review.summary && review.language !== "en" && (
            <p className="summary-en">
              <span>In English</span> {review.summary}
            </p>
          )}
          {review.themes.length > 0 && (
            <ul className="theme-pills" aria-label="Themes">
              {review.themes.map((t) => (
                <li key={t.theme} className={`pill ${t.polarity}`}>
                  {labelOf(t.theme)} · {t.polarity}
                </li>
              ))}
            </ul>
          )}
          <form method="dialog" className="dialog-actions">
            <button type="submit" autoFocus>
              Close
            </button>
            <button type="button" className="link" onClick={() => onTrace(review.id)}>
              Trace it through the pipeline
            </button>
          </form>
        </>
      )}
    </dialog>
  );
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
