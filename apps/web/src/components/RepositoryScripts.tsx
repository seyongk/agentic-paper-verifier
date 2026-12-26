import { useEffect, useRef, useState } from "react";
import { ExternalLink, FolderSearch, Loader2 } from "lucide-react";
import type { PaperRepository } from "@apv/core/verifier";
import { MAX_CODE_FILES } from "../lib/code-files.ts";
import { canList, fetchScripts, listScripts, type RepoListing } from "../lib/repository-scripts.ts";
import { Button, cx } from "./ui.tsx";

const LABEL: Record<PaperRepository["host"], string> = { github: "GitHub", zenodo: "Zenodo", figshare: "Figshare", osf: "OSF" };
const SHORT_LIST = 8;
const size = (bytes: number) => (bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

/** The code and data repositories a paper links to; the visitor lists one's scripts and picks which to attach. */
export function RepositoryScripts({ repositories, onAttach, disabled }: { repositories: PaperRepository[]; onAttach: (files: File[], from: string) => Promise<void>; disabled: boolean }) {
  const own = repositories.filter((r) => r.own);
  const rest = repositories.filter((r) => !r.own);
  return (
    <section className="rounded-lg border border-line px-2.5 py-2" aria-label="Repositories this paper links to">
      <h2 className="text-[0.75rem] font-semibold">{own.length ? "Code and data this paper points to" : "Repositories this paper links to"}</h2>
      <p className="text-[0.71875rem] leading-[1.0625rem] text-faint">“Find scripts” asks GitHub or Zenodo from your browser; nothing passes through this site.</p>
      <ul className="mt-1.5 space-y-2">
        {(own.length ? own : rest).map((r) => (
          <Repository key={`${r.host}:${r.id}`} repo={r} onAttach={onAttach} disabled={disabled} />
        ))}
      </ul>
      {own.length > 0 && rest.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[0.71875rem] text-accent hover:underline">
            {rest.length} other {rest.length === 1 ? "repository" : "repositories"} it mentions, such as software it used
          </summary>
          <ul className="mt-1.5 space-y-2">
            {rest.map((r) => (
              <Repository key={`${r.host}:${r.id}`} repo={r} onAttach={onAttach} disabled={disabled} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Repository({ repo, onAttach, disabled }: { repo: PaperRepository; onAttach: (files: File[], from: string) => Promise<void>; disabled: boolean }) {
  const [listing, setListing] = useState<RepoListing | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closing the paper stops a request still under way.
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setError(null);
    try {
      await work(ac.signal);
    } catch (err) {
      if (!ac.signal.aborted) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (!ac.signal.aborted) setBusy(false);
    }
  };
  const find = () =>
    run(async (signal) => {
      const found = await listScripts(repo, signal);
      setListing(found);
      setAll(false);
      // One script is the likely choice; among several the visitor picks.
      setPicked(new Set(found.scripts.length === 1 ? [found.scripts[0]!.path] : []));
    });
  const attach = () =>
    run(async (signal) => {
      const files = await fetchScripts(listing!.scripts.filter((s) => picked.has(s.path)), signal);
      signal.throwIfAborted();
      await onAttach(files, listing!.from);
      setListing(null);
    });
  const toggle = (path: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const name = repo.host === "github" ? `github.com/${repo.id}` : `${LABEL[repo.host]} ${repo.id}`;
  const shown = listing && (all ? listing.scripts : listing.scripts.slice(0, SHORT_LIST));
  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <a href={repo.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 font-mono text-[0.6875rem] text-accent hover:underline">
          <span className="min-w-0 wrap-anywhere">{name}</span>
          <ExternalLink className="size-3 shrink-0" aria-label={`Open on ${LABEL[repo.host]}`} />
        </a>
        {canList(repo) && !listing && (
          <Button size="sm" className="ml-auto" onClick={() => void find()} disabled={disabled || busy} aria-label={`Find scripts in ${name}`}>
            {busy ? <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden /> : <FolderSearch className="size-3.5" aria-hidden />} Find scripts
          </Button>
        )}
      </div>
      <p className="line-clamp-2 text-[0.71875rem] leading-[1.0625rem] text-muted" title={repo.sentence}>
        “{repo.sentence}”
      </p>
      {!canList(repo) && <p className="text-[0.71875rem] leading-[1.0625rem] text-faint">This page cannot list files on {LABEL[repo.host]}. Download the scripts there, then attach them.</p>}
      {listing && shown && (
        <div className="mt-1.5 rounded-md bg-surface-2 px-2 py-1.5">
          <p className="text-[0.71875rem] leading-[1.0625rem]" role="status">
            {listing.scripts.length === 0 ? "No script this page reads was found in " : `${listing.scripts.length} ${listing.scripts.length === 1 ? "script" : "scripts"} in `}
            <span className="font-mono text-[0.6875rem] wrap-anywhere">{listing.from}</span>. {listing.note}
          </p>
          {shown.length > 0 && (
            <>
              <ul className="mt-1 max-h-56 overflow-y-auto">
                {shown.map((s) => (
                  <li key={s.path}>
                    <label className="flex cursor-pointer items-start gap-1.5 rounded px-1 py-0.5 text-[0.6875rem] leading-[1rem] hover:bg-surface">
                      <input type="checkbox" className="mt-0.5 accent-(--accent)" checked={picked.has(s.path)} onChange={() => toggle(s.path)} disabled={busy} />
                      <span className="min-w-0 flex-1 font-mono whitespace-pre-wrap wrap-anywhere">{s.path}</span>
                      <span className="shrink-0 text-faint tabular-nums">{size(s.size)}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {listing.scripts.length > shown.length && (
                <button type="button" className="px-1 text-[0.71875rem] text-accent hover:underline" onClick={() => setAll(true)}>
                  Show all {listing.scripts.length}
                </button>
              )}
            </>
          )}
          <div className="mt-1.5 flex items-center gap-1.5">
            {listing.scripts.length > 0 && (
              <Button size="sm" variant="primary" onClick={() => void attach()} disabled={disabled || busy || picked.size === 0 || picked.size > MAX_CODE_FILES}>
                {busy && <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />}
                {picked.size > 0 ? `Attach ${picked.size} ${picked.size === 1 ? "script" : "scripts"}` : "Attach scripts"}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setListing(null)} disabled={busy}>
              Close
            </Button>
            {picked.size > MAX_CODE_FILES && <span className="text-[0.71875rem] text-warn">At most {MAX_CODE_FILES} files.</span>}
          </div>
        </div>
      )}
      <p role="status" className={cx("text-[0.71875rem] leading-[1.0625rem] text-warn", !error && "sr-only")}>
        {error}
      </p>
    </li>
  );
}
