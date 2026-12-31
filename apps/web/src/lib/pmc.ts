import { parseJats, type JatsPaper } from "@apv/core/verifier";

/**
 * Opens an open-access article by PMCID or DOI, from the visitor's browser, through NCBI
 * E-utilities alone: esearch finds PubMed Central records for a DOI, esummary gives each one's
 * DOI so only an exact match is taken (esearch matches a DOI's parts anywhere in a record), and
 * efetch (`db=pmc`) gives the full text as JATS XML. All three send
 * `Access-Control-Allow-Origin: *` (checked 2026-12-21). Europe PMC's search and full-text
 * endpoints also allow it but answered 500 and 503 that day, so they are not used.
 * The visitor asks for the article by pressing the button, and the page names the host first.
 */

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const MAX_BYTES = 5_000_000;
const TOOL = "agentic-paper-verifier";

export type ArticleRef = { pmcid: string } | { doi: string };

/** A PMCID ("PMC123", "pmc123" or a PMC article URL) or a DOI ("10.x/…", "doi:…" or a doi.org URL); null otherwise. */
export function parseArticleRef(input: string): ArticleRef | null {
  const s = input.trim();
  const pmc = s.match(/^(?:https?:\/\/(?:www\.)?(?:ncbi\.nlm\.nih\.gov\/pmc\/articles|pmc\.ncbi\.nlm\.nih\.gov\/articles)\/)?(PMC\d{4,9})\/?$/i);
  if (pmc) return { pmcid: pmc[1]!.toUpperCase() };
  // A query or fragment is not part of the DOI and is never sent on.
  if (/^https?:\/\/(?:dx\.)?doi\.org\//i.test(s)) {
    let path: string;
    try {
      path = decodeURIComponent(new URL(s).pathname.slice(1));
    } catch {
      return null;
    }
    return /^10\.\d{4,9}\/\S+$/.test(path) ? { doi: path.replace(/[.,;]+$/, "") } : null;
  }
  const doi = s.replace(/[?#].*$/, "").match(/^(?:doi:\s*)?(10\.\d{4,9}\/\S+)$/i);
  if (doi) return { doi: doi[1]!.replace(/[.,;]+$/, "") };
  return null;
}

const WAIT_MS = 30_000;

/**
 * One GET, read to its end, tried up to five times when the network fails or the host answers 429 or 5xx. NCBI now
 * and then refuses a request (without CORS headers, so the browser reports only "Failed to fetch")
 * and the next one usually goes through; on 2026-12-31 every second one failed for ten minutes.
 */
async function get(url: string, signal?: AbortSignal, pauseMs = 1500): Promise<{ ok: boolean; status: number; text: string }> {
  for (let left = 4; ; left--) {
    const limit = AbortSignal.timeout(WAIT_MS);
    try {
      const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, limit]) : limit, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
      if (!left || (res.status !== 429 && res.status < 500)) return { ok: res.ok, status: res.status, text: res.ok ? await res.text() : "" };
    } catch (err) {
      if (signal?.aborted) throw err;
      // A host that does not answer at all is not asked again: five such waits would be minutes.
      if (limit.aborted) throw new Error(`${new URL(url).host} did not answer within ${WAIT_MS / 1000} seconds. Try again in a moment.`);
      if (!left) throw new Error(`${new URL(url).host} could not be reached. Try again in a moment.`);
    }
    await new Promise((ok) => setTimeout(ok, pauseMs));
    signal?.throwIfAborted();
  }
}

/** The PMCID of the PubMed Central record whose DOI is this one, or null when there is none. */
async function pmcidForDoi(doi: string, signal?: AbortSignal, pauseMs?: number): Promise<string | null> {
  const search = await get(`${EUTILS}/esearch.fcgi?${new URLSearchParams({ db: "pmc", term: `${doi}[doi]`, retmode: "json", retmax: "20", tool: TOOL })}`, signal, pauseMs);
  if (!search.ok) throw new Error(`PubMed Central answered ${search.status}`);
  const ids = (JSON.parse(search.text) as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? [];
  if (!ids.length) return null;
  const summary = await get(`${EUTILS}/esummary.fcgi?${new URLSearchParams({ db: "pmc", id: ids.join(","), retmode: "json", tool: TOOL })}`, signal, pauseMs);
  if (!summary.ok) throw new Error(`PubMed Central answered ${summary.status}`);
  const result = (JSON.parse(summary.text) as { result?: Record<string, { articleids?: Array<{ idtype: string; value: string }> }> }).result ?? {};
  for (const id of ids) {
    const articleIds = result[id]?.articleids ?? [];
    if (articleIds.some((a) => a.idtype === "doi" && a.value.toLowerCase() === doi.toLowerCase())) return articleIds.find((a) => a.idtype === "pmcid")?.value ?? `PMC${id}`;
  }
  return null;
}

export async function openArticle(ref: ArticleRef, signal?: AbortSignal, pauseMs?: number): Promise<JatsPaper> {
  const pmcid = "pmcid" in ref ? ref.pmcid : await pmcidForDoi(ref.doi, signal, pauseMs);
  if (!pmcid) throw new Error("No PubMed Central record with this DOI was found, so its full text cannot be read here. Paste its text or open its PDF instead.");
  const q = new URLSearchParams({ db: "pmc", id: pmcid.replace(/^PMC/i, ""), rettype: "xml", tool: TOOL });
  const res = await get(`${EUTILS}/efetch.fcgi?${q}`, signal, pauseMs);
  if (!res.ok) throw new Error(`PubMed Central answered ${res.status}`);
  const xml = res.text;
  if (xml.length > MAX_BYTES) throw new Error("The article's XML is larger than 5 MB.");
  try {
    return parseJats(xml);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(why.includes("no body text") ? `PubMed Central does not offer ${pmcid}'s full text for download, so it cannot be read here. Paste its text or open its PDF instead.` : `${pmcid} could not be read (${why}).`);
  }
}
