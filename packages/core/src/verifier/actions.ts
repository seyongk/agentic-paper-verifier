import type { ActionContext, ActionResult, JsonObject, JsonValue, SiteActionDefinition } from "../types.ts";
import { ANSWER_MS, isPlainObject, readAgain, within } from "../util.ts";
import { buildPack, compareTexts, DIRECTIONS, readRows, type Direction, type Pack } from "./compare.ts";
import { outline, searchPaper, type PaperDocument } from "./paper.ts";

/** Names of the verifier's site actions, as listed in the manifest's `actions.agentTools`. */
export const VERIFIER_ACTIONS = [
  "get_paper_outline",
  "read_paper_section",
  "search_paper",
  "read_code_file",
  "lookup_scholarly_record",
  "publish_report",
  "get_code_comparison_text",
  "check_code_rows",
  "report_code_comparison",
] as const;

export type ReportStatus = "supported" | "contradicted" | "inconclusive" | "unverifiable";

/** Longest part of a section that `read_paper_section` returns at once. */
const SECTION_PART = 12000;
/** Characters of numbered code lines returned per read; a longer file comes in parts of whole lines. */
const CODE_PART = 16000;

/**
 * The part of a code file that starts at line `from` (1-based): whole numbered lines up to
 * CODE_PART characters, so a part never ends inside a line the reader would then misread.
 * A line too long to fit alone is cut and named in `cut`. `next` is the 0-based index after the part.
 */
function codePart(lines: string[], from: number): { rows: string[]; next: number; cut?: number } {
  const rows: string[] = [];
  let size = 0;
  let next = from - 1;
  let cut: number | undefined;
  for (; next < lines.length; next++) {
    const row = `${String(next + 1).padStart(3)}  ${lines[next]}`;
    // `size` counts each row with the newline after it, so this is the joined length with `row` added.
    if (rows.length && size + row.length > CODE_PART) break;
    if (row.length > CODE_PART) cut = next + 1;
    rows.push(row.slice(0, CODE_PART));
    size += row.length + 1;
  }
  return cut === undefined ? { rows, next } : { rows, next, cut };
}

/** The report the Synthesis agent publishes to the page through `publish_report`. */
export interface PublishedReport {
  title: string;
  summary: string;
  /** `about: "code"` marks an item of the code comparison: its status says whether paper and code do the same, not whether a claim holds. `extra`: a step of the code that the paper does not describe. `small`: no reported result should change by it. */
  verdicts: Array<{ claim_id: string; claim: string; status: ReportStatus; rationale: string; evidence: string[]; checks?: string; about?: "code"; extra?: true; small?: true }>;
}

export interface VerifierEnvironment {
  /** Origin that owns these actions (the page's origin). */
  origin: string;
  getPaper: () => PaperDocument | null;
  onReport: (report: PublishedReport) => void;
  fetch?: typeof fetch;
}

const OPENALEX = "https://api.openalex.org";

/** A title's words in order, case, punctuation and OpenAlex's inline tags (<i>, <sub>) aside. */
const titleWords = (t: string) => (t.normalize("NFKC").replace(/<\/?[a-z]{1,10}>/gi, " ").replace(/&amp;/gi, "&").replace(/&/g, " and ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
/** A hyphen or an en dash counts only before a space: "Withdrawn-depressed symptoms" is a title. */
const MARK_PREFIX = /^\s*(retracted|retraction|withdrawn)\s*(?:[:\u2014]|[\u2013-]\s)\s*/i;
const RETRACTED_SUFFIX = /\s*[([]\s*retracted\b[^)\]]*[)\]]\s*\.?\s*$/i;
/** A record's title without the retraction marks publishers add to it ("RETRACTED: …", "… (Retracted article)"). */
const unmarked = (t: string) => t.replace(MARK_PREFIX, "").replace(RETRACTED_SUFFIX, "");
/** Whether a title carries the mark of a withdrawal, which is not a retraction, or of a retraction. */
const titleMark = (t: string) => (unmarked(t) === t ? null : MARK_PREFIX.exec(t)?.[1]?.toLowerCase() === "withdrawn" && !RETRACTED_SUFFIX.test(t) ? "withdrawn" : "retracted");
const SEARCH_SIZE = 10;
/** OpenAlex types that are about a paper rather than a paper: they neither dispute a retraction nor stand in for the paper. */
const ABOUT_A_PAPER = new Set(["letter", "editorial", "erratum", "retraction", "paratext", "peer-review", "supplementary-materials"]);
/** Below this many words a title is too common to tell, without a year, that the paper's own record is among the top results. */
const DISTINCT_TITLE_WORDS = 6;
/** Marked references read at once. With more, how many of them are not pulled would be a guess, so none are reported. */
const REFERENCES_READ = 100;
/** Retracted references named one by one; `retracted_count` counts them all. */
const REFERENCES_SHOWN = 25;
/** Retracted references whose retraction notice is read for its date: two short requests each would add up. */
const NOTICES_READ = 3;

