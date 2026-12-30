import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpenText, ClipboardPaste, Download, FileCode2, FileText, FlaskConical, ListChecks, Paperclip, ScrollText, X } from "lucide-react";
import { parsePlainTextPaper, type PaperCodeFile, type PaperDocument, type PaperRepository } from "@apv/core/verifier";
import { DEMO_PAPER } from "../demo/paper.ts";
import { REAL_PAPER } from "../demo/real-paper.ts";
import { RECORDED_PAPER } from "../demo/recorded.ts";
import { CODE_LANGUAGES, isAnotherPaper, MAX_CODE_FILES, readCodeFiles, scriptsForArticle } from "../lib/code-files.ts";
import { paragraphsOf, stillAsChecked, type PaperTarget } from "../lib/evidence.ts";
import { MAX_PDF_PAGES, readPdfText } from "../lib/pdf-text.ts";
import { openArticle, parseArticleRef } from "../lib/pmc.ts";
import { humanize, readingLabel } from "../lib/trace.ts";
import type { Session } from "../session.ts";
import { BatchDialog } from "./BatchDialog.tsx";
import { RepositoryScripts } from "./RepositoryScripts.tsx";
import { Badge, Button, Panel, cx } from "./ui.tsx";

/** The buttons that choose a paper: four of them stand in one row of a 260px column. */
const PICK = "@max-[17rem]:px-1!";

type Reading = { active: boolean; by: string };

/** Marks the evidence a verdict cites: a stronger tint than the warn-soft token, and a bar at the left. */
const MARK = "bg-mark/20";

/** Sections and code files the agents read in the current run, from the tool calls in the trace, and still in the panel as they read them. */
function useReadings(session: Session) {
  const { events, eventsVersion, paper, checkedPaper } = session;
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
    return new Map([...reads].filter(([key]) => stillAsChecked(key, paper, checkedPaper)));
  }, [events, eventsVersion, paper, checkedPaper]);
}

