import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUp, Check, ChevronDown, ChevronRight, CircleHelp, Crosshair, FileCheck2, FileCode2, Maximize2, MessagesSquare, Minimize2, ScrollText, Square, TriangleAlert } from "lucide-react";
import type { PaperDocument, PublishedReport } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { REAL_PAPER } from "../demo/real-paper.ts";
import { PLAYBACK_SPEED, RECORDED_PAPER, RECORDED_RUN } from "../demo/recorded.ts";
import type { AnswerParts } from "../lib/answer-parts.ts";
import { evidenceQuoteFound, evidenceTarget, quotedSpan, stillAsChecked, type PaperTarget } from "../lib/evidence.ts";
import { parseMarkdown, type Inline } from "../lib/markdown.ts";
import { askedAboutAnotherPaper } from "../lib/chat-history.ts";
import { authorQuestion, plainMeaning } from "../lib/plain.ts";
import { foldsToOneLine, groupVerdicts, headline, problemsFirst, statusCounts, statusLabel, statusTone } from "../lib/report-groups.ts";
import { reportText, type ReportOrigin } from "../lib/report-text.ts";
import { nextQuestions, sampleQuestions, sharedCost } from "../lib/samples.ts";
import { besideLine, sidesLine, sidesOf, type Cited, type Shown, type Sides } from "../lib/sides.ts";
import { WAITING, liveChecks, liveReadings, workingLine, type Fit, type LiveCheck, type LiveReading } from "../lib/live-checks.ts";
import { AGENT_INFO, agentLabeller, countLabel, liveAnswer } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { ModelBar } from "./ModelBar.tsx";
import { Badge, Button, CopyText, Panel, cx } from "./ui.tsx";

function Spans({ parts }: { parts: Inline[] }) {
  return parts.map((p, i) => (p.kind === "bold" ? <strong key={i} className="font-semibold">{p.text}</strong> : p.kind === "code" ? <code key={i} className="rounded bg-surface px-1 font-mono text-[0.75rem]">{p.text}</code> : p.text));
}

/** A model's answer with its bold, code, lists and headings drawn rather than shown as symbols. */
function Prose({ text, className }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className={cx("space-y-1.5 text-[0.8125rem] leading-5 wrap-break-word", className)}>
      {blocks.map((b, i) =>
        b.kind === "p" ? (
          <p key={i} className="whitespace-pre-wrap">{b.lines.map((l, j) => (<span key={j}>{j > 0 && <br />}<Spans parts={l} /></span>))}</p>
        ) : b.kind === "h" ? (
          <p key={i} className="font-semibold"><Spans parts={b.text} /></p>
        ) : b.kind === "pre" ? (
          <pre key={i} className="max-h-48 overflow-auto rounded bg-surface p-2 font-mono text-[0.71875rem] leading-4 whitespace-pre-wrap">{b.text}</pre>
        ) : b.kind === "ul" ? (
          <ul key={i} className="list-disc space-y-0.5 pl-4">{b.items.map((it, j) => <li key={j}><Spans parts={it} /></li>)}</ul>
        ) : (
          <ol key={i} className="list-decimal space-y-0.5 pl-6">{b.items.map((it, j) => <li key={j} value={b.numbers[j]}><Spans parts={it} /></li>)}</ol>
        ),
      )}
    </div>
  );
}

/** Over the answer of a simulated caller site's run, which that site would show on its own page. */
function ReturnedTo({ caller, failed = false }: { caller: string; failed?: boolean }) {
  return <p className="mb-1 text-[0.6875rem] text-peer">{failed ? `Call from ${caller} did not finish` : `Returned to ${caller}`}</p>;
}

