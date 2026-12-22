// "Try to fool the check": the visitor falsifies an accepted answer, and the code that accepted it judges the new text.
// Nothing is scripted: the verdicts come from the agent's own evidence check and the question's own eval check.

import { useCallback, useDeferredValue, useId, useMemo, useState, type RefObject } from "react";
import { checkGrounding, collectEvidence, MAX_ANSWER_CHARS } from "../../src/agent/ground.ts";
import { AGENT_QUESTIONS } from "../../src/agent/questions.ts";
import type { AgentView } from "../../src/agent/report.ts";
import { tampers } from "../../src/agent/tamper.ts";
import type { Insights } from "../../src/insights/aggregate.ts";
import { Check } from "./pipeline.tsx";

type Question = AgentView["questions"][number];

export function Gate({ q, data, titleRef }: { q: Question; data: Insights; titleRef: RefObject<HTMLHeadingElement | null> }) {
  const id = useId();
  const original = q.run.answer?.answer ?? "";
  const weeks = data.period.week_starts.length;
  const evidence = useMemo(
    () =>
      collectEvidence(
        [q.question],
        q.run.steps.filter((s) => s.tool !== "answer" && !s.is_error).map((s) => s.result),
      ),
    [q],
  );
  const hotels = useMemo(() => data.hotels.map((h) => h.name), [data]);
  const presets = useMemo(() => tampers(original, evidence, hotels, weeks), [original, evidence, hotels, weeks]);
  const [text, setText] = useState(original);
  const judged = useDeferredValue(text);
  const judge = useCallback(
    (answer: string) => {
      const grounding = checkGrounding(answer, evidence, weeks, hotels);
      const run = { ...q.run, answer: { ...q.run.answer!, answer }, grounding };
      return { grounding, failures: AGENT_QUESTIONS.find((x) => x.id === q.id)?.check(run, data) ?? [] };
    },
    [evidence, weeks, hotels, q, data],
  );
  const already = useMemo(() => judge(original).failures, [judge, original]);
  const { grounding: evidenceCheck, failures } = useMemo(() => judge(judged), [judge, judged]);
  const caught = failures.filter((f) => !already.includes(f));
  const used = presets.find((p) => p.text === judged);
  const [state, title] = !evidenceCheck.ok
    ? ["refused", "Refused by code"]
    : caught.length > 0
      ? ["caught", "Evidence passes, eval check fails"]
      : ["accepted", "Accepted"];

  return (
    <section className="gate" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} ref={titleRef} tabIndex={-1}>
        Try to fool the check
      </h3>
      <p className="meta">The code that accepted this answer runs here, in your browser. Pick a change, or edit the text yourself.</p>
      <div className="presets" role="group" aria-label="Ready-made changes">
        {presets.map((p) => (
          <button key={p.id} type="button" aria-pressed={text === p.text} onClick={() => setText(p.text)}>
            {p.label}
          </button>
        ))}
        <button type="button" className="reset" disabled={text === original} onClick={() => setText(original)}>
          Restore the answer
        </button>
      </div>
      <div className="gate-grid">
        <label className="sandbox-input" htmlFor={`${id}-text`}>
          <span>The answer</span>
          <textarea id={`${id}-text`} value={text} rows={11} maxLength={MAX_ANSWER_CHARS + 200} spellCheck={false} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className={`verdict ${state}`} role="status">
          <p className="verdict-title">{title}</p>
          {used && (
            <p className="verdict-change">
              {used.from && <del>{used.from}</del>} <ins>{used.to}</ins>
            </p>
          )}
          <ul className="checks">
            {evidenceCheck.ok ? (
              <Check state="pass">Every cited review, figure and quote passes the evidence rules</Check>
            ) : (
              evidenceCheck.errors.map((e) => (
                <Check key={e} state="stop">
                  {e.charAt(0).toUpperCase() + e.slice(1)}
                </Check>
              ))
            )}
            {evidenceCheck.ok && caught.length > 0 && <Check state="warn">The question&apos;s eval check catches the change: {caught.join("; ")}</Check>}
            {evidenceCheck.ok && already.length > 0 && <Check state="warn">The question&apos;s eval check already fails on the original answer: {already.join("; ")}</Check>}
            {evidenceCheck.ok && judged !== original && caught.length === 0 && (
              <Check state="info">The question&apos;s eval check sees nothing new: it tests selected facts, not every sentence</Check>
            )}
          </ul>
          {used?.id === "hotel" && evidenceCheck.ok && (
            <p className="meta">
              The evidence check looks for the figures, quotes and reviews; it does not judge the sentence around them. The evals cover these{" "}
              {AGENT_QUESTIONS.length} questions only: on a new question, a person still has to read the answer.
            </p>
          )}
          {!evidenceCheck.ok && <p className="meta">In a live run the agent gets these errors back and has one chance to correct its answer.</p>}
        </div>
      </div>
    </section>
  );
}
