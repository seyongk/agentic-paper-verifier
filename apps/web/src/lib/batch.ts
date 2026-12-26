import { AgentRuntime, ScriptedRouter, resolveLimits, type CodedToolSandbox, type LoadedNetwork } from "@apv/core";
import { createVerifierActions, type PaperDocument, type PublishedReport } from "@apv/core/verifier";
import { createDemoPolicy } from "../demo/script.ts";
import { openArticle, parseArticleRef } from "./pmc.ts";
import { RULE_MODEL } from "./providers.ts";

/**
 * Checks a list of open-access papers with the keyless rule-based check, one after another, for a
 * reader who screens many papers at once. Each paper is fetched from PubMed Central through NCBI
 * (lib/pmc.ts) and checked by the same runtime, network and rules as one paper on the page. Every
 * consent request is declined without asking, so the only host contacted is NCBI: the public-record
 * lookup (OpenAlex) and the effect-size MCP server, which ask the visitor per site on the page, are
 * skipped and their verdicts read "unverifiable".
 */

export const MAX_BATCH = 20;
/** NCBI asks clients without an API key for at most 3 requests a second; one paper takes up to 3. */
const PAUSE_MS = 1100;

export interface Mismatch {
  claimId: string;
  /** The printed numbers, as the report quotes them. */
  printed: string;
  rationale: string;
  /** At α = .05, from the report's own words. "undecided" where the sentence also prints the
   *  multivariate statistic the F comes from, so the rules do not say which number is wrong. */
  significance: "changes" | "unchanged" | "undecided";
}

export type BatchRow =
  | { input: string; ok: true; title: string; doi: string | null; pmcid: string | null; numbers: number; toReader: number; mismatches: Mismatch[] }
  | { input: string; ok: false; error: string };

export interface BatchDeps {
  network: LoadedNetwork;
  codedTools: CodedToolSandbox;
  pageOrigin: string;
  signal?: AbortSignal;
  onRow?: (row: BatchRow, index: number) => void;
  /** Test seams. */
  open?: typeof openArticle;
  pauseMs?: number;
}

/** The same paper however it is written: a PMCID upper-cased, a DOI lower-cased (DOIs ignore case). */
function refKey(input: string): string {
  const ref = parseArticleRef(input);
  return ref ? ("pmcid" in ref ? ref.pmcid : `doi:${ref.doi.toLowerCase()}`) : input.toLowerCase();
}

/** One reference per line (a DOI may hold commas and semicolons), repeats of the same reference dropped, in order. */
export function parseBatchInput(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const s = raw.trim();
    if (s && !seen.has(refKey(s))) {
      seen.add(refKey(s));
      out.push(s);
    }
  }
  return out;
}

/** The rule-based check of one paper, with every consent declined; null when it held nothing to report on. */
export async function checkOne(paper: PaperDocument, deps: Pick<BatchDeps, "network" | "codedTools" | "pageOrigin" | "signal">): Promise<PublishedReport | null> {
  let report: PublishedReport | null = null;
  const runtime = new AgentRuntime({
    pageOrigin: deps.pageOrigin,
    router: new ScriptedRouter(createDemoPolicy(() => paper), { model: RULE_MODEL, thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: false, scope: "once" }) },
    limits: resolveLimits({}),
    actions: createVerifierActions({ origin: deps.pageOrigin, getPaper: () => paper, onReport: (r) => (report = r) }),
    peerPolicy: { mode: "open" },
    allowedPeers: [],
    codedTools: deps.codedTools,
  });
  const res = await runtime.run({ network: deps.network, input: "Verify the key claims of this paper.", ...(deps.signal ? { signal: deps.signal } : {}) });
  if (res.status !== "completed") throw new Error(res.error?.message ?? "the check did not finish");
  return report;
}

function significanceOf(rationale: string): Mismatch["significance"] {
  if (/changes significance/.test(rationale)) return "changes";
  if (/which F is converted from/.test(rationale)) return "undecided";
  return "unchanged";
}

function summarize(input: string, paper: PaperDocument & { pmcid?: string }, report: PublishedReport | null): BatchRow {
  const numbers = (report?.verdicts ?? []).filter((v) => v.checks);
  return {
    input,
    ok: true,
    title: paper.title,
    doi: paper.doi ?? null,
    pmcid: paper.pmcid ?? null,
    numbers: numbers.length,
    toReader: numbers.filter((v) => v.status === "inconclusive").length,
    mismatches: numbers
      .filter((v) => v.status === "contradicted")
      .map((v) => ({ claimId: v.claim_id, printed: v.checks!, rationale: v.rationale, significance: significanceOf(v.rationale) })),
  };
}

export async function checkPapers(inputs: string[], deps: BatchDeps): Promise<BatchRow[]> {
  const open = deps.open ?? openArticle;
  const pause = deps.pauseMs ?? PAUSE_MS;
  const rows: BatchRow[] = [];
  // A DOI and a PMCID of the same paper are one paper: it is checked and counted once.
  const done = new Set<string>();
  for (const [i, input] of inputs.slice(0, MAX_BATCH).entries()) {
    if (deps.signal?.aborted) break;
    if (i > 0 && pause > 0) await new Promise((r) => setTimeout(r, pause));
    let row: BatchRow;
    const ref = parseArticleRef(input);
    if (!ref) row = { input, ok: false, error: "Not a PMCID or DOI." };
    else {
      try {
        const { paper, pmcid } = await open(ref, deps.signal);
        const key = pmcid ?? (paper.doi ? `doi:${paper.doi.toLowerCase()}` : null);
        if (key && done.has(key)) row = { input, ok: false, error: "The same paper as an earlier line; checked once." };
        else {
          if (key) done.add(key);
          const report = await checkOne(paper, deps);
          if (!report) throw new Error("The check finished without a report.");
          row = summarize(input, { ...paper, ...(pmcid ? { pmcid } : {}) }, report);
        }
      } catch (err) {
        if (deps.signal?.aborted) break;
        row = { input, ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
    rows.push(row);
    deps.onRow?.(row, i);
  }
  return rows;
}

/** A spreadsheet cell: quoted, and a leading =, +, - or @ neutralised so a spreadsheet does not run it as a formula. */
const cell = (v: string | number | boolean | null) => {
  const s = v === null ? "" : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

/** One line per mismatch, and one per paper without any (or that could not be read), so every input appears. */
export function toCsv(rows: BatchRow[]): string {
  const head = ["input", "doi", "pmcid", "title", "numbers_checked", "left_to_reader", "claim_id", "printed", "significance_at_05", "rationale", "error"];
  const lines = [head.map(cell).join(",")];
  for (const r of rows) {
    if (!r.ok) {
      lines.push([r.input, null, null, null, null, null, null, null, null, null, r.error].map(cell).join(","));
      continue;
    }
    const base = [r.input, r.doi, r.pmcid, r.title, r.numbers, r.toReader];
    if (!r.mismatches.length) lines.push([...base, null, null, null, null, null].map(cell).join(","));
    for (const m of r.mismatches) lines.push([...base, m.claimId, m.printed, m.significance, m.rationale, null].map(cell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
