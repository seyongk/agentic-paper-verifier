import { useEffect, useRef, useState } from "react";
import { Download, ListChecks, X } from "lucide-react";
import { checkPapers, MAX_BATCH, parseBatchInput, toCsv, type BatchRow } from "../lib/batch.ts";
import type { Session } from "../session.ts";
import { Badge, Button, cx } from "./ui.tsx";

/** Checks a list of open-access papers with the keyless rules and shows one table of mismatches (lib/batch.ts). */
export function BatchDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<BatchRow[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  /** While retrying: how many of the retried rows are back, out of how many. */
  const [retrying, setRetrying] = useState<{ done: number; of: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const refs = parseBatchInput(text);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  useEffect(() => () => abort.current?.abort(), []);

  // Rows that could not be read for a reason that may pass (the network, NCBI), not a bad or repeated reference.
  const retryable = rows.flatMap((r, at) => (!r.ok && !/^Not a PMCID or DOI|same paper as an earlier line/.test(r.error) ? [{ input: r.input, at }] : []));

  /** Checks `list`; with `at` (each item's row), only those rows are replaced, in place. */
  const start = async (list = refs.slice(0, MAX_BATCH), at?: number[]) => {
    if (!session.network || busy) return;
    const controller = new AbortController();
    abort.current = controller;
    if (!at) {
      setRows([]);
      setTotal(list.length);
    } else setRetrying({ done: 0, of: list.length });
    setBusy(true);
    try {
      await checkPapers(list, {
        network: session.network,
        codedTools: session.codedTools,
        pageOrigin: location.origin,
        signal: controller.signal,
        onRow: (row, i) => {
          if (!at) setRows((r) => [...r, row]);
          else {
            setRows((r) => r.map((old, k) => (k === at[i] ? row : old)));
            setRetrying((p) => p && { ...p, done: p.done + 1 });
          }
        },
      });
    } finally {
      setBusy(false);
      setRetrying(null);
      abort.current = null;
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "paper-check.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const read = rows.filter((r) => r.ok);
  const mismatches = read.reduce((n, r) => n + (r.ok ? r.mismatches.length : 0), 0);
  const flips = read.reduce((n, r) => n + (r.ok ? r.mismatches.filter((m) => m.significance === "changes").length : 0), 0);
  const undecided = read.reduce((n, r) => n + (r.ok ? r.mismatches.filter((m) => m.significance === "undecided").length : 0), 0);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => !busy && onClose()}>
      <aside aria-label="Check a list of papers" className="flex h-full w-[min(100vw,51.25rem)] flex-col border-l border-line bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
          <ListChecks className="size-4 text-muted" aria-hidden />
          <h2 className="text-[0.875rem] font-semibold">Check a list of papers</h2>
          <span className="text-[0.75rem] text-muted">Rule-based, no model</span>
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onClose} disabled={busy} aria-label="Close">
            <X className="size-4" aria-hidden />
          </Button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <p className="text-[0.78125rem] leading-[1.1875rem] text-muted">
            Paste up to {MAX_BATCH} PMCIDs or DOIs of open-access papers, one per line. Your browser reads each from PubMed Central at NCBI and runs the same rule-based check as one paper on this page, about one paper a second. Nothing else is contacted: the public-record and effect-size checks, which ask before reaching other sites, are skipped. A mismatch says printed numbers disagree, not which one is wrong.
          </p>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
            rows={5}
            placeholder={"PMC12829249\n10.3389/fpsyg.2025.1612768"}
            aria-label="PMCIDs or DOIs, one per line"
            className="w-full rounded-lg border border-line bg-surface p-2 font-mono text-[0.75rem] placeholder:text-faint focus:border-accent focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            {busy ? (
              <Button size="sm" onClick={() => abort.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button size="sm" variant="primary" onClick={() => void start()} disabled={!refs.length || !session.network}>
                <ListChecks className="size-3.5" aria-hidden /> Check {Math.min(refs.length, MAX_BATCH) || ""} {refs.length === 1 ? "paper" : "papers"}
              </Button>
            )}
            {refs.length > MAX_BATCH && <span className="text-[0.75rem] text-warn">Only the first {MAX_BATCH} are checked.</span>}
            {total > 0 && (
              <span role="status" className="text-[0.75rem] text-muted">
                {retrying ? `Retrying ${Math.min(retrying.done + 1, retrying.of)} of ${retrying.of}…` : busy ? `Working on ${Math.min(rows.length + 1, total)} of ${total}…` : `${rows.length} of ${total} done`}
                {` · ${read.length} ${read.length === 1 ? "paper" : "papers"} read`}
                {read.length > 0 && `, ${mismatches} ${mismatches === 1 ? "mismatch" : "mismatches"} in ${read.filter((r) => r.ok && r.mismatches.length).length} of them${flips ? `, ${flips} changing significance` : ""}${undecided ? `, ${undecided} where the rules leave significance to the note` : ""}`}
              </span>
            )}
            {retryable.length > 0 && !busy && (
              <Button size="sm" onClick={() => void start(retryable.map((r) => r.input), retryable.map((r) => r.at))}>
                Retry the {retryable.length} not read
              </Button>
            )}
            {rows.length > 0 && !busy && (
              <Button size="sm" className="ml-auto" onClick={download}>
                <Download className="size-3.5" aria-hidden /> Download CSV
              </Button>
            )}
          </div>
          {rows.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line">
              {rows.map((r, i) => (
                <li key={`${i}-${r.input}`} className="space-y-1 p-3">
                  {r.ok ? (
                    <>
                      <div className="flex items-start gap-2">
                        <p className="min-w-0 flex-1 text-[0.8125rem] font-medium">{r.title}</p>
                        {/* Green only where at least one result was checked to the end and none disagrees. */}
                        {r.mismatches.length ? (
                          <Badge tone="bad">{`${r.mismatches.length} ${r.mismatches.length === 1 ? "mismatch" : "mismatches"}`}</Badge>
                        ) : r.numbers === 0 ? (
                          <Badge tone="muted">no result to check</Badge>
                        ) : r.numbers === r.toReader ? (
                          <Badge tone="warn">all left to the reader</Badge>
                        ) : (
                          <Badge tone="ok">no mismatch</Badge>
                        )}
                      </div>
                      <p className="text-[0.71875rem] text-muted">
                        {r.doi ? `doi:${r.doi}` : r.input} · {r.numbers} {r.numbers === 1 ? "result" : "results"} checked{r.toReader ? `, ${r.toReader} left to the reader` : ""} ·{" "}
                        <a className="text-accent hover:underline" href={`/?paper=${encodeURIComponent(r.doi ?? r.pmcid ?? r.input)}`} target="_blank" rel="noopener">
                          Open in the checker
                        </a>
                      </p>
                      {r.mismatches.map((m) => (
                        <div key={m.claimId} className="rounded-md bg-surface-2 px-2 py-1.5 text-[0.75rem]">
                          <code className="font-mono">{m.printed}</code>
                          {m.significance === "changes" && <span className="ml-2 text-[0.6875rem] font-semibold text-bad">changes significance</span>}
                          {m.significance === "undecided" && <span className="ml-2 text-[0.6875rem] font-semibold text-warn">significance: see note</span>}
                          <p className={cx("mt-0.5 text-muted")}>{m.rationale}</p>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="text-[0.78125rem]">
                      <code className="font-mono">{r.input}</code> <span className="text-warn">{r.error}</span>
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
