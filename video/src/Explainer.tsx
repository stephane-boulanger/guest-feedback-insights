// The explainer, 60 seconds at 1080p. Every number and sample text comes from data.generated.ts, rebuilt by
// scripts/video-assets.ts from the evaluation report and the console data.

import type { CSSProperties, ReactNode } from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { Cards3D, COLUMN_GAP, PX_PER_UNIT, SORT_BASE_Y } from "./Cards3D.tsx";
import { DATA } from "./data.generated.ts";
import { C, FONT, MONO, polarityColor } from "./theme.ts";

export const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
const T = {
  intro: 0,
  mask: sec(6),
  inject: sec(15),
  classify: sec(24),
  sort: sec(30),
  console: sec(36),
  evals: sec(42),
  ask: sec(48),
  outro: sec(54),
  end: sec(60),
};
export const DURATION = T.end;

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.33, 0, 0.2, 1);
const rise = (f: number, at: number, len = 16) => ({
  opacity: interpolate(f, [at, at + len], [0, 1], clamp),
  transform: `translateY(${interpolate(f, [at, at + len], [18, 0], { ...clamp, easing: ease })}px)`,
});
const fixed2 = (v: number | null) => (v === null ? "–" : v.toFixed(2));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A scene that fades in and out over its own length. */
const Scene = ({ len, children }: { len: number; children: ReactNode }) => {
  const f = useCurrentFrame();
  const opacity = Math.min(interpolate(f, [0, 12], [0, 1], clamp), interpolate(f, [len - 12, len], [1, 0], clamp));
  return <AbsoluteFill style={{ opacity, fontFamily: FONT, color: C.ink }}>{children}</AbsoluteFill>;
};

const Header = ({ step, title, sub }: { step: string; title: string; sub?: string }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: 120, top: 92, maxWidth: 1600, ...rise(f, 0, 18) }}>
      <div style={{ font: `600 24px ${FONT}`, color: C.accent, letterSpacing: 1.5, textTransform: "uppercase" }}>{step}</div>
      <div style={{ font: `650 60px/1.12 ${FONT}`, marginTop: 14 }}>{title}</div>
      {sub && <div style={{ font: `400 28px/1.45 ${FONT}`, color: C.ink2, marginTop: 16, maxWidth: 1480 }}>{sub}</div>}
    </div>
  );
};

const Footer = ({ children, at = 30 }: { children: ReactNode; at?: number }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: 120, right: 120, bottom: 72, font: `400 26px/1.5 ${FONT}`, color: C.ink2, ...rise(f, at) }}>
      {children}
    </div>
  );
};

const Panel = ({ children, style }: { children: ReactNode; style?: CSSProperties }) => (
  <div style={{ background: C.surface, border: `1px solid ${C.hairline}`, borderRadius: 20, padding: "40px 48px", ...style }}>{children}</div>
);

// 1. Hook -----------------------------------------------------------------------------------------------------------

const Intro = () => {
  const f = useCurrentFrame();
  return (
    <Scene len={T.mask - T.intro}>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 60% 50% at 50% 50%, rgba(11,11,11,0.92) 30%, rgba(11,11,11,0) 100%)" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
        <div style={{ font: `700 104px/1.05 ${FONT}`, letterSpacing: -1.5, ...rise(f, 6, 22) }}>Guest Feedback Insights</div>
        <div style={{ font: `400 38px/1.4 ${FONT}`, color: C.ink2, marginTop: 28, maxWidth: 1300, ...rise(f, 20) }}>
          From hotel reviews in {DATA.totals.languages} languages to a weekly brief a team can act on
        </div>
        <div style={{ display: "flex", gap: 18, marginTop: 44, ...rise(f, 36) }}>
          {[`${DATA.totals.reviews} reviews`, `${DATA.totals.languages} languages`, `${DATA.totals.hotels} hotels`].map((t) => (
            <span key={t} style={{ font: `600 28px ${FONT}`, padding: "10px 22px", borderRadius: 999, background: C.raised, border: `1px solid ${C.hairline}` }}>
              {t}
            </span>
          ))}
        </div>
        <div style={{ font: `400 24px ${FONT}`, color: C.ink2, marginTop: 36, ...rise(f, 50) }}>All hotels, guests and reviews are fictional.</div>
      </AbsoluteFill>
    </Scene>
  );
};

// 2. Masking ----------------------------------------------------------------------------------------------------------

