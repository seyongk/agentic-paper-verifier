import { memo, useEffect, useMemo, useRef } from "react";
import { ChevronRight, ScrollText } from "lucide-react";
import { DEMO_PAPER } from "../demo/paper.ts";
import { logRows, type LogRow } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { RealFinding } from "./RealFinding.tsx";
import { JsonView, Panel, TONE, cx } from "./ui.tsx";

export function ActivityLog({ session, className }: { session: Session; className?: string }) {
  const { events, eventsVersion, network, running } = session;
  const rows = useMemo(() => logRows(events, network), [events, eventsVersion, network]);
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // A new run follows its events from the start, wherever the visitor left the last run's log
  // (the log stays mounted while the report is wide, so nothing else resets this).
  useEffect(() => {
    if (running) pinned.current = true;
  }, [running]);
  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [rows.length]);

  if (rows.length === 0 && !running && session.paper?.id === DEMO_PAPER.id) return <RealFinding className={className} />;
  return (
    <Panel
      title="Activity log"
      icon={<ScrollText className="size-4" />}
      className={className}
      actions={<span className="font-mono text-[0.6875rem] text-faint">{rows.length} events</span>}
    >
      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        className="h-full overflow-y-auto py-1"
        role="log"
        aria-label="Agent activity"
      >
        {rows.length === 0 && (
          <div className="px-3 py-2 text-[0.75rem] leading-5 text-faint">
            <p>Each agent step, tool call, consent answer and limit appears here as it happens.</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
              <li>Each tool call shows what was sent and what came back; open a row to see it whole.</li>
              <li>Before the agents contact a partner site, an MCP server or OpenAlex, the page asks you, unless you allowed it for this visit; each answer is logged.</li>
              <li>Calls to partner sites and MCP servers show in the graph above as they happen.</li>
            </ul>
          </div>
        )}
        {rows.map((r) => (
          <LogLine key={r.id} r={r} />
        ))}
      </div>
    </Panel>
  );
}

/** One log line. `logRows` hands back the same object for an event, so a line renders once. Its
 *  full value stays in the page while closed, so find-in-page can reach and open it. */
export const LogLine = memo(function LogLine({ r }: { r: LogRow }) {
  const line = (
    <>
      <span className="w-12 shrink-0 text-right font-mono text-[0.71875rem] text-faint tabular-nums">{(r.t / 1000).toFixed(1)}s</span>
      <span className={cx("size-1.5 shrink-0 translate-y-[-1px] self-center rounded-full", TONE[r.tone].dot)} />
      {/* The detail starts at zero width, so the title gives way only when it alone is wider than the row. */}
      <span title={r.title} className={cx("min-w-0 truncate text-[0.8125rem] font-medium", r.tone === "bad" ? "text-bad" : r.tone === "warn" ? "text-warn" : r.tone === "peer" ? "text-peer" : "text-fg")}>{r.title}</span>
      {r.detail && <span title={r.detail} className="min-w-0 flex-1 truncate font-mono text-[0.75rem] text-muted">{r.detail}</span>}
    </>
  );
  if (r.data === undefined) return <div className="flex items-baseline gap-2 px-3 py-[0.1875rem] hover:bg-surface-2/70">{line}</div>;
  return (
    <details className="group px-3 hover:bg-surface-2/70">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 py-[0.1875rem] [&::-webkit-details-marker]:hidden">
        {line}
        <ChevronRight className="ml-auto size-3 shrink-0 self-center text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
      </summary>
      <JsonView value={r.data} className="mb-1.5 ml-[4rem] max-h-48 rounded-md border border-line bg-surface-2 p-2" />
    </details>
  );
});
