import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, ClipboardPaste, FlaskConical } from "lucide-react";
import { parsePlainTextPaper } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { humanize } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { Badge, Button, Panel, cx } from "./ui.tsx";

type Reading = { active: boolean; by: string };

/** Marks the evidence a verdict cites: a stronger tint than the warn-soft token, and a bar at the left. */
const MARK = "bg-[color-mix(in_srgb,var(--warn)_20%,transparent)]";

/** Sections and code files the agents read in the current run, from the tool calls in the trace. */
function useReadings(session: Session) {
  const { events, eventsVersion } = session;
  return useMemo(() => {
    const open = new Map<string, string>();
    const reads = new Map<string, Reading>();
    for (const e of events) {
      if (e.type === "tool.called" && e.kind === "site_action") {
        const args = (e.args ?? {}) as Record<string, unknown>;
        const target = e.tool.startsWith("website_read_paper_section") ? `s:${String(args["section_id"])}` : e.tool.startsWith("website_read_code_file") ? `c:${String(args["path"])}` : null;
        if (target) {
          open.set(e.callId, target);
          reads.set(target, { active: true, by: humanize(e.ref.agent) });
        }
      } else if ((e.type === "tool.completed" || e.type === "tool.failed") && open.has(e.callId)) {
        const t = open.get(e.callId)!;
        const r = reads.get(t);
        if (r) r.active = false;
      }
    }
    return reads;
  }, [events, eventsVersion]);
}

export function PaperPanel({ session, className }: { session: Session; className?: string }) {
  const { paper } = session;
  const [pasting, setPasting] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const reads = useReadings(session);
  const body = useRef<HTMLDivElement>(null);
  const activeKey = [...reads].find(([, r]) => r.active)?.[0];

  useEffect(() => {
    if (!activeKey) return;
    body.current?.querySelector(`[data-read="${CSS.escape(activeKey)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeKey]);

  // A verdict's evidence asked to be shown: scroll to it and keep it marked until other evidence
  // is shown, the paper changes or a run starts. The paper effect comes first, so a focus that
  // arrives with a new paper still wins.
  const [mark, setMark] = useState<Session["paperFocus"]>(null);
  useEffect(() => setMark(null), [paper]);
  useEffect(() => {
    if (session.running) setMark(null);
  }, [session.running]);
  useEffect(() => {
    const focus = session.paperFocus;
    if (!focus) return;
    setPasting(false);
    setMark(focus);
    const scroll = requestAnimationFrame(() => {
      const box = body.current?.querySelector(`[data-read="${CSS.escape(focus.key)}"]`);
      (focus.line ? box?.querySelector(`[data-line="${focus.line}"]`) : box)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(scroll);
  }, [session.paperFocus]);

  const usePasted = () => {
    if (!text.trim()) return;
    session.setPaper(parsePlainTextPaper(text, title.trim() || undefined));
    setPasting(false);
  };

  return (
    <Panel
      title="Paper"
      icon={<BookOpenText className="size-4" />}
      className={className}
      actions={
        <>
          <Button size="sm" variant={!pasting && paper?.id === DEMO_PAPER.id ? "secondary" : "ghost"} onClick={() => (session.setPaper(DEMO_PAPER), setPasting(false))} disabled={session.running}>
            <FlaskConical className="size-3.5" aria-hidden /> Sample
          </Button>
          <Button size="sm" variant={pasting ? "secondary" : "ghost"} onClick={() => setPasting(true)} disabled={session.running}>
            <ClipboardPaste className="size-3.5" aria-hidden /> Paste
          </Button>
        </>
      }
    >
      <div ref={body} className="h-full overflow-y-auto">
        {pasting ? (
          <div className="space-y-2 p-3">
            <p className="text-[12px] leading-[18px] text-muted">Paste a paper's plain text. Lines that hold a usual heading (Abstract, Methods, Results, Discussion…, numbered or not) start sections. Without a key, a pasted paper gets a rule-based check of the numbers it reports; a live model reads the rest.</p>
            <input aria-label="Paper title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[13px]" />
            <textarea aria-label="Paper text" value={text} onChange={(e) => setText(e.target.value)} rows={14} placeholder="Abstract…" className="w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-[12px] leading-[18px]" />
            <Button variant="primary" size="sm" onClick={usePasted} disabled={!text.trim() || session.running}>
              Use this paper
            </Button>
          </div>
        ) : paper ? (
          <article className="px-4 py-3">
            {paper.source.kind === "demo" && <Badge tone="warn">Fictional sample paper with planted errors</Badge>}
            <h1 className="mt-2 text-[15px] leading-[21px] font-semibold tracking-tight">{paper.title}</h1>
            {(paper.authors?.length || paper.venue) && (
              <p className="mt-1 text-[12px] leading-[18px] text-muted">
                {paper.authors?.join(", ")}
                {paper.venue && ` · ${paper.venue}`}
                {paper.year && ` · ${paper.year}`}
              </p>
            )}
            {paper.doi && <p className="mt-0.5 font-mono text-[11px] text-faint">doi:{paper.doi}</p>}
            {paper.sections.map((s) => {
              const r = reads.get(`s:${s.id}`);
              return (
                <section
                  key={s.id}
                  data-read={`s:${s.id}`}
                  className={cx(
                    "mt-3 rounded-lg border-l-2 py-0.5 pl-2.5 transition-colors duration-500",
                    mark?.key === `s:${s.id}` ? cx("border-warn", MARK) : r?.active ? "apv-pulse border-accent bg-accent-soft/60" : r ? "border-accent/50" : "border-transparent",
                  )}
                >
                  <h2 className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-muted uppercase">
                    {s.heading}
                    {r && <span className="text-[10.5px] font-normal tracking-normal normal-case text-accent">{r.active ? `${r.by} is reading` : `read by ${r.by}`}</span>}
                  </h2>
                  {s.text.split(/\n{2,}/).map((p, i) => (
                    <p key={i} className="mt-1 text-[12.5px] leading-[19px]">
                      {p}
                    </p>
                  ))}
                </section>
              );
            })}
            {paper.code?.map((f) => {
              const r = reads.get(`c:${f.path}`);
              return (
                <section key={f.path} data-read={`c:${f.path}`} className={cx("mt-4 overflow-hidden rounded-lg border", r?.active ? "apv-pulse border-accent" : r ? "border-accent/50" : "border-line")}>
                  <header className="flex items-center gap-2 border-b border-line bg-surface-2 px-2.5 py-1 font-mono text-[11px] text-muted">
                    {f.path}
                    {r && <span className="font-sans text-[10.5px] text-accent">{r.active ? `${r.by} is reading` : `read by ${r.by}`}</span>}
                  </header>
                  <pre className="overflow-x-auto py-1.5 font-mono text-[11px] leading-[17px]">
                    {f.content.split("\n").map((line, i) => (
                      <div key={i} data-line={i + 1} className={cx("flex transition-colors duration-500", mark?.key === `c:${f.path}` && mark.line === i + 1 && cx(MARK, "font-semibold shadow-[inset_2px_0_0_var(--warn)] [&>span:first-child]:text-fg"))}>
                        <span className="w-8 shrink-0 pr-2 text-right text-faint select-none">{i + 1}</span>
                        <span className="min-w-0 pr-3 whitespace-pre-wrap wrap-anywhere">{line}</span>
                      </div>
                    ))}
                  </pre>
                </section>
              );
            })}
          </article>
        ) : (
          <p className="p-4 text-[13px] text-muted">No paper loaded.</p>
        )}
      </div>
    </Panel>
  );
}