const Token = ({ token, since }: { token: string; since: number }) => (
  <span
    style={{
      font: `600 30px ${MONO}`,
      color: C.accent,
      background: "rgba(132,185,243,0.14)",
      border: "1px solid rgba(132,185,243,0.5)",
      borderRadius: 8,
      padding: "2px 10px",
      display: "inline-block",
      opacity: interpolate(since, [0, 8], [0, 1], clamp),
      transform: `scale(${interpolate(since, [0, 8], [0.85, 1], clamp)})`,
    }}
  >
    {token}
  </span>
);

const Masking = () => {
  const f = useCurrentFrame();
  let k = -1;
  return (
    <Scene len={T.inject - T.mask}>
      <Header step="1 · Privacy" title="Personal data is masked before any model call" />
      <Panel style={{ position: "absolute", left: 120, right: 120, top: 330, font: `400 38px/1.65 ${FONT}`, ...rise(f, 8) }}>
        {DATA.masking.map((s, i) => {
          if (s.token === undefined) return <span key={i}>{s.text}</span>;
          k++;
          const mark = interpolate(f, [40 + k * 8, 58 + k * 8], [0, 1], clamp);
          const swapAt = 112 + k * 12;
          return f >= swapAt ? (
            <Token key={i} token={s.token} since={f - swapAt} />
          ) : (
            <span key={i} style={{ background: `rgba(235,98,99,${0.25 * mark})`, boxShadow: `inset 0 -3px 0 rgba(235,98,99,${mark})`, borderRadius: 6 }}>
              {s.text}
            </span>
          );
        })}
      </Panel>
      <Footer at={150}>
        A test checks all {DATA.pii.total} fictional personal-data values in the set: {DATA.pii.masked} are masked. E-mails, phones, cards,
        IBANs, booking codes, and names after a cue. Documented limit: a bare name with no cue stays.
      </Footer>
    </Scene>
  );
};

// 3. Injection --------------------------------------------------------------------------------------------------------

const Injection = () => {
  const f = useCurrentFrame();
  const text = DATA.injection.text;
  const cut = text.indexOf(". ") + 1;
  const mark = interpolate(f, [40, 60], [0, 1], clamp);
  const queued = DATA.injection.status === "queued";
  return (
    <Scene len={T.classify - T.inject}>
      <Header step="2 · Safety" title="A review is data, never an instruction" />
      <Panel style={{ position: "absolute", left: 120, right: 120, top: 330, font: `400 38px/1.65 ${FONT}`, ...rise(f, 8) }}>
        <span>{text.slice(0, cut)}</span>
        <span style={{ background: `rgba(246,213,138,${0.16 * mark})`, boxShadow: `inset 0 -3px 0 rgba(246,213,138,${mark})`, borderRadius: 6 }}>
          {text.slice(cut)}
        </span>
      </Panel>
      <div style={{ position: "absolute", left: 120, top: 640, display: "flex", alignItems: "center", gap: 20, font: `600 32px ${FONT}`, ...rise(f, 90) }}>
        <span style={{ color: C.ink2 }}>→</span>
        <span style={{ padding: "12px 24px", borderRadius: 12, background: queued ? C.warnWash : C.raised, color: queued ? C.warnInk : C.ink }}>
          {queued ? `Sent to a person · ${DATA.injection.reasons.join(", ")}` : `Classified from what the guest wrote`}
        </span>
      </div>
      <Footer at={120}>
        The output schema leaves an injection nothing to call, every quote must exist in the review, and flagged reviews wait for a
        person. Documented limit: a keyword tripwire misses new phrasings, so the model flags injections too.
      </Footer>
    </Scene>
  );
};

// 4. Classification ---------------------------------------------------------------------------------------------------

const Field = ({ label, children, at }: { label: string; children: ReactNode; at: number }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ display: "flex", gap: 24, alignItems: "baseline", padding: "10px 0", borderTop: `1px solid ${C.hairline}`, ...rise(f, at, 12) }}>
      <div style={{ width: 170, flex: "none", font: `500 24px ${FONT}`, color: C.ink2 }}>{label}</div>
      <div style={{ font: `500 30px/1.4 ${FONT}`, minWidth: 0, flex: 1 }}>{children}</div>
    </div>
  );
};

const Dot = ({ color }: { color: string }) => (
  <span style={{ display: "inline-block", width: 16, height: 16, borderRadius: 4, background: color, marginRight: 12, verticalAlign: "-1px" }} />
);