/** The attached analysis scripts, the button that adds more, and the repositories the paper links to. Notes on files it did not take stay until the next try. */
function CodeFiles({ code, onChange, disabled, repositories = [] }: { code: PaperCodeFile[]; onChange: (code: PaperCodeFile[]) => void; disabled: boolean; repositories?: PaperRepository[] }) {
  const picker = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<string[]>([]);
  // The list as of the last change, also before React shows it: reading a file takes a moment.
  const latest = useRef(code);
  latest.current = code;
  // A file still being read when this list closes is not added: the visitor may have changed the list elsewhere since.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const change = (next: PaperCodeFile[], said: string[]) => {
    latest.current = next;
    onChange(next);
    setNotes(said);
  };
  const attach = async (files: File[], from?: string) => {
    if (!files.length) return;
    const read = await readCodeFiles(files, () => latest.current);
    if (open.current) change(from ? read.code.map((f) => (latest.current.includes(f) ? f : { ...f, from })) : read.code, read.notes);
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" onClick={() => picker.current?.click()} disabled={disabled}>
          <Paperclip className="size-3.5" aria-hidden /> Attach code
        </Button>
        <input
          ref={picker}
          type="file"
          multiple
          accept={Object.keys(CODE_LANGUAGES).map((x) => `.${x}`).join(",")}
          className="hidden"
          onChange={(e) => {
            void attach(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        {code.map((f) => (
          <span key={f.path} className="inline-flex h-7 items-center gap-1 rounded-lg border border-line bg-surface-2 pr-1 pl-2 font-mono text-[0.6875rem]">
            {f.path}
            <button type="button" aria-label={`Remove ${f.path}`} disabled={disabled} onClick={() => change(latest.current.filter((c) => c.path !== f.path), [])} className="rounded p-0.5 text-muted hover:bg-surface hover:text-fg disabled:opacity-50">
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
      </div>
      <p className="text-[0.71875rem] leading-[1.0625rem] text-faint">Python, R, Quarto, Stata, SPSS, SAS, MATLAB, Julia or Stan files or Jupyter notebooks, up to {MAX_CODE_FILES} files and 100 KB in all. They stay in this page until a live model reads them: its provider then receives what the agents read, through our server if you chose the shared free model.</p>
      {notes.length > 0 && (
        <p role="status" className="text-[0.71875rem] leading-[1.0625rem] text-warn">
          {notes.join(" ")}
        </p>
      )}
      {repositories.length > 0 && <RepositoryScripts repositories={repositories} onAttach={attach} disabled={disabled} />}
    </>
  );
}

export function PaperPanel({ session, pasting, onPasting: setPasting, className }: { session: Session; pasting: boolean; onPasting: (pasting: boolean) => void; className?: string }) {
  const { paper } = session;
  const [batching, setBatching] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [code, setCode] = useState<PaperCodeFile[]>([]);
  // The paper made from the text in the Paste view. A script removed under its title leaves the
  // Paste view too, or "Use this paper" would bring it back.
  const [draftNo, setDraftNo] = useState(0);
  const [draftId, setDraftId] = useState<string | null>(null);
  const pdfPicker = useRef<HTMLInputElement>(null);
  const [pdfNote, setPdfNote] = useState<{ text: string; warn: boolean } | null>(null);
  const [readingPdf, setReadingPdf] = useState(false);
  const [articleRef, setArticleRef] = useState("");
  const [fetching, setFetching] = useState(false);
  const [fetchNote, setFetchNote] = useState<{ text: string; warn: boolean } | null>(null);
  const pdfAbort = useRef<AbortController | null>(null);
  const fetchAbort = useRef<AbortController | null>(null);
  const reads = useReadings(session);
  const body = useRef<HTMLDivElement>(null);
  const activeKey = [...reads].find(([, r]) => r.active)?.[0];

  useEffect(() => {
    if (!activeKey) return;
    body.current?.querySelector(`[data-read="${CSS.escape(activeKey)}"]`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [activeKey]);

  /** Back to the open paper. An article still on its way must not replace it later. */
  const leavePasting = () => {
    fetchAbort.current?.abort();
    setPasting(false);
  };
  const open = (doc: PaperDocument) => {
    leavePasting();
    session.setPaper(doc);
  };

  const placeOf = (t: PaperTarget) => {
    const box = body.current?.querySelector(`[data-read="${CSS.escape(t.key)}"]`);
    return t.line ? box?.querySelector(`[data-line="${t.line}"]`) : ((t.span && box?.querySelector("mark")) ?? box);
  };
  // A verdict's evidence asked to be shown: scroll to it and keep it marked until other evidence
  // is shown, the paper changes or a run starts. The paper effect comes first, so a focus that
  // arrives with a new paper still wins.
  const [mark, setMark] = useState<Session["paperFocus"]>(null);
  useEffect(() => setMark(null), [paper]);
  useEffect(() => {
    if (!session.running) return;
    setMark(null);
    leavePasting(); // A run reads the open paper, so that is what the panel shows; the draft is kept.
  }, [session.running]);
  useEffect(() => {
    const focus = session.paperFocus;
    if (!focus) return;
    leavePasting();
    setMark(focus);
  }, [session.paperFocus]);
  // Once the mark is on the page: go to it. "Wide report" and "Show agents" change this panel's
  // width, which moves every line: a marked place that was in view, or on its way there, stays in view.
  useEffect(() => {
    const box = body.current;
    if (!box || !mark) return;
    placeOf(mark)?.scrollIntoView({ behavior: "smooth", block: "center" });
    let width = box.clientWidth;
    let seen = true;
    let arrived = false;
    const look = (e: Event) => {
      if (box.clientWidth !== width) return;
      const [place, view] = [placeOf(mark)?.getBoundingClientRect(), box.getBoundingClientRect()];
      const inView = !!place && place.bottom > view.top && place.top < view.bottom;
      arrived ||= inView || e.type === "scrollend";
      if (arrived) seen = inView;
    };
    const resized = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      if (seen) placeOf(mark)?.scrollIntoView({ block: "center" });
    });
    box.addEventListener("scroll", look, { passive: true });
    box.addEventListener("scrollend", look);
    resized.observe(box);
    return () => {
      box.removeEventListener("scroll", look);
      box.removeEventListener("scrollend", look);
      resized.disconnect();
    };
  }, [mark]);

  const usePasted = () => {
    if (!text.trim()) return;
    const doc = parsePlainTextPaper(text, title.trim() || undefined);
    open(code.length ? { ...doc, code } : doc);
    setDraftId(doc.id);
    setPdfNote(null);
  };

  const draft = useRef({ text, code });
  draft.current = { text, code };
  /** Changes the draft's scripts, at once also for an article that opens before React shows the change. */
  const changeCode = (next: PaperCodeFile[]) => {
    draft.current = { ...draft.current, code: next };
    setCode(next);
  };
  /** Puts a text in the draft. Another paper's text does not take over the scripts attached to the last one, nor one still being read. */
  const changeText = (next: string): string => {
    const now = draft.current;
    draft.current = { ...now, text: next };
    setText(next);
    if (!isAnotherPaper(now.text, next)) return "";
    changeCode([]);
    setDraftId(null);
    setDraftNo((n) => n + 1);
    return now.code.length ? "The scripts attached to the previous text were removed." : "";
  };

  const openPdf = async (file: File | undefined) => {
    if (!file) return;
    fetchAbort.current?.abort(); // One paper is loaded at a time, so a script attached meanwhile is that paper's.
    const ac = new AbortController();
    pdfAbort.current = ac;
    setReadingPdf(true);
    setPdfNote({ text: `Reading ${file.name}…`, warn: false });
    try {
      const pdf = await readPdfText(file, ac.signal);
      if (!pdf.text) {
        setPdfNote({ text: `${file.name} has no text layer (a scanned image?), so nothing could be read. Paste the paper's text instead.`, warn: true });
        return;
      }
      const removed = changeText(pdf.text);
      setTitle(pdf.title ?? "");
      const skipped = pdf.skippedPages ? ` Only the first ${MAX_PDF_PAGES} of its ${pdf.pages} pages were read.` : "";
      setPdfNote({ text: `Read ${pdf.pages} page${pdf.pages === 1 ? "" : "s"} of ${file.name} in your browser; nothing was uploaded.${skipped} Check the text and title below: headings should sit on lines of their own.${removed && ` ${removed}`}`, warn: Boolean(skipped) });
    } catch (err) {
      if (ac.signal.aborted) {
        setPdfNote({ text: `Stopped reading ${file.name}.`, warn: false });
        return;
      }
      const name = err instanceof Error ? err.name : "";
      setPdfNote({ text: name === "PasswordException" ? `${file.name} is password-protected, so it could not be read.` : `${file.name} could not be read as a PDF${err instanceof Error && err.message ? ` (${err.message})` : ""}.`, warn: true });
    } finally {
      pdfAbort.current = null;
      setReadingPdf(false);
    }
  };

  const openByRef = async (input = articleRef) => {
    const ref = parseArticleRef(input);
    if (!ref) {
      setFetchNote({ text: "Enter a PMCID such as PMC12345678, or a DOI such as 10.3389/fpsyg.2025.1612768.", warn: true });
      return;
    }
    const ac = new AbortController();
    fetchAbort.current = ac;
    setFetching(true);
    setFetchNote({ text: "Reading the article from PubMed Central…", warn: false });
    try {
      const { paper: doc } = await openArticle(ref, ac.signal);
      ac.signal.throwIfAborted();
      const scripts = scriptsForArticle(draft.current);
      session.setPaper(scripts.length ? { ...doc, code: scripts } : doc);
      if (scripts.length) changeCode([]); // They moved: the next article opened does not get them too.
      setFetchNote(null);
      setPasting(false);
    } catch (err) {
      setFetchNote(ac.signal.aborted ? { text: "Stopped: another paper was opened or a run started first. Open the article again to check it.", warn: false } : { text: err instanceof Error ? err.message : String(err), warn: true });
    } finally {
      setFetching(false);
    }
  };

  // "/?paper=<PMCID or DOI>" (the links on /real-papers) opens that paper the way the Paste view's button does.
  const linked = useRef(false);
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("paper");
    if (!ref || linked.current) return;
    linked.current = true;
    setPasting(true);
    setArticleRef(ref);
    void openByRef(ref);
    // Once, on the first render: a later change of the field is the visitor's own.
  }, []);

  return (
    <Panel
      title="Paper"
      icon={<BookOpenText className="size-4" />}
      className={className}
      actions={
        <>
          <Button size="sm" className={PICK} variant={!pasting && paper?.id === DEMO_PAPER.id ? "secondary" : "ghost"} onClick={() => open(DEMO_PAPER)} disabled={session.running}>
            <FlaskConical className="size-3.5 @max-[29rem]:hidden" aria-hidden /> Sample
          </Button>
          <Button size="sm" className={PICK} variant={!pasting && paper?.id === REAL_PAPER.id ? "secondary" : "ghost"} onClick={() => open(REAL_PAPER)} disabled={session.running} title="Three paragraphs of a published open-access paper">
            <ScrollText className="size-3.5 @max-[29rem]:hidden" aria-hidden /> <span>Real<span className="@max-[17rem]:hidden"> paper</span></span>
          </Button>
          <Button size="sm" className={PICK} variant={!pasting && paper?.id === RECORDED_PAPER.id ? "secondary" : "ghost"} onClick={() => open(RECORDED_PAPER)} disabled={session.running} title="A published open-access paper with the R script its authors share">
            <FileCode2 className="size-3.5 @max-[29rem]:hidden" aria-hidden /> With code
          </Button>
          <Button size="sm" className={PICK} variant={pasting ? "secondary" : "ghost"} onClick={() => setPasting(true)} disabled={session.running}>
            <ClipboardPaste className="size-3.5 @max-[29rem]:hidden" aria-hidden /> Paste
          </Button>
        </>
      }
    >
      <div ref={body} tabIndex={0} role="region" aria-label="Paper text" className="h-full overflow-y-auto focus-visible:-outline-offset-2!">
        {pasting ? (
          <div className="space-y-2 p-3">
            <p className="text-[0.75rem] leading-[1.125rem] text-muted">Open a paper by its number, as a PDF, or as pasted text. Without a key, fixed rules check the numbers it reports. With your key or the shared free model, a live model also reads the rest, attached analysis code included.</p>
            <form
              className="flex flex-wrap items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void openByRef();
              }}
            >
              <input
                value={articleRef}
                onChange={(e) => setArticleRef(e.target.value)}
                readOnly={fetching}
                placeholder="PMCID or DOI"
                aria-label="PMCID or DOI of an open-access paper"
                className="h-7 min-w-52 flex-1 rounded-lg border border-line bg-surface px-2 text-[0.75rem] placeholder:text-faint focus:border-accent focus:outline-none"
              />
              <Button size="sm" type="submit" disabled={session.running || fetching || readingPdf || !articleRef.trim()}>
                <Download className="size-3.5" aria-hidden /> Open from PubMed Central
              </Button>
            </form>
            <p role="status" className={cx("text-[0.71875rem] leading-[1.0625rem]", fetchNote?.warn ? "text-warn" : "text-muted")}>
              {fetchNote?.text ?? "Your browser reads the full text from PubMed Central at NCBI (eutils.ncbi.nlm.nih.gov); nothing passes through this site."}{" "}
              <button type="button" className="inline-flex items-center gap-1 text-accent hover:underline disabled:opacity-50" onClick={() => setBatching(true)} disabled={!session.network}>
                <ListChecks className="size-3" aria-hidden /> Check a list of papers
              </button>
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="sm" onClick={() => pdfPicker.current?.click()} disabled={session.running || readingPdf}>
                <FileText className="size-3.5" aria-hidden /> Open PDF
              </Button>
              <input
                ref={pdfPicker}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  void openPdf(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {readingPdf ? (
                <Button size="sm" variant="ghost" onClick={() => pdfAbort.current?.abort()}>
                  Cancel
                </Button>
              ) : (
                <span className="text-[0.71875rem] text-faint">or paste the text below; a line that is only a heading, such as Methods, starts a section</span>
              )}
            </div>
            {pdfNote && (
              <p role="status" className={cx("text-[0.71875rem] leading-[1.0625rem]", pdfNote.warn ? "text-warn" : "text-muted")}>
                {pdfNote.text}
              </p>
            )}
            <input aria-label="Paper title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="h-8 w-full rounded-lg border border-line bg-surface px-2.5 text-[0.8125rem]" />
            <textarea
              aria-label="Paper text"
              value={text}
              onChange={(e) => {
                const removed = changeText(e.target.value);
                if (removed) setPdfNote({ text: removed, warn: false });
              }}
              rows={8}
              placeholder="Abstract…"
              className="w-full resize-y rounded-lg border border-line bg-surface px-2.5 py-2 font-mono text-[0.75rem] leading-[1.125rem]"
            />
            <CodeFiles key={draftNo} code={code} onChange={changeCode} disabled={session.running} />
            <Button variant="primary" size="sm" onClick={usePasted} disabled={!text.trim() || session.running}>
              Use this paper
            </Button>
          </div>
        ) : paper ? (
          <article className="px-4 py-3">
            {paper.source.kind === "demo" && <Badge tone="warn">Fictional sample paper with planted errors</Badge>}
            {paper.source.kind === "fetched" && (
              <>
                <Badge tone="info">Open-access paper · full text from PubMed Central</Badge>
                {paper.source.note && <p className="mt-1.5 text-[0.71875rem] leading-[1.0625rem] text-muted">{paper.source.note}</p>}
              </>
            )}
            {paper.source.kind === "excerpt" && (
              <>
                <Badge tone="info">Real published paper · excerpt · CC BY 4.0</Badge>
                {paper.source.note && <p className="mt-1.5 text-[0.71875rem] leading-[1.0625rem] text-muted">{paper.source.note}</p>}
              </>
            )}
            <h1 className="mt-2 text-[0.9375rem] leading-[1.3125rem] font-semibold tracking-tight">{paper.title}</h1>
            {(paper.authors?.length || paper.venue) && (
              <p className="mt-1 text-[0.75rem] leading-[1.125rem] text-muted">
                {[paper.authors?.join(", "), paper.venue, paper.year].filter(Boolean).join(" · ")}
              </p>
            )}
            {paper.doi &&
              (paper.source.kind === "excerpt" || paper.source.kind === "fetched" ? (
                <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noopener noreferrer" className="mt-0.5 block font-mono text-[0.6875rem] text-accent underline-offset-2 hover:underline">
                  doi:{paper.doi}
                </a>
              ) : (
                <p className="mt-0.5 font-mono text-[0.6875rem] text-faint">doi:{paper.doi}</p>
              ))}
            {(paper.source.kind === "fetched" || paper.source.kind === "pasted") && (
              <div className="mt-2 space-y-1.5">
                <CodeFiles
                  key={paper.id}
                  code={paper.code ?? []}
                  repositories={paper.repositories ?? []}
                  onChange={(files) => {
                    session.setPaper((now) => (now?.id === paper.id ? { ...now, code: files } : now));
                    if (paper.id === draftId) setCode(files);
                  }}
                  disabled={session.running}
                />
                {!!paper.code?.length && session.mode === "rules" && <p className="text-[0.71875rem] leading-[1.0625rem] text-warn">Without a key, the rules look in this code only for a one-sided test or an outlier cutoff. To compare it with the paper step by step, add a key, or take the shared free model, under “Use your own model”.</p>}
              </div>
            )}
            {paper.sections.map((s) => {
              const r = reads.get(`s:${s.id}`);
              const marked = mark?.key === `s:${s.id}` ? mark : null;
              return (
                <section
                  key={s.id}
                  data-read={`s:${s.id}`}
                  className={cx(
                    // Square on the right: Safari draws a faint arc at a round corner that has no border.
                    "mt-3 rounded-l-lg border-l-2 py-0.5 pl-2.5 transition-colors duration-500",
                    marked ? cx("border-mark", !marked.span && MARK) : r?.active ? "apv-pulse border-accent bg-accent-soft/60" : r ? "border-accent/50" : "border-transparent",
                  )}
                >
                  <h2 className="flex items-center gap-2 text-[0.75rem] font-semibold tracking-wide text-muted uppercase">
                    {s.heading}
                    {r && <span className="text-[0.65625rem] font-normal tracking-normal normal-case text-accent">{readingLabel(r.by, r.active, session.runMode === "rules")}</span>}
                  </h2>
                  {paragraphsOf(s.text).map((p) => {
                    const [from, to] = (marked?.span ?? [0, 0]).map((n) => Math.min(Math.max(n - p.at, 0), p.text.length)) as [number, number];
                    return (
                      <p key={p.at} className={cx("text-[0.78125rem] leading-[1.1875rem] wrap-anywhere", s.kind === "table" ? "border-t border-line py-1 tabular-nums first-of-type:border-0" : "mt-1")}>
                        {p.text.slice(0, from)}
                        {to > from && <mark className={cx("box-decoration-clone rounded-sm text-inherit", MARK)}>{p.text.slice(from, to)}</mark>}
                        {p.text.slice(to)}
                      </p>
                    );
                  })}
                </section>
              );
            })}
            {paper.code?.map((f) => {
              const r = reads.get(`c:${f.path}`);
              return (
                <section key={f.path} data-read={`c:${f.path}`} className={cx("mt-4 overflow-hidden rounded-lg border", r?.active ? "apv-pulse border-accent" : r ? "border-accent/50" : "border-line")}>
                  <header className="flex items-center gap-2 border-b border-line bg-surface-2 px-2.5 py-1 font-mono text-[0.6875rem] text-muted">
                    <span className="min-w-0 wrap-anywhere">
                      {f.path}
                      {f.from && <span className="block text-[0.65625rem] text-faint">{f.from}</span>}
                    </span>
                    {r && <span className="font-sans text-[0.65625rem] text-accent">{readingLabel(r.by, r.active, session.runMode === "rules")}</span>}
                  </header>
                  <pre className="overflow-x-auto py-1.5 font-mono text-[0.6875rem] leading-[1.0625rem]">
                    {f.content.split("\n").map((line, i) => (
                      <div key={i} data-line={i + 1} className={cx("flex transition-colors duration-500", mark?.key === `c:${f.path}` && mark.line === i + 1 && cx(MARK, "font-semibold shadow-[inset_2px_0_0_var(--mark)] [&>span:first-child]:text-fg"))}>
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
          <p className="p-4 text-[0.8125rem] text-muted">No paper loaded.</p>
        )}
      </div>
      {batching && <BatchDialog session={session} onClose={() => setBatching(false)} />}
    </Panel>
  );
}
