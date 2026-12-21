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

/**
 * One GET, tried a second time after a pause when the network fails or the host answers 429
 * or 5xx: both hosts now and then refuse a request (an NCBI refusal comes without CORS headers,
 * so the browser reports only "Failed to fetch"), and the next one usually goes through.
 */
async function get(url: string, signal?: AbortSignal, pauseMs = 1500): Promise<Response> {
  const once = () => fetch(url, { signal: signal ?? null, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
  const host = new URL(url).host;
  let res: Response | undefined;
  try {
    res = await once();
    if (res.status !== 429 && res.status < 500) return res;
  } catch (err) {
    if (signal?.aborted) throw err;
  }
  await new Promise((ok) => setTimeout(ok, pauseMs));
  signal?.throwIfAborted();
  try {
    return await once();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error(`${host} could not be reached${res ? ` (it answered ${res.status})` : ""}. Try again in a moment.`);
  }
}

/** The PMCID of the PubMed Central record whose DOI is this one, or null when there is none. */
async function pmcidForDoi(doi: string, signal?: AbortSignal, pauseMs?: number): Promise<string | null> {
  const search = await get(`${EUTILS}/esearch.fcgi?${new URLSearchParams({ db: "pmc", term: `${doi}[doi]`, retmode: "json", retmax: "20", tool: TOOL })}`, signal, pauseMs);
  if (!search.ok) throw new Error(`PubMed Central answered ${search.status}`);
  const ids = ((await search.json()) as { esearchresult?: { idlist?: string[] } }).esearchresult?.idlist ?? [];
  if (!ids.length) return null;
  const summary = await get(`${EUTILS}/esummary.fcgi?${new URLSearchParams({ db: "pmc", id: ids.join(","), retmode: "json", tool: TOOL })}`, signal, pauseMs);
  if (!summary.ok) throw new Error(`PubMed Central answered ${summary.status}`);
  const result = ((await summary.json()) as { result?: Record<string, { articleids?: Array<{ idtype: string; value: string }> }> }).result ?? {};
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
  const xml = await res.text();
  if (xml.length > MAX_BYTES) throw new Error("The article's XML is larger than 5 MB.");
  try {
    return parseJats(xml);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(why.includes("no body text") ? `PubMed Central does not offer ${pmcid}'s full text for download, so it cannot be read here. Paste its text or open its PDF instead.` : `${pmcid} could not be read (${why}).`);
  }
}