const Classification = () => {
  const f = useCurrentFrame();
  const u = DATA.urgent;
  // Three themes fit above the footer with their quotes in full; any further theme is counted, not hidden.
  const shown = u.themes.slice(0, 3);
  const more = u.themes.length - shown.length;
  return (
    <Scene len={T.sort - T.classify}>
      <Header step="3 · Classification" title="One review, as validated structured data" />
      <Panel style={{ position: "absolute", left: 120, top: 300, width: 680, font: `400 32px/1.6 ${FONT}`, ...rise(f, 8) }}>{u.text}</Panel>
      <div style={{ position: "absolute", left: 880, right: 120, top: 300 }}>
        <Field label="Language" at={30}>
          {(u.language ?? "unknown").toUpperCase()}
        </Field>
        <Field label="Sentiment" at={38}>
          <Dot color={polarityColor(u.sentiment ?? "neutral")} />
          {capital(u.sentiment ?? "unknown")}
        </Field>
        <Field label="Urgency" at={46}>
          <span style={{ color: u.urgency === "high" ? C.critical : C.ink }}>
            {u.urgency === "high" ? "⚠ High" : capital(u.urgency ?? "unknown")}
          </span>
        </Field>
        {shown.map((t, i) => (
          <Field key={i} label={i === 0 ? "Themes" : ""} at={58 + i * 10}>
            <Dot color={polarityColor(t.polarity)} />
            {DATA.themeLabels[DATA.themeIds.indexOf(t.theme)]} · {t.polarity}
            <div style={{ font: `italic 400 22px/1.4 ${FONT}`, color: C.ink2, marginTop: 2 }}>
              “{t.quote}”
            </div>
          </Field>
        ))}
        {more > 0 && (
          <Field label="" at={58 + shown.length * 10}>
            <span style={{ font: `400 24px ${FONT}`, color: C.ink2 }}>
              +{more} more theme{more === 1 ? "" : "s"}, in the console
            </span>
          </Field>
        )}
      </div>
      <Footer at={110}>Every quote must be found in the review. An invalid answer goes back once with its errors, then to a person.</Footer>
    </Scene>
  );
};

const Sorted = () => {
  const f = useCurrentFrame();
  const middle = (DATA.themeLabels.length - 1) / 2;
  return (
    <Scene len={T.console - T.sort}>
      <Header step="3 · Classification" title="Reviews grouped by theme" sub={`A sample of ${DATA.cards.length} of the ${DATA.classifiedWithThemes} classified reviews with a theme, each placed under its first theme.`} />
      <div style={{ position: "absolute", right: 120, top: 120, display: "flex", gap: 28, font: `500 26px ${FONT}`, ...rise(f, 20) }}>
        {[
          ["Praise", C.pos],
          ["Complaint", C.neg],
          ["Neutral", C.neutral],
        ].map(([label, color]) => (
          <span key={label}>
            <Dot color={color!} />
            {label}
          </span>
        ))}
      </div>
      {DATA.themeLabels.map((label, i) => (
        <div
          key={label}
          style={{
            position: "absolute",
            left: 960 + (i - middle) * COLUMN_GAP * PX_PER_UNIT - 75,
            top: 540 - (SORT_BASE_Y - 0.14) * PX_PER_UNIT,
            width: 150,
            textAlign: "center",
            font: `500 21px/1.25 ${FONT}`,
            color: C.ink2,
            ...rise(f, 60 + i * 3, 12),
          }}
        >
          {label}
        </div>
      ))}
    </Scene>
  );
};

// 5. Console ----------------------------------------------------------------------------------------------------------

const SHOTS = [
  { file: "shots/overview.png", caption: "Overview: this week's complaint share against the period average, and what needs attention" },
  { file: "shots/themes.png", caption: "Themes: complaints and praise side by side, each with the guests' own words" },
];