export function ChatPanel({ session, className, pasting, wide, onWide }: { session: Session; className?: string; pasting: boolean; wide: boolean; onWide: (wide: boolean) => void }) {
  const { chat, running, events, eventsVersion, network } = session;
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const label = useMemo(() => agentLabeller(session.paper, chat.filter((m) => m.role === "user").map((m) => m.text)), [session.paper, chat]);
  const live = useMemo(() => (running ? liveAnswer(events) : ""), [events, eventsVersion, running]);
  const checks = useMemo(() => (running ? liveChecks(events, network) : []), [events, eventsVersion, network, running]);
  const readings = useMemo(() => (running ? liveReadings(events, network) : []), [events, eventsVersion, network, running]);
  const working = useMemo(() => (running ? workingLine(events, network) : ""), [events, eventsVersion, network, running]);
  const samples = useMemo(() => sampleQuestions((network?.definition.metadata?.["sample_queries"] as string[] | undefined) ?? [], session.paper, { rules: session.mode === "rules" || session.mode === "recorded", shared: session.sharedModel }), [network, session.paper, session.mode, session.sharedModel]);

  const otherPaper = askedAboutAnotherPaper(chat, session.paper?.id);
  const next = chat.length > 0 && !running && !pasting && !otherPaper ? nextQuestions(samples, chat, session.paper?.id) : [];

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    // A finished answer opens at its first line: its report card can be taller than the pane, and
    // scrolling to the bottom would hide the summary's opening. A short one still ends at the bottom.
    const last = chat.at(-1);
    const answer = !running && last?.role === "assistant" ? box.querySelector<HTMLElement>(`[data-message="${last.id}"]`) : null;
    const top = answer ? box.scrollTop + answer.getBoundingClientRect().top - box.getBoundingClientRect().top - 12 : box.scrollHeight;
    box.scrollTo({ top, behavior: "smooth" });
  }, [chat.length, live, checks.length, readings.length, running]);

  // Switching papers after a run puts the suggested questions for the new one at the end; bring them into view.
  const paperId = session.paper?.id;
  useEffect(() => {
    const box = scroller.current;
    if (box && askedAboutAnotherPaper(chat, paperId)) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    // Only a change of paper moves the view; a new message has its own scroll above.
  }, [paperId]);

  const submit = () => {
    if (!draft.trim() || running) return;
    session.send(draft);
    setDraft("");
  };

  return (
    <Panel
      title="Conversation"
      icon={<MessagesSquare className="size-4" />}
      className={className}
      bodyClassName="flex flex-col"
      actions={
        (wide || (!running && chat.some((m) => m.report))) && (
          // In one column the report has the whole width already; a window made narrow while wide keeps the way back.
          <Button variant="ghost" size="sm" onClick={() => onWide(!wide)} aria-pressed={wide} className={wide ? "" : "max-lg:hidden"}>
            {wide ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />} {wide ? "Show agents" : "Wide report"}
          </Button>
        )
      }
    >
      <ModelBar session={session} />
      <div ref={scroller} tabIndex={0} role="log" aria-label="Messages" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 focus-visible:-outline-offset-2!" aria-live="polite">
        {chat.length === 0 && (
          <div className="space-y-2.5 rounded-xl border border-dashed border-line p-3">
            <p className="text-[0.8125rem] leading-5 text-muted">
              {pasting ? (
                "Open a paper in the Paper panel, and questions to ask about it appear here."
              ) : (
                <>{session.mode === "rules" ? "The agents recompute the numbers the open paper prints and look up its public record." : "The agents check the open paper against its own numbers, code and public record."} Every step shows in the graph and the activity log.</>
              )}
            </p>
            {!pasting && (
              <Suggestions questions={samples} ask={session.send} disabled={running || !network} shared={session.sharedModel} hint={session.mode === "demo" ? "No key needed, about 15 seconds" : session.mode === "recorded" ? `A live model's recorded answer, no key needed, about ${Math.ceil(RECORDED_RUN.seconds / PLAYBACK_SPEED)} seconds` : session.sharedModel ? sharedCost(samples[0]) : undefined}>
                {session.paper?.id === DEMO_PAPER.id && (
                  // The sample paper is made up; one click away, the same agents check published papers without a key.
                  <>
                    <OtherPaper icon={ScrollText} title="Or check a real published paper" open={() => session.setPaper(REAL_PAPER)} disabled={running}>
                      {session.mode === "live" ? "The same agents on published numbers." : "The same agents on published numbers, by fixed rules. No key needed."}
                    </OtherPaper>
                    <OtherPaper icon={FileCode2} title="Or compare a published paper with its R script" open={() => session.setPaper(RECORDED_PAPER)} disabled={running}>
                      {session.mode === "live" ? "Do the authors' own steps match their Methods section?" : "What a live model answered, replayed and checked again here. No key needed."}
                    </OtherPaper>
                  </>
                )}
              </Suggestions>
            )}
          </div>
        )}
        {chat.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="ml-auto w-fit max-w-[85%]">
              {m.note && <p className="mb-1 text-right text-[0.6875rem] text-peer">{m.note}</p>}
              <div className="rounded-xl rounded-br-sm bg-accent px-3 py-2 text-[0.8125rem] leading-5 wrap-break-word text-accent-fg">{m.text}</div>
            </div>
          ) : m.role === "error" ? (
            <div key={m.id}>
              {m.caller && <ReturnedTo caller={m.caller} failed />}
              <div
                role={m.stopped ? undefined : "alert"}
                className={cx("rounded-xl border px-3 py-2 text-[0.8125rem] leading-5 wrap-break-word", m.stopped ? "border-line bg-surface-2 text-muted" : "border-bad/30 bg-bad-soft text-bad")}
              >
                {m.text}
              </div>
            </div>
          ) : (
            <div key={m.id} data-message={m.id} className="space-y-2">
              {m.caller && <ReturnedTo caller={m.caller} />}
              <div className={cx("rounded-xl rounded-bl-sm border bg-surface-2 px-3 py-2", m.caller ? "border-dashed border-peer/60" : "border-line")}>
                {m.parts ? <Findings parts={m.parts} /> : <Prose text={label(m.text)} />}
                {m.missing && <p className="mt-2 text-[0.78125rem] leading-5 text-warn">Why a reading is missing: {m.missing}</p>}
                <div className="mt-1.5 flex items-center gap-1.5 text-[0.6875rem] text-faint">
                  <Badge tone={m.mode === "live" ? "ok" : "accent"}>{m.mode === "live" ? "Live model" : m.mode === "recorded" ? "Recorded live run" : m.mode === "rules" ? "Rule-based check" : "Scripted demo"}</Badge>
                  {m.mode === "recorded" ? (
                    <span>{RECORDED_RUN.seconds.toFixed(0)} s live on {RECORDED_RUN.at.slice(0, 10)}, replayed {PLAYBACK_SPEED}× faster</span>
                  ) : (
                    m.elapsedMs !== undefined && <span>{(m.elapsedMs / 1000).toFixed(1)} s</span>
                  )}
                </div>
              </div>
              {m.report && <ReportCard report={m.report} paper={m.checked ?? null} origin={{ site: location.origin, mode: m.mode ?? "demo", ...(m.model && { model: m.model }), ...(m.endedAt && { endedAt: m.endedAt }) }} opener={(t) => (stillAsChecked(t.key, session.paper, m.checked) ? () => session.showInPaper(t) : null)} />}
            </div>
          ),
        )}
        {!running && !pasting && otherPaper && samples.length > 0 && (
          // As tall as the pane, so that the other paper's report is scrolled out of view, not left under this paper's name.
          <div className="min-h-full">
            <div className="space-y-2.5 rounded-xl border border-dashed border-line p-3">
              <p className="text-[0.78125rem] leading-5 text-muted">Your last question was about another paper. Scroll up to see that conversation.</p>
              <Suggestions questions={samples} ask={session.send} disabled={!network} shared={session.sharedModel} />
            </div>
          </div>
        )}
        {running && (
          <div className="rounded-xl rounded-bl-sm border border-line bg-surface-2 px-3 py-2">
            {checks.length > 0 && <CheckedSoFar checks={checks} />}
            {readings.length > 0 && <ReadSoFar readings={readings} />}
            {live && <Prose text={label(live)} className="mb-1" />}
            <p className="flex items-center gap-2 text-[0.75rem] text-muted">
              <span className="apv-pulse size-2 rounded-full bg-accent" />
              <span>
                {working}…<Elapsed paused={working === WAITING} />
              </span>
            </p>
          </div>
        )}
      </div>
      {pasting && !running && session.paper && (
        <p role="status" className="border-t border-line bg-warn-soft px-3 py-2 text-[0.75rem] leading-[1.0625rem] text-warn">
          No new paper is open yet. Questions still go to “{session.paper.title}”.
        </p>
      )}
      {next.length > 0 && (
        <ul aria-label="Ask next" className="flex flex-wrap gap-1.5 border-t border-line px-2.5 pt-2.5">
          {next.map((q) => (
            <li key={q} className="max-w-full min-w-0">
              <button type="button" title={q} onClick={() => session.send(q)} disabled={!network} className="block max-w-full truncate rounded-lg border border-accent/40 px-2.5 py-1 text-[0.75rem] leading-[1.125rem] text-accent hover:bg-accent-soft disabled:opacity-50">
                {q}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={cx("flex items-end gap-2 p-2.5", next.length === 0 && "border-t border-line")}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <textarea
          data-agent-check="input"
          aria-label="Message to the agents"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask the agents to verify this paper…"
          className="max-h-32 min-h-10 flex-1 resize-none rounded-lg border border-line bg-surface px-3 py-2 text-[0.8125rem] leading-5 placeholder:text-faint"
        />
        {running ? (
          <Button onClick={session.stop} aria-label="Stop" className="h-10">
            <Square className="size-3.5" aria-hidden /> Stop
          </Button>
        ) : (
          <Button type="submit" variant="primary" data-agent-check="send" disabled={!draft.trim() || !network} className="h-10">
            <ArrowUp className="size-4" aria-hidden /> Send
          </Button>
        )}
      </form>
    </Panel>
  );
}

/** The suggested questions: the first, which checks the whole paper, as the one large button; the rest as a list. */
/** On the made-up sample: a published paper, one click away. */
function OtherPaper({ icon: Icon, title, open, disabled, children }: { icon: typeof Check; title: string; open: () => void; disabled: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={open} disabled={disabled} className="flex w-full items-center gap-2.5 rounded-lg border border-accent/50 bg-surface px-3 py-2 text-left hover:border-accent disabled:opacity-50">
      <Icon className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="flex-1">
        <span className="block text-[0.78125rem] leading-[1.125rem] font-medium text-accent">{title}</span>
        <span className="block text-[0.71875rem] leading-4 text-pretty text-muted">{children}</span>
      </span>
    </button>
  );
}

function Suggestions({ questions, ask, disabled, hint, shared, children }: { questions: string[]; ask: (q: string) => void; disabled: boolean; hint?: string | undefined; shared?: boolean; children?: ReactNode }) {
  const [whole, ...single] = questions;
  return (
    <>
      {whole && (
        <Button variant="primary" onClick={() => ask(whole)} disabled={disabled} className="h-auto! min-h-10 w-full flex-col gap-0! py-2 text-[0.90625rem]! leading-5 font-semibold! whitespace-normal!">
          {whole}
          {hint && <span className="text-[0.71875rem] leading-4 font-normal">{hint}</span>}
        </Button>
      )}
      {children}
      {single.length > 0 && (
        <div>
          <p className="text-[0.75rem] font-medium text-muted">Or ask one thing{shared && <span className="font-normal"> · each can take up to about 18 requests</span>}</p>
          <ul className="mt-1 divide-y divide-line">
            {single.map((q) => (
              <li key={q}>
                <button type="button" onClick={() => ask(q)} disabled={disabled} className="group flex w-full items-start gap-2 py-1.5 text-left text-[0.78125rem] leading-[1.125rem] hover:text-accent disabled:opacity-50">
                  <span className="flex-1">{q}</span>
                  <ChevronRight className="mt-0.5 size-3.5 shrink-0 text-faint group-hover:text-accent" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

const FIT: Record<Fit, { label: (n: number) => string; icon: typeof Check; text: string }> = {
  misfit: { label: (n) => (n === 1 ? "1 does not fit" : `${n} do not fit`), icon: TriangleAlert, text: "text-warn" },
  unclear: { label: (n) => `${n} unclear`, icon: CircleHelp, text: "text-muted" },
  fits: { label: (n) => (n === 1 ? "1 fits" : `${n} fit`), icon: Check, text: "text-ok" },
};
const SHOWN = 6;

/** What the statistics tools have found while the agents still work, so the wait shows results: what
 *  does not fit first, as many rows as the pane holds. Amber, not red: these are not verdicts yet. */
function CheckedSoFar({ checks }: { checks: LiveCheck[] }) {
  const kinds = (["misfit", "unclear", "fits"] as const).map((fit) => ({ fit, of: checks.filter((c) => c.fit === fit) })).filter((k) => k.of.length > 0);
  return (
    <div className="mb-2 border-b border-line pb-2">
      <p className="text-[0.78125rem] font-medium">
        Printed numbers recomputed so far: {kinds.map((k) => FIT[k.fit].label(k.of.length)).join(", ")}
      </p>
      <ul className="mt-1.5 space-y-1">
        {kinds
          .flatMap((k) => k.of)
          .slice(0, SHOWN)
          .map((c, i) => {
            const { icon: Icon, text } = FIT[c.fit];
            return (
              <li key={i} className="flex items-start gap-1.5 text-[0.75rem] leading-[1.0625rem] wrap-anywhere">
                <Icon className={cx("mt-0.5 size-3.5 shrink-0", text)} aria-hidden />
                <span>{c.text}</span>
              </li>
            );
          })}
      </ul>
      {checks.length > SHOWN && <p className="mt-1 pl-5 text-[0.71875rem] text-muted">and {checks.length - SHOWN} more, in the activity log</p>}
      <p className="mt-1.5 text-[0.71875rem] leading-4 text-muted">The tools’ results, not verdicts yet: the agents weigh them next.</p>
    </div>
  );
}

/** The answer of a code comparison without the list the report below shows, evidence links and all. */
function Findings({ parts: { before, listed, after } }: { parts: AnswerParts }) {
  return (
    <>
      <Prose text={before} />
      <Prose text={after} className="mt-1.5 text-muted" />
      <details className="group mt-1.5">
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-[0.75rem] text-accent hover:underline [&::-webkit-details-marker]:hidden">
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden /> Code comparison findings as text
        </summary>
        <Prose text={listed} className="mt-1.5" />
      </details>
    </>
  );
}

/** The two readings of a code comparison while they run. */
function ReadSoFar({ readings }: { readings: LiveReading[] }) {
  return (
    <div className="mb-2 border-b border-line pb-2">
      <p className="text-[0.78125rem] font-medium">Comparing the paper with its code, both ways</p>
      <ul className="mt-1.5 space-y-1">
        {readings.map(({ agent, rows, checked, state }) => (
          <li key={agent} className="flex items-start gap-1.5 text-[0.75rem] leading-[1.0625rem]">
            {state === "done" ? <Check className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden /> : state === "failed" ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden /> : <span className="apv-pulse mx-1 mt-[0.3125rem] size-1.5 shrink-0 rounded-full bg-violet" aria-hidden />}
            <span>
              {AGENT_INFO[agent]?.role}: {checked ?? (state === "failed" ? "gave no result that could be used" : rows ? `${rows} ${rows === 1 ? "comparison" : "comparisons"} so far` : "reading")}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[0.71875rem] leading-4 text-muted">A program checks each comparison’s quotes and line numbers against the files before the report names a difference.</p>
    </div>
  );
}

/** Seconds since the run began, without the time the visitor takes to answer. Shown once the wait is
 *  long enough to wonder; not read out, or a screen reader would speak every second. */
function Elapsed({ paused }: { paused: boolean }) {
  const [seconds, setSeconds] = useState(0);
  const past = useRef(0);
  useEffect(() => {
    if (paused) return;
    const since = performance.now() - past.current;
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - since) / 1000)), 500);
    return () => {
      clearInterval(timer);
      past.current = performance.now() - since;
    };
  }, [paused]);
  return seconds >= 5 ? <span aria-hidden className="ml-1 text-faint tabular-nums">{seconds}{"\u00a0"}s</span> : null;
}

/** What shows a cited place in the paper panel, or null where the panel no longer holds it as the run checked it. */
type Opener = (target: PaperTarget) => (() => void) | null;

/** `paper` is the paper as the run checked it: citations and quotes are resolved against that, whatever is on the left now. */
export function ReportCard({ report, paper, origin, opener }: { report: PublishedReport; paper: PaperDocument | null; origin: ReportOrigin; opener: Opener }) {
  const { groups, first } = problemsFirst(groupVerdicts(report.verdicts));
  const unfound = report.verdicts.reduce((n, v) => n + v.evidence.filter((ev) => evidenceQuoteFound(ev, paper) === false).length, 0);
  return (
    <article aria-label="Verification report" className="@container overflow-hidden rounded-xl border border-line bg-surface">
      <header className="border-b border-line px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h3 className="flex items-center gap-1.5 text-[1.125rem] leading-7 font-semibold tracking-tight">
            <FileCheck2 className="size-[1.125rem] shrink-0 text-muted" aria-hidden /> {headline(report.verdicts) ?? "Verification report"}
          </h3>
          <CopyText label="Copy report" text={() => reportText(report, paper, origin)} />
        </div>
        <p className="mt-0.5 text-[0.75rem] leading-[1.0625rem] text-muted">{report.title}</p>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {statusCounts(report.verdicts).map(({ label, tone, n }) => (
            <Badge key={label} tone={tone}>
              {countLabel(n, label)}
            </Badge>
          ))}
        </div>
        {unfound > 0 && (
          <p className="mt-1.5 text-[0.71875rem] leading-4 text-warn">
            {unfound} quoted {unfound === 1 ? "passage is" : "passages are"} not where {unfound === 1 ? "its citation points" : "their citations point"} in the paper. Open the verdicts marked “quote not found” and check them by hand.
          </p>
        )}
      </header>
      <ul className="divide-y divide-line">
        {groups.map((g) =>
          g.length === 1 ? (
            <li key={g[0]!.claim_id}>
              <VerdictRow v={g[0]!} paper={paper} opener={opener} opened={g[0] === first} live={origin.mode === "live"} />
            </li>
          ) : (
            <VerdictGroup key={`g-${g[0]!.claim_id}`} group={g} paper={paper} opener={opener} first={first} live={origin.mode === "live"} />
          ),
        )}
      </ul>
    </article>
  );
}


/** Verdicts on one claim sentence: the sentence once, then a row per check, labelled by it; closed to that sentence when they are many and all agree. */
function VerdictGroup({ group, paper, opener, first, live }: { group: PublishedReport["verdicts"]; paper: PaperDocument | null; opener: Opener; first: PublishedReport["verdicts"][number] | null; live: boolean }) {
  const id = useId();
  const rows = (
    <ul aria-labelledby={id}>
      {group.map((v) => (
        <li key={v.claim_id}>
          <VerdictRow v={v} paper={paper} opener={opener} opened={v === first} live={live} grouped />
        </li>
      ))}
    </ul>
  );
  if (foldsToOneLine(group))
    return (
      <li>
        <details className="group/all">
          <summary className="flex cursor-pointer list-none items-start gap-2 px-3 py-2 [&::-webkit-details-marker]:hidden">
            <span className="mt-0.5 min-w-6 shrink-0 font-mono text-[0.6875rem] text-faint">{group[0]!.claim_id}</span>
            <span id={id} className="min-w-0 flex-1 text-[0.78125rem] leading-[1.125rem] wrap-anywhere">
              {group[0]!.claim}
            </span>
            <Badge tone="ok" className="shrink-0">
              {countLabel(group.length, statusLabel(group[0]!))}
            </Badge>
            <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-faint transition-transform group-open/all:rotate-180" aria-hidden />
          </summary>
          {rows}
        </details>
      </li>
    );
  return (
    <li className="py-1">
      <p id={id} className="flex items-start gap-2 px-3 pt-1 text-[0.78125rem] leading-[1.125rem]">
        <span className="min-w-6 shrink-0" aria-hidden />
        <span className="flex-1">{group[0]!.claim}</span>
        <span className="mt-px shrink-0 pr-[1.375rem] font-mono text-[0.6875rem] text-faint">{group.length} results</span>
      </p>
      {rows}
    </li>
  );
}

/** One verdict, closed to its claim, its status and, unless it is supported, the two numbers that
 *  disagree and the start of what was found; open, its whole rationale and evidence. `opened` is how the row starts; the visitor's own
 *  click decides after that. Under a shared claim sentence (`grouped`) the row names the check
 *  instead of repeating the sentence. */
function VerdictRow({ v, paper, opener, opened, live, grouped = false }: { v: PublishedReport["verdicts"][number]; paper: PaperDocument | null; opener: Opener; opened: boolean; live: boolean; grouped?: boolean }) {
  const plain = plainMeaning(v);
  const question = authorQuestion(v, paper);
  const sides = useMemo(() => sidesOf(v, paper), [v, paper]);
  const shown = new Set([...(sides?.cited?.paper ?? []), ...(sides?.cited?.code ?? [])].filter((c) => c.whole).map((c) => c.evidence));
  const unquoted = v.evidence.some((ev) => evidenceQuoteFound(ev, paper) === false);
  // The two sides already say what "The paper prints …" says, and a claim that is the cited sentence is there in full.
  const restated = !!sides?.numbers && !!plain?.startsWith("The paper prints");
  // With a Wilks' Λ, or an interval that cannot hold its ratio, two numbers on a line do not say what is wrong; the sentence does.
  const line = sides?.numbers && !sides.numbers[2] && (!plain || restated) ? sidesLine(sides.numbers) : null;
  // A model's rationale can hold a doubt or a finding in the same sentence as the number, so it stays whole.
  const said = line && !live ? besideLine(v.rationale, line) : v.rationale;
  const repeated = !!sides?.cited?.paper.some((c) => c.text.startsWith(v.claim.replace(/…$/, "").trim()));
  // Words the rules wrote are the working behind the sentence above them; a model's are its finding.
  const working = !!plain && !!sides?.numbers;
  const details = (
    <>
      <p>{v.rationale}</p>
      <EvidenceList evidence={v.evidence.filter((ev) => !shown.has(ev) && (!working || !evidenceTarget(ev, paper)))} paper={paper} opener={opener} />
    </>
  );
  return (
    <details open={opened} className={cx("group px-3", grouped ? "py-1" : "py-2")}>
      <summary className="flex cursor-pointer list-none items-start gap-2 [&::-webkit-details-marker]:hidden">
        <span className="mt-0.5 min-w-6 shrink-0 font-mono text-[0.6875rem] text-faint">{v.claim_id}</span>
        <span className="min-w-0 flex-1 text-[0.78125rem] leading-[1.125rem] wrap-anywhere">
          {grouped ? (
            <span className="block w-fit rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">{v.checks ? `checks ${v.checks}` : v.claim_id}</span>
          ) : (
            <>
              <span className={cx(repeated && "group-open:line-clamp-1")}>{v.claim}</span>
              {v.checks && <span className="mt-1 block w-fit rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">checks {v.checks}</span>}
            </>
          )}
          {line && (
            <span className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-[0.75rem] leading-[1.0625rem] text-muted group-open:hidden">
              <span className="sr-only">The paper prints</span>
              <span className="font-mono font-semibold text-fg">{line.printed}</span>
              <ArrowRight className="size-3 shrink-0 self-center" aria-hidden />
              <span>{line.label}</span>
              <span className={cx("rounded px-1 font-mono font-semibold text-fg", statusTone(v) === "warn" ? "bg-warn-soft" : "bg-bad-soft")}>{line.value}</span>
              {line.note && <span>{line.note}</span>}
            </span>
          )}
          {plain ? (
            !(restated && line) && <span className={cx("mt-1 block text-[0.75rem] leading-[1.0625rem] text-muted", restated && "group-open:hidden")}>{plain}</span>
          ) : (
            v.status !== "supported" &&
            said && <span className="mt-0.5 line-clamp-2 text-[0.75rem] leading-[1.0625rem] text-muted group-open:hidden">{said}</span>
          )}
        </span>
        {unquoted && (
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-[0.65625rem] text-warn">
            <TriangleAlert className="size-3" aria-hidden /> quote not found
          </span>
        )}
        {/* Red is kept for numbers whose disagreement could change what the sentence says. */}
        <Badge tone={statusTone(v)} className="shrink-0">
          {statusLabel(v)}
        </Badge>
        <ChevronDown className="mt-0.5 size-3.5 shrink-0 text-faint transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-1.5 space-y-2 pl-8 text-[0.75rem] leading-[1.125rem] text-muted">
        {sides && <TwoSides sides={sides} minor={statusTone(v) === "warn"} paper={paper} opener={opener} />}
        {working ? (
          <>
            <EvidenceList evidence={v.evidence.filter((ev) => !shown.has(ev) && evidenceTarget(ev, paper))} paper={paper} opener={opener} />
            <details className="group/work">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-accent hover:underline [&::-webkit-details-marker]:hidden">
                <ChevronDown className="size-3.5 transition-transform group-open/work:rotate-180" aria-hidden /> How this was recomputed
              </summary>
              <div className="mt-1.5 space-y-1.5">{details}</div>
            </details>
          </>
        ) : (
          details
        )}
        {question && <CopyText label="Copy a question for the authors" text={() => question} />}
      </div>
    </details>
  );
}

/** What shows the place an evidence string cites, with the quoted sentence marked; null when it cites none the panel holds as checked. */
function showCited(ev: string, paper: PaperDocument | null, opener: Opener): (() => void) | null {
  const target = evidenceTarget(ev, paper);
  if (!target || opener(target) === null) return null;
  return () => {
    // The sentence is looked for on the click: it takes a search, and few links are pressed.
    const span = paper && !target.line ? quotedSpan(ev, paper) : null;
    opener(span ? { ...target, span } : target)?.();
  };
}

/** The two sides of a disagreement next to each other: numbers large, sentences and code as links to their place. */
function TwoSides({ sides: { numbers, cited }, minor, paper, opener }: { sides: Sides; minor: boolean; paper: PaperDocument | null; opener: Opener }) {
  const other = minor ? "bg-warn-soft" : "bg-bad-soft";
  const number = (s: Shown, tone: string) => (
    <div className={cx("px-3 py-2 wrap-anywhere", tone)}>
      <p className="text-[0.6875rem] leading-4">{s.label}</p>
      <p className="mt-0.5 font-mono text-[1.0625rem] leading-6 font-semibold text-fg">{s.value}</p>
      {s.note && <p className="text-[0.71875rem] leading-4">{s.note}</p>}
    </div>
  );
  const places = (label: string, all: Cited[], tone: string, mono: boolean) => (
    <div className={cx("space-y-2 px-3 py-2", tone)}>
      {all.map((c, i) => {
        const show = showCited(c.evidence, paper, opener);
        const body = (
          <>
            <span className="flex items-start gap-1 text-[0.6875rem] leading-4">
              {show && <Crosshair className="mt-0.5 size-3 shrink-0 text-accent" aria-hidden />}
              <span className="wrap-anywhere">
                {label} <span className={cx(show && "text-accent group-hover/side:underline")}>{c.where}</span>
              </span>
            </span>
            <span className={cx("mt-0.5 block text-fg wrap-anywhere", mono ? "font-mono text-[0.71875rem] leading-[1.125rem] whitespace-pre-wrap" : "text-[0.78125rem] leading-[1.125rem]")}>{mono ? c.text : `“${c.text}”`}</span>
          </>
        );
        return show ? (
          <button key={i} type="button" onClick={show} title="Show in the paper" className="group/side block w-full text-left">
            {body}
          </button>
        ) : (
          <div key={i}>{body}</div>
        );
      })}
    </div>
  );
  const pair = "grid overflow-hidden rounded-lg border border-line";
  return (
    <div className="space-y-2">
      {numbers && (
        <div className={cx(pair, "grid-cols-2", numbers[2] && "@2xl:grid-cols-3")}>
          {number(numbers[0], "bg-surface-2")}
          {number(numbers[1], other)}
          {numbers[2] && number(numbers[2], "col-span-2 bg-ok-soft @2xl:col-span-1")}
        </div>
      )}
      {cited && (
        <div className={cx(pair, "@lg:grid-cols-2")}>
          {places("The paper says, in", cited.paper, "bg-surface-2", false)}
          {places("The code says, in", cited.code, other, true)}
        </div>
      )}
    </div>
  );
}

/** A verdict's citations, linked to their place where the panel holds it, and its tool results. */
function EvidenceList({ evidence, paper, opener }: { evidence: string[]; paper: PaperDocument | null; opener: Opener }) {
  if (!evidence.length) return null;
  return (
    <ul className="space-y-0.5">
      {evidence.map((ev, i) => {
        const show = showCited(ev, paper, opener);
        return (
          <li key={i} className="border-l-2 border-line pl-2 font-mono text-[0.6875rem]">
            {show ? (
              <button type="button" onClick={show} title="Show in the paper" className="group/ev inline-flex items-start gap-1 text-left text-accent hover:underline">
                <Crosshair className="mt-[0.1875rem] size-3 shrink-0" aria-hidden />
                <span>{ev}</span>
              </button>
            ) : (
              ev
            )}
            {evidenceQuoteFound(ev, paper) === false && (
              <span className="ml-1.5 inline-flex items-center gap-1 align-middle font-sans text-[0.65625rem] text-warn">
                <TriangleAlert className="size-3" aria-hidden /> quote not found {evidenceTarget(ev, paper)?.line ? "near that line" : "in that section"}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