/**
 * OpenAlex also sets `is_retracted` on a paper that a corrected version replaced and on a Cochrane
 * review withdrawn as out of date, and only then leaves `is_pulled` off (help.openalex.org/data/works/pulled).
 */
const isKept = (r: Record<string, unknown>) => r["is_retracted"] !== false && r["is_pulled"] === false;
const NOT_PULLED = "Marked as retracted but not as pulled from the record. OpenAlex does so for a paper that a corrected version replaced and for a Cochrane review that went out of date.";
const workId = (id: unknown) => /^https:\/\/openalex\.org\/(W\d+)$/.exec(String(id))?.[1];
const bareDoi = (doi: unknown) => (typeof doi === "string" ? doi.replace(/^https:\/\/doi\.org\//i, "") : null);

/** A record's date as far as it is stated ("2010-02"): OpenAlex fills a missing day or month in with the first. */
function statedDate(r: Record<string, unknown>): string | null {
  const date = r["publication_date"], precision = r["publication_date_precision"];
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return date.slice(0, precision === "day" ? 10 : precision === "month" ? 7 : 4);
}

/** One read of the OpenAlex API, its body included. Fails with a sentence for the report. */
function openAlex(path: string, doFetch: typeof fetch, signal: AbortSignal): Promise<{ ok: boolean; status: number; body: unknown }> {
  return within(ANSWER_MS, signal, () => new Error(`OpenAlex did not answer within ${ANSWER_MS / 1000} s.`), async (s) => {
    try {
      const res = await readAgain(() => doFetch(`${OPENALEX}${path}`, { signal: s, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" }), s);
      return { ok: res.ok, status: res.status, body: res.ok ? await res.json() : null };
    } catch (err) {
      if (s.aborted) throw err;
      throw new Error(err instanceof SyntaxError ? "OpenAlex gave an answer this page cannot read." : "OpenAlex could not be reached.");
    }
  });
}

/**
 * Which of the works a record cites OpenAlex marks as retracted, the first ones with the date of the
 * retraction notice, and which it marks so without counting them as pulled. Null when the record lists no
 * references; a `note` instead of the count when OpenAlex did not say, since that is not "none".
 */
async function retractedReferences(work: Record<string, unknown>, doFetch: typeof fetch, signal: AbortSignal): Promise<JsonObject | null> {
  const id = workId(work["id"]);
  const listed = work["referenced_works_count"];
  if (!id || typeof listed !== "number" || listed < 1) return null;
  const unknown = (why: string) => ({ listed, note: `The references were not checked for retractions: ${why}` });
  /** The notice that retracted a work, as far as OpenAlex holds it: about 4 in 10 have one. */
  const notice = async (r: Record<string, unknown>): Promise<JsonObject> => {
    const notices = Array.isArray(r["pull_notice_works"]) ? r["pull_notice_works"].filter(isPlainObject) : [];
    const noticeId = workId(notices.find((n) => n["link_type"] === "retraction")?.["id"]);
    if (!noticeId) return {};
    try {
      const { body } = await openAlex(`/works/${noticeId}?select=doi,publication_date,publication_date_precision`, doFetch, signal);
      const on = isPlainObject(body) ? statedDate(body) : null;
      return on ? { retracted_on: on, notice_doi: bareDoi((body as JsonObject)["doi"]) } : {};
    } catch (err) {
      if (signal.aborted) throw err;
      return {};
    }
  };
  try {
    const { ok, status, body } = await openAlex(`/works?filter=cited_by:${id},is_retracted:true&select=title,doi,publication_year,is_pulled,pull_notice_works&corpus=all&per-page=${REFERENCES_READ}`, doFetch, signal);
    if (!ok) return unknown(`OpenAlex returned HTTP ${status}.`);
    const count = isPlainObject(body) && isPlainObject(body["meta"]) ? body["meta"]["count"] : undefined;
    const works: unknown = isPlainObject(body) ? body["results"] : undefined;
    // A count that does not fit the works named, or the references listed, must not read as "none" or as a number of retractions.
    if (!Array.isArray(works) || !works.every(isPlainObject) || typeof count !== "number" || !Number.isInteger(count) || count > listed || works.length !== Math.min(count, REFERENCES_READ)) return unknown("OpenAlex gave an answer this page cannot read.");
    if (count > REFERENCES_READ) return unknown(`OpenAlex marks ${count} of them, more than this page reads.`);
    const named = (r: Record<string, unknown>) => ({
      title: typeof r["title"] === "string" ? r["title"].slice(0, 500) : null,
      year: typeof r["publication_year"] === "number" ? r["publication_year"] : null,
      doi: bareDoi(r["doi"]),
    });
    const kept = works.filter(isKept), retracted = works.filter((r) => !isKept(r));
    return {
      listed,
      retracted_count: count - kept.length,
      retracted: await Promise.all(retracted.slice(0, REFERENCES_SHOWN).map(async (r, i) => ({ ...named(r), ...(i < NOTICES_READ ? await notice(r) : {}) }))),
      ...(kept.length && { not_pulled: kept.map(named), not_pulled_note: NOT_PULLED }),
    };
  } catch (err) {
    if (signal.aborted) throw err;
    return unknown((err as Error).message);
  }
}

const ok = (data: JsonValue, receipt?: string): ActionResult => (receipt ? { outcome: "succeeded", data, receipt } : { outcome: "succeeded", data });

function noPaper(): ActionResult {
  return { outcome: "failed", data: "No paper is loaded. Ask the visitor to choose a demo paper or paste one." };
}

/** What the comparison of the attached code with the paper works on, or why there is none. */
function comparable(paper: PaperDocument | null): { pack: Pack } | { none: ActionResult } {
  if (!paper) return { none: noPaper() };
  if (!paper.code?.some((f) => f.content.trim())) return { none: { outcome: "failed", data: "No analysis code is attached to this paper, so there is nothing to compare it with. Attach the code files to the paper and ask again." } };
  return { pack: buildPack(paper) };
}

/** The two reports of a run, each kept for the action that publishes the other one. */
const REPORTS = ["checks_report", "code_report"] as const;
/** Shows a report on the page. When one question asked for the checks and the code comparison, both are shown, the checks first. */
function publish(env: VerifierEnvironment, ctx: ActionContext, key: (typeof REPORTS)[number], report: PublishedReport): JsonObject {
  const other = ctx.slyData[REPORTS.find((k) => k !== key)!] as unknown as PublishedReport | undefined;
  const all = !other ? [report] : key === "code_report" ? [other, report] : [report, other];
  env.onReport({ title: all[0]!.title, summary: all.map((r) => r.summary).join(" "), verdicts: all.length > 1 ? all.flatMap((r) => r.verdicts).map((v, i) => ({ ...v, claim_id: `C${i + 1}` })) : report.verdicts });
  return { [key]: report as unknown as JsonObject };
}

/** Where `check_code_rows` keeps a reader's rows for `report_code_comparison`. */
const rowsKey = (d: Direction) => `code_rows_${d}`;

/**
 * The verifier's page-bound capabilities, registered as site actions (the statistics checks
 * are coded tools instead: see coded-tools.ts). All reads run without
 * confirmation; `publish_report` and `report_code_comparison` are reversible writes to the page;
 * `lookup_scholarly_record` contacts OpenAlex, so the runtime asks before it runs.
 */
export function createVerifierActions(env: VerifierEnvironment): SiteActionDefinition[] {
  const doFetch = env.fetch ?? globalThis.fetch.bind(globalThis);
  const origin = env.origin;
  return [
    {
      name: "get_paper_outline",
      description: "Get the title, DOI, section list (with ids and word counts; each table is a section of its own, one line per row) and attached code files of the paper loaded on the page.",
      inputSchema: { type: "object", properties: {} },
      effect: "read",
      origin,
      handler: async () => {
        const paper = env.getPaper();
        return paper ? ok(outline(paper) as unknown as JsonValue) : noPaper();
      },
    },
    {
      name: "read_paper_section",
      description: `Read the text of one section of the loaded paper by its id from get_paper_outline. A section longer than ${SECTION_PART.toLocaleString("en-US")} characters comes in parts: call again with offset set to the next_offset the last part returned.`,
      inputSchema: {
        type: "object",
        properties: {
          section_id: { type: "string", description: "Section id, e.g. \"results\"." },
          offset: { type: "integer", description: "Character to start at; 0 or left out for the start of the section.", minimum: 0 },
        },
        required: ["section_id"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        const paper = env.getPaper();
        if (!paper) return noPaper();
        const id = String(args["section_id"]);
        const section = paper.sections.find((s) => s.id === id) ?? paper.sections.find((s) => s.heading.toLowerCase() === id.toLowerCase());
        if (!section) return { outcome: "failed", data: `No section "${id}". Sections: ${paper.sections.map((s) => s.id).join(", ")}.` };
        const total = section.text.length;
        const offset = typeof args["offset"] === "number" ? args["offset"] : 0;
        if (!Number.isInteger(offset) || offset < 0 || offset >= Math.max(total, 1)) {
          return { outcome: "failed", data: `Offset ${String(args["offset"])} is outside this section, which has ${total} characters.` };
        }
        // Parts are cut at fixed offsets, so a reader can ask for all of them at once and join them back exactly.
        const end = Math.min(total, offset + SECTION_PART);
        if (offset === 0 && end === total) return ok({ section_id: section.id, heading: section.heading, text: section.text });
        return ok({ section_id: section.id, heading: section.heading, text: section.text.slice(offset, end), offset, total_chars: total, ...(end < total ? { next_offset: end } : {}) });
      },
    },
    {
      name: "search_paper",
      description: "Find the passages of the loaded paper most relevant to a query, with their section ids.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words to look for, e.g. \"working memory t test\"." },
          max_results: { type: "integer", description: "1 to 8; default 4.", minimum: 1, maximum: 8 },
        },
        required: ["query"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        const paper = env.getPaper();
        if (!paper) return noPaper();
        const k = typeof args["max_results"] === "number" ? Math.min(8, Math.max(1, args["max_results"])) : 4;
        return ok(searchPaper(paper, String(args["query"]), k) as unknown as JsonValue);
      },
    },
    {
      name: "read_code_file",
      description: `Read an analysis code file attached to the loaded paper, by its path from get_paper_outline, with numbered lines. A file whose numbered lines pass ${CODE_PART.toLocaleString("en-US")} characters comes in parts of whole lines; every part lists part_starts, the from_line of each part, so you can ask for all the remaining parts at once.`,
      inputSchema: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path, e.g. \"analysis/main.py\"." },
          from_line: { type: "integer", description: "Line to start at; 1 or left out for the start of the file.", minimum: 1 },
        },
        required: ["path"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        const paper = env.getPaper();
        if (!paper) return noPaper();
        const file = (paper.code ?? []).find((f) => f.path === String(args["path"]));
        if (!file) return { outcome: "failed", data: `No code file "${String(args["path"])}". Files: ${(paper.code ?? []).map((f) => f.path).join(", ") || "none"}.` };
        const lines = file.content.split("\n");
        const from = typeof args["from_line"] === "number" ? args["from_line"] : 1;
        if (!Number.isInteger(from) || from < 1 || from > lines.length) {
          return { outcome: "failed", data: `Line ${String(args["from_line"])} is outside this file, which has ${lines.length} lines.` };
        }
        const { rows, next, cut } = codePart(lines, from);
        const head = { path: file.path, language: file.language ?? "text", content: rows.join("\n") };
        if (from === 1 && next === lines.length && cut === undefined) return ok(head);
        // Where every part from line 1 starts, so a reader can ask for the rest in one step
        // rather than one step per part.
        const starts: number[] = [];
        for (let at = 1; at <= lines.length; at = codePart(lines, at).next + 1) starts.push(at);
        return ok({
          ...head,
          first_line: from,
          last_line: next,
          total_lines: lines.length,
          ...(next < lines.length ? { next_line: next + 1 } : {}),
          part_starts: starts,
          ...(cut !== undefined ? { line_cut_short: cut } : {}),
        });
      },
    },
    {
      name: "lookup_scholarly_record",
      description: "Look up the paper's public record on OpenAlex (by DOI or by its exact title): publication year, venue, citation count, retraction status and, by DOI, which works it cites are retracted. A title finds only a work with the same title, word for word; give the paper's year with it when the paper prints one.",
      inputSchema: {
        type: "object",
        properties: {
          doi: { type: "string", description: "DOI, e.g. \"10.1234/abcd\"." },
          title: { type: "string", description: "The paper's full title as printed, used when there is no DOI." },
          year: { type: "integer", description: "The paper's publication year, with a title: only works from within a year of it count." },
        },
      },
      effect: "read",
      origin,
      contacts: [OPENALEX],
      handler: async (args, ctx) => {
        const doi = typeof args["doi"] === "string" && args["doi"].trim() ? args["doi"].trim().replace(/^https?:\/\/doi\.org\//i, "") : "";
        const title = typeof args["title"] === "string" ? args["title"].trim() : "";
        const rawYear = typeof args["year"] === "string" && /^\d{4}$/.test(args["year"].trim()) ? Number(args["year"]) : args["year"];
        const year = typeof rawYear === "number" && Number.isInteger(rawYear) ? rawYear : undefined;
        if (!doi && !titleWords(title)) return { outcome: "failed", data: "Give a DOI or a title." };
        const path = doi
          ? `/works/doi:${encodeURIComponent(doi)}`
          : `/works?search=${encodeURIComponent(title)}&include_pulled=true&per-page=${SEARCH_SIZE}`; // a search leaves retracted works out unless asked
        const { ok: answered, status, body } = await openAlex(path, doFetch, ctx.signal);
        if (status === 404) return ok({ found: false, note: "OpenAlex has no record for this DOI." });
        if (!answered) return { outcome: "failed", data: `OpenAlex returned HTTP ${status}.` };
        let work: unknown = body;
        let byTitle: { matches: number; retraction: "own" | "other" | "short" | "none" } | undefined;
        if (!doi) {
          // A search returns the closest works, not this paper, and a title is not an identity:
          // a trial registration, a dataset or a letter can share it. Take only works whose title
          // has the same words (retraction marks aside).
          const results = isPlainObject(body) && Array.isArray(body["results"]) ? body["results"].filter(isPlainObject) : [];
          const want = titleWords(unmarked(title));
          // A retraction counts as this paper's only when no other research work with the title is
          // unretracted: a short, common title can belong to several papers, one of them retracted.
          // Evidence of a retraction is a record OpenAlex flags, a copy whose title carries the mark
          // ("… (Retracted article)", which OpenAlex may leave unflagged) or a retraction notice;
          // a letter or an editorial with the title disputes nothing (Wakefield 1998).
          const yearOf = (r: Record<string, unknown>) => (typeof r["publication_year"] === "number" ? r["publication_year"] : undefined);
          const within = (r: Record<string, unknown>, unknownCounts: boolean) => year === undefined || (yearOf(r) === undefined ? unknownCounts : Math.abs(yearOf(r)! - year) <= 1);
          const same = results.filter((r) => typeof r["title"] === "string" && titleWords(unmarked(r["title"])) === want);
          const evidence = (r: Record<string, unknown>) => r["is_retracted"] === true || r["is_pulled"] === true || unmarked(r["title"] as string) !== r["title"] || r["type"] === "retraction";
          const research = (r: Record<string, unknown>) => !ABOUT_A_PAPER.has(String(r["type"]));
          const retracted = same.filter((r) => evidence(r) && within(r, false));
          const rival = same.some((r) => !evidence(r) && research(r) && within(r, true));
          const matches = same.filter((r) => within(r, false));
          const rank = (r: Record<string, unknown>) => (r["type"] === "article" ? 0 : research(r) ? 1 : 2);
          const distinct = year !== undefined || want.split(" ").length >= DISTINCT_TITLE_WORDS;
          const retraction = !retracted.length ? "none" : rival ? "other" : distinct ? "own" : "short";
          const pick = retraction === "own" ? [...retracted].sort((a, b) => Number(b["is_retracted"] === true) - Number(a["is_retracted"] === true) || Number(a["type"] === "retraction") - Number(b["type"] === "retraction") || rank(a) - rank(b)) : [...matches].filter((r) => !evidence(r)).sort((a, b) => rank(a) - rank(b));
          work = pick[0] ?? (retraction === "other" || retraction === "short" ? {} : undefined);
          byTitle = { matches: same.filter((r) => within(r, true)).length, retraction };
          if (!work) {
            const closest = results[0]?.["title"];
            return ok({ found: false, note: `None of OpenAlex's top ${SEARCH_SIZE} search results has this title word for word${year === undefined ? "" : ` from within a year of ${year}`}.${typeof closest === "string" ? ` The closest, “${closest}”, is another work and says nothing about this paper.` : ""}` });
          }
        }
        if (!isPlainObject(work)) return ok({ found: false });
        // By title these say something only when the record is taken for this paper's.
        const own = !byTitle || byTitle.retraction === "own";
        const kept = own && work["is_retracted"] === true && isKept(work);
        const mark = typeof work["title"] === "string" ? titleMark(work["title"]) : null;
        const withdrawn = byTitle
          ? own && work["is_retracted"] !== true && (mark === "withdrawn" || (work["is_pulled"] === true && mark === null))
          : work["is_retracted"] === false && work["is_pulled"] === true;
        const inYear = year === undefined ? "" : ` from within a year of ${year}`;
        const ignoredYear = args["year"] !== undefined && year === undefined ? ` The year given (${JSON.stringify(args["year"])}) is not a year and was ignored.` : "";
        if (byTitle?.retraction === "other" || byTitle?.retraction === "short" || (byTitle?.retraction === "own" && work["type"] === "retraction"))
          // No record is reported: a retracted one's title and venue, or a notice's year, would read as this paper's.
          return ok({
            found: true,
            is_retracted: byTitle.retraction === "own" ? true : null,
            matched_by: "title",
            note:
              (byTitle.retraction === "other"
                ? `${byTitle.matches} works on OpenAlex share this title: at least one is retracted or withdrawn, and another research work with it is not. That says nothing about whether this paper was retracted; only its DOI can.`
                : byTitle.retraction === "short"
                  ? `A work with this title is retracted or withdrawn on OpenAlex, but the title is too short to tell it is this paper. That says nothing about whether this paper was retracted; give its year or its DOI.`
                  : `Matched by title only: OpenAlex has a retraction notice for a work with this title, and no unretracted research work with it${inYear} is among its top ${SEARCH_SIZE} results. Only the paper's DOI confirms that the retracted work is this paper.`) + ignoredYear,
          });
        const loc = isPlainObject(work["primary_location"]) ? work["primary_location"] : {};
        const source = isPlainObject(loc["source"]) ? loc["source"] : {};
        // By title the record may be another work's, and so may its references.
        const references = byTitle ? null : await retractedReferences(work, doFetch, ctx.signal);
        return ok({
          found: true,
          title: (work["title"] as JsonValue) ?? null,
          year: (work["publication_year"] as JsonValue) ?? null,
          venue: (source["display_name"] as JsonValue) ?? null,
          cited_by_count: (work["cited_by_count"] as JsonValue) ?? null,
          // By title, "not retracted" may be another work's status (the paper's own retracted copy
          // can rank lower), so only a retraction is reported, and only one no other research work disputes.
          is_retracted: byTitle ? (byTitle.retraction === "own" && !withdrawn ? true : null) : ((work["is_retracted"] as JsonValue) ?? null),
          ...(kept && { status_note: NOT_PULLED, not_pulled: true }),
          ...(withdrawn && { status_note: "Not marked as retracted, but withdrawn or removed by its publisher, its host or its authors.", withdrawn: true }),
          ...(!byTitle && { published: statedDate(work) }),
          openalex_id: (work["id"] as JsonValue) ?? null,
          ...(references && { references }),
          ...(byTitle
            ? {
                matched_by: "title",
                note:
                  (byTitle.retraction === "own"
                    ? `Matched by title only${byTitle.matches > 1 ? ` (${byTitle.matches} works share it)` : ""}: a work with this title is ${withdrawn ? "withdrawn or removed" : kept ? "marked as retracted but not as pulled from the record" : "retracted"}, and every other research work with it${inYear} among OpenAlex's top ${SEARCH_SIZE} results is retracted or withdrawn too. Only the paper's DOI confirms that this work is this paper.`
                    : `Matched by title only${byTitle.matches > 1 ? ` (${byTitle.matches} works share it)` : ""}: this may be another work with the same title, and whether the paper was retracted is known only by its DOI.`) + ignoredYear,
              }
            : {}),
        });
      },
    },
    {
      name: "publish_report",
      description: "Show the verification report on the page: a summary and one verdict per claim with evidence. Replaces any earlier report, except that a code comparison made for the same question stays below it; the visitor can see and copy it.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string", description: "Two to four sentences for a reader of the paper." },
          verdicts: {
            type: "array",
            items: {
              type: "object",
              properties: {
                claim_id: { type: "string" },
                claim: { type: "string" },
                checks: { type: "string", description: "Optional: the printed numbers this verdict checks, such as \"t(58) = 2.10, p = .02\", when its status says only whether those numbers agree with each other, not whether the claim's conclusion holds. The page then shows supported and contradicted as \"numbers agree\" and \"numbers disagree\". Required to tell apart several claims that quote the same sentence." },
                status: { type: "string", enum: ["supported", "contradicted", "inconclusive", "unverifiable"] },
                rationale: { type: "string" },
                evidence: {
                  type: "array",
                  minItems: 1,
                  items: { type: "string" },
                  description: 'At least one item from the findings. Cite code as "path line N: ..." and paper text as the section heading, a colon and the quote, such as "Methods: ...", so the reader can jump there.',
                },
              },
              required: ["claim_id", "claim", "status", "rationale", "evidence"],
            },
          },
        },
        required: ["title", "summary", "verdicts"],
      },
      effect: "reversible",
      origin,
      slyData: { reads: ["code_report"], writes: ["checks_report"] },
      handler: async (args, ctx) => {
        const verdicts = (Array.isArray(args["verdicts"]) ? args["verdicts"] : []).filter(isPlainObject).map((v) => {
          const o = v as JsonObject;
          return {
            claim_id: String(o["claim_id"] ?? ""),
            claim: String(o["claim"] ?? ""),
            status: (["supported", "contradicted", "inconclusive", "unverifiable"].includes(String(o["status"])) ? o["status"] : "inconclusive") as ReportStatus,
            rationale: String(o["rationale"] ?? ""),
            evidence: Array.isArray(o["evidence"]) ? o["evidence"].map(String) : [],
            ...(typeof o["checks"] === "string" && o["checks"].trim() ? { checks: o["checks"].trim() } : {}),
          };
        });
        const sly_data = publish(env, ctx, "checks_report", { title: String(args["title"] ?? "Verification report"), summary: String(args["summary"] ?? ""), verdicts });
        return { ...ok({ published: true, verdicts: verdicts.length }, `Report shown on the page with ${verdicts.length} verdicts.`), sly_data };
      },
    },
    {
      name: "get_code_comparison_text",
      description: "Get the text for comparing the attached code with the paper: the paper's sentences on methods and results, numbered S1, S2, ..., and the attached code with its line numbers, A1, A2, ... for the first file and B1, B2, ... for the second.",
      inputSchema: { type: "object", properties: {} },
      effect: "read",
      origin,
      handler: async () => {
        const c = comparable(env.getPaper());
        return "none" in c ? c.none : ok(c.pack.text);
      },
    },
    {
      name: "check_code_rows",
      description: "Check the rows of a code comparison against the files: every line number, sentence number and copied word. The checked rows are kept for report_code_comparison; the answer says how many there are.",
      inputSchema: {
        type: "object",
        properties: {
          direction: { type: "string", enum: DIRECTIONS, description: "code_to_paper: rows that go through the code; paper_to_code: rows that go through the paper's sentences." },
          rows: { type: "string", description: "One row per line, its columns separated by |, the verdict last." },
          cut_off: { type: "boolean", description: "True when the rows end before the reading was finished." },
        },
        required: ["direction", "rows"],
      },
      effect: "read",
      origin,
      slyData: { writes: DIRECTIONS.map(rowsKey) },
      handler: async (args) => {
        const c = comparable(env.getPaper());
        if ("none" in c) return c.none;
        const direction = args["direction"] as Direction;
        const text = String(args["rows"]);
        const { rows, dropped } = readRows(text, direction, c.pack);
        const out = dropped ? `, ${dropped} left out because the files do not confirm them or they could not be read` : "";
        if (!rows.length) return { outcome: "failed", data: `No usable row${out}. A row names a code line or a sentence by its number and ends with a verdict.` };
        return { outcome: "succeeded", data: `${rows.length} ${rows.length === 1 ? "row" : "rows"} kept${out}.`, sly_data: { [rowsKey(direction)]: { rows: text, cut_off: args["cut_off"] === true } } };
      },
    },
    {
      name: "report_code_comparison",
      description: "Join the checked rows of both readings, show the result on the page and get it as text: every difference between the attached code and the paper, with file, line number and the paper's sentence. Replaces any earlier report, except that verdicts published for the same question stay above it. Give its text to the visitor unchanged.",
      inputSchema: { type: "object", properties: {} },
      effect: "reversible",
      origin,
      slyData: { reads: [...DIRECTIONS.map(rowsKey), "checks_report"], writes: ["code_report"] },
      handler: async (_args, ctx) => {
        const c = comparable(env.getPaper());
        if ("none" in c) return c.none;
        const texts: Partial<Record<Direction, string>> = {};
        const cut: Direction[] = [];
        for (const d of DIRECTIONS) {
          const kept = ctx.slyData[rowsKey(d)];
          if (!isPlainObject(kept) || typeof kept["rows"] !== "string") continue;
          texts[d] = kept["rows"];
          if (kept["cut_off"] === true) cut.push(d);
        }
        const { answer, report, missing } = compareTexts(texts, c.pack, cut);
        // No rows is not "no difference".
        if (missing.length === DIRECTIONS.length) return { outcome: "failed", data: "The comparison did not finish: neither the reading from the code to the paper nor the one from the paper to the code gave a usable row. Nothing can be said about differences." };
        const sly_data = publish(env, ctx, "code_report", report);
        return { outcome: "succeeded", data: answer, sly_data, receipt: `Report shown on the page with ${report.verdicts.length} ${report.verdicts.length === 1 ? "item" : "items"}.`, final: true };
      },
    },
  ];
}