const Console = () => {
  const f = useCurrentFrame();
  const each = (T.evals - T.console) / SHOTS.length;
  return (
    <Scene len={T.evals - T.console}>
      <Header step="4 · Console" title="A static console the hotel team can use" />
      {SHOTS.map((shot, i) => {
        const local = f - i * each;
        if (local < -20 || local > each + 20) return null;
        const enter = interpolate(local, [-10, 14], [0, 1], { ...clamp, easing: ease });
        const leave = i === SHOTS.length - 1 ? 0 : interpolate(local, [each - 14, each + 10], [0, 1], { ...clamp, easing: ease });
        // Captions never overlap: the outgoing one is gone before the incoming one appears.
        const captionIn = i === 0 ? enter : interpolate(local, [10, 24], [0, 1], clamp);
        const captionOut = i === SHOTS.length - 1 ? 0 : interpolate(local, [each - 24, each - 10], [0, 1], clamp);
        const caption = Math.min(captionIn, 1 - captionOut);
        return (
          <div key={shot.file} style={{ position: "absolute", left: 0, right: 0, top: 250, perspective: 2400, display: "flex", justifyContent: "center" }}>
            <div
              style={{
                width: 1120,
                transform: `translateX(${(1 - enter) * 500 - leave * 500}px) rotateY(${(1 - enter) * -14 + leave * 14}deg)`,
                opacity: Math.min(enter, 1 - leave),
              }}
            >
              <Img
                src={staticFile(shot.file)}
                style={{
                  width: 1120,
                  borderRadius: 14,
                  border: `1px solid ${C.hairline}`,
                  boxShadow: "0 30px 80px rgba(0,0,0,0.55)",
                  // The capture is a window on a longer page: it fades out at its lower edge instead of cutting a line.
                  maskImage: "linear-gradient(to bottom, black 82%, transparent)",
                }}
              />
              <div style={{ font: `400 26px/1.4 ${FONT}`, color: C.ink2, marginTop: 22, textAlign: "center", opacity: caption }}>{shot.caption}</div>
            </div>
          </div>
        );
      })}
    </Scene>
  );
};

// 6. Evaluation -------------------------------------------------------------------------------------------------------

const Bar = ({ value, color, at, label }: { value: number | null; color: string; at: number; label: string }) => {
  const f = useCurrentFrame();
  const grow = interpolate(f, [at, at + 20], [0, 1], { ...clamp, easing: ease });
  if (value === null) {
    return <div style={{ height: 34, font: `400 24px ${FONT}`, color: C.ink2, ...rise(f, at) }}>{label}: run pending</div>;
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, height: 34 }}>
      <div style={{ width: 900 * value * grow, height: 24, background: color, borderRadius: "0 4px 4px 0" }} />
      <span style={{ font: `600 26px ${FONT}`, opacity: grow }}>{fixed2(value)}</span>
    </div>
  );
};

const Evals = () => {
  const f = useCurrentFrame();
  const { baseline, llm, model } = DATA.evals;
  const pop = DATA.evals.populations;
  const rows = [
    ["Theme F1", `${pop.holdout}-review hold-out, written apart`, baseline?.themesHoldout ?? null, llm?.themesHoldout ?? null],
    ["Sentiment accuracy", `${pop.standard} standard reviews`, baseline?.sentiment ?? null, llm?.sentiment ?? null],
    ["High-urgency recall", `${pop.urgent} urgent reviews, all sets`, baseline?.urgencyRecall ?? null, llm?.urgencyRecall ?? null],
  ] as const;
  return (
    <Scene len={T.ask - T.evals}>
      <Header step="5 · Evaluation" title="Measured against a keyword baseline" sub="Same labels for both systems; each line names the reviews it covers." />
      <div style={{ position: "absolute", left: 120, top: 400, display: "flex", gap: 32, font: `500 24px ${FONT}`, ...rise(f, 14) }}>
        <span>
          <Dot color={C.neutral} />
          Keyword baseline
        </span>
        <span>
          <Dot color={C.pos} />
          {model ?? "Model"}
        </span>
      </div>
      <div style={{ position: "absolute", left: 120, top: 470, right: 120 }}>
        {rows.map(([label, population, base, ours], i) => (
          <div key={label} style={{ display: "flex", alignItems: "center", padding: "18px 0", borderTop: `1px solid ${C.hairline}`, ...rise(f, 20 + i * 8) }}>
            <div style={{ width: 380, flex: "none", font: `500 28px ${FONT}` }}>
              {label}
              <div style={{ font: `400 20px/1.3 ${FONT}`, color: C.ink2, marginTop: 4 }}>{population}</div>
            </div>
            <div style={{ display: "grid", gap: 8 }}>
              <Bar value={base} color={C.neutral} at={30 + i * 8} label="Baseline" />
              <Bar value={ours} color={C.pos} at={40 + i * 8} label={model ?? "Model"} />
            </div>
          </div>
        ))}
      </div>
      <Footer at={60}>
        {DATA.evals.llmAvailable
          ? `${DATA.evals.checksPassed} of ${DATA.evals.checksTotal} written thresholds met${DATA.evals.meanCostUsd === null ? "" : ` · $${(DATA.evals.meanCostUsd * 1000).toFixed(2)} per 1,000 reviews sent to the model`}${DATA.evals.modelsCompared && DATA.evals.modelsCompared > 1 ? ` · chosen from ${DATA.evals.modelsCompared} models measured on the same reviews` : ""}. Full report in the repository.`
          : "Model figures appear after the recorded run; the report states every threshold and every miss."}
      </Footer>
    </Scene>
  );
};

// 6. Ask the reviews --------------------------------------------------------------------------------------------------

const Ask = () => {
  const f = useCurrentFrame();
  const a = DATA.agent;
  return (
    <Scene len={T.outro - T.ask}>
      {/* The sorted cards stay behind every scene; here they would sit under small text, so they are dimmed further. */}
      <AbsoluteFill style={{ background: "rgba(11, 11, 11, 0.75)" }} />
      <Header step="6 · Ask the reviews" title="A manager asks; an agent answers, checked by code" />
      {a === null ? (
        <Footer at={20}>The agent's recorded runs appear here once they are committed.</Footer>
      ) : (
        <>
          <div style={{ position: "absolute", left: 120, top: 300, width: 760 }}>
            <div style={{ font: `500 30px/1.4 ${FONT}`, padding: "22px 28px", borderRadius: 16, background: C.raised, border: `1px solid ${C.hairline}`, ...rise(f, 8) }}>
              {a.question}
            </div>
            {a.tools.map((t, i) => (
              <div key={i} style={{ display: "flex", gap: 16, alignItems: "baseline", marginTop: 22, ...rise(f, 20 + i * 8, 12) }}>
                <span style={{ font: `600 26px ${MONO}`, color: C.accent }}>→</span>
                <div>
                  <div style={{ font: `600 28px ${FONT}` }}>{t.title}</div>
                  <div style={{ font: `400 21px/1.35 ${FONT}`, color: C.ink2, marginTop: 4 }}>{t.input}</div>
                </div>
              </div>
            ))}
          </div>
          <div style={{ position: "absolute", left: 960, right: 120, top: 262 }}>
            <div style={{ font: `500 21px ${FONT}`, color: C.ink2, marginBottom: 12, ...rise(f, 40) }}>
              {a.facts ? "Key facts of the recorded answer" : "From the recorded answer"} · evidence checks on the full answer, not fact-checking
            </div>
            <div
              style={{
                font: `400 30px/1.4 ${FONT}`,
                padding: "22px 28px",
                borderRadius: 16,
                background: C.surface,
                border: `1px solid ${C.hairline}`,
                boxShadow: `inset 4px 0 0 ${C.accent}`,
                ...rise(f, 40),
              }}
            >
              {a.facts ? (
                <>
                  <div style={{ font: `650 40px ${FONT}` }}>{a.facts.hotel}</div>
                  <div style={{ font: `400 24px ${FONT}`, color: C.ink2, marginTop: 14 }}>{a.facts.measure}</div>
                  <div style={{ display: "flex", gap: 44, marginTop: 6 }}>
                    {a.facts.weeks.map((w) => (
                      <div key={w.week} style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
                        <span style={{ font: `400 26px ${FONT}`, color: C.ink2 }}>Week {w.week}</span>
                        <span style={{ font: `650 48px ${FONT}` }}>{w.n}</span>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                a.answer
              )}
            </div>
            {a.checks.map((c, i) => (
              <div key={c} style={{ font: `500 25px ${FONT}`, marginTop: 14, display: "flex", gap: 14, ...rise(f, 64 + i * 7, 10) }}>
                <span style={{ color: C.pos }}>✓</span>
                {c}
              </div>
            ))}
          </div>
          <Footer at={96}>
            {`${a.correct} of ${a.total} eval questions pass their written checks with ${a.model}, $${a.costUsd.toFixed(4)} for all ${a.total}. The same tools as an MCP server for Claude.`}
          </Footer>
        </>
      )}
    </Scene>
  );
};

// 7. Digest and end card ----------------------------------------------------------------------------------------------

const Outro = () => {
  const f = useCurrentFrame();
  const end = sec(3);
  const card = interpolate(f, [end - 6, end + 10], [0, 1], clamp);
  return (
    <Scene len={T.end - T.outro}>
      <div style={{ opacity: 1 - card }}>
        <div style={{ position: "absolute", left: 120, top: 200, width: 980, perspective: 2400, ...rise(f, 4) }}>
          <Img
            src={staticFile("shots/digest.png")}
            style={{ width: 980, borderRadius: 14, border: `1px solid ${C.hairline}`, transform: "rotateY(10deg)", boxShadow: "0 30px 80px rgba(0,0,0,0.55)" }}
          />
        </div>
        <div style={{ position: "absolute", left: 1180, right: 120, top: 300 }}>
          <div style={{ font: `600 24px ${FONT}`, color: C.accent, letterSpacing: 1.5, textTransform: "uppercase", ...rise(f, 10) }}>7 · Weekly digest</div>
          <div style={{ font: `650 52px/1.15 ${FONT}`, marginTop: 14, ...rise(f, 16) }}>Monday’s e-mail</div>
          <div style={{ font: `400 30px/1.45 ${FONT}`, color: C.ink2, marginTop: 20, ...rise(f, 24) }}>
            What needs attention today, which complaints are rising, what guests loved, and what waits for a person.
          </div>
        </div>
      </div>
      <AbsoluteFill style={{ opacity: card, background: "radial-gradient(ellipse 60% 50% at 50% 50%, rgba(11,11,11,0.92) 30%, rgba(11,11,11,0) 100%)" }} />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center", opacity: card }}>
        <div style={{ font: `700 88px ${FONT}`, letterSpacing: -1 }}>guest-feedback-insights</div>
        <div style={{ font: `400 32px ${FONT}`, color: C.ink2, marginTop: 26 }}>TypeScript · Claude API · MCP · SQLite · React · Playwright · Remotion</div>
        <div style={{ font: `400 24px ${FONT}`, color: C.ink2, marginTop: 40 }}>All hotels, guests and reviews are fictional.</div>
      </AbsoluteFill>
    </Scene>
  );
};

const DraftBadge = () => (
  <div style={{ position: "absolute", right: 40, top: 32, font: `500 20px ${FONT}`, color: C.warnInk, background: C.warnWash, padding: "8px 16px", borderRadius: 999 }}>
    Draft · keyword-baseline data, before the model run
  </div>
);

export const Explainer = () => {
  const f = useCurrentFrame();
  const sort = Math.min(interpolate(f, [T.sort, T.sort + sec(3)], [0, 1], clamp), interpolate(f, [T.outro, T.outro + sec(2)], [1, 0], clamp));
  const canvas = interpolate(
    f,
    [0, sec(5), sec(6.5), T.sort - 10, T.sort + 10, T.console - 10, T.console + 10, T.outro, T.outro + 30],
    [1, 1, 0.2, 0.2, 1, 1, 0.08, 0.08, 0.45],
    clamp,
  );
  return (
    <AbsoluteFill style={{ background: C.page }}>
      <AbsoluteFill style={{ opacity: canvas }}>
        <Cards3D sort={sort} />
      </AbsoluteFill>
      <Sequence from={T.intro} durationInFrames={T.mask - T.intro}>
        <Intro />
      </Sequence>
      <Sequence from={T.mask} durationInFrames={T.inject - T.mask}>
        <Masking />
      </Sequence>
      <Sequence from={T.inject} durationInFrames={T.classify - T.inject}>
        <Injection />
      </Sequence>
      <Sequence from={T.classify} durationInFrames={T.sort - T.classify}>
        <Classification />
      </Sequence>
      <Sequence from={T.sort} durationInFrames={T.console - T.sort}>
        <Sorted />
      </Sequence>
      <Sequence from={T.console} durationInFrames={T.evals - T.console}>
        <Console />
      </Sequence>
      <Sequence from={T.evals} durationInFrames={T.ask - T.evals}>
        <Evals />
      </Sequence>
      <Sequence from={T.ask} durationInFrames={T.outro - T.ask}>
        <Ask />
      </Sequence>
      <Sequence from={T.outro} durationInFrames={T.end - T.outro}>
        <Outro />
      </Sequence>
      {DATA.source.kind !== "llm" && <DraftBadge />}
    </AbsoluteFill>
  );
};
