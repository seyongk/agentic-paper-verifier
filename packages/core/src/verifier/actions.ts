import type { ActionResult, JsonObject, JsonValue, SiteActionDefinition } from "../types.ts";
import { isPlainObject } from "../util.ts";
import { outline, searchPaper, type PaperDocument } from "./paper.ts";

/** Names of the verifier's site actions, as listed in the manifest's `actions.agentTools`. */
export const VERIFIER_ACTIONS = [
  "get_paper_outline",
  "read_paper_section",
  "search_paper",
  "read_code_file",
  "lookup_scholarly_record",
  "publish_report",
] as const;

export type ReportStatus = "supported" | "contradicted" | "inconclusive" | "unverifiable";

/** Longest part of a section that `read_paper_section` returns at once. */
const SECTION_PART = 12000;

/** The report the Synthesis agent publishes to the page through `publish_report`. */
export interface PublishedReport {
  title: string;
  summary: string;
  verdicts: Array<{ claim_id: string; claim: string; status: ReportStatus; rationale: string; evidence: string[] }>;
}

export interface VerifierEnvironment {
  /** Origin that owns these actions (the page's origin). */
  origin: string;
  getPaper: () => PaperDocument | null;
  onReport: (report: PublishedReport) => void;
  fetch?: typeof fetch;
}

const OPENALEX = "https://api.openalex.org";

const ok = (data: JsonValue, receipt?: string): ActionResult => (receipt ? { outcome: "succeeded", data, receipt } : { outcome: "succeeded", data });

function noPaper(): ActionResult {
  return { outcome: "failed", data: "No paper is loaded. Ask the visitor to choose a demo paper or paste one." };
}

/**
 * The verifier's page-bound capabilities, registered as site actions (the statistics checks
 * are coded tools instead: see coded-tools.ts). All reads run without
 * confirmation; `publish_report` is a reversible write to the page; `lookup_scholarly_record`
 * contacts OpenAlex, so the runtime asks before it runs.
 */
export function createVerifierActions(env: VerifierEnvironment): SiteActionDefinition[] {
  const doFetch = env.fetch ?? globalThis.fetch.bind(globalThis);
  const origin = env.origin;
  return [
    {
      name: "get_paper_outline",
      description: "Get the title, DOI, section list (with ids and word counts) and attached code files of the paper loaded on the page.",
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
      description: "Read an analysis code file attached to the loaded paper, by its path from get_paper_outline.",
      inputSchema: { type: "object", properties: { path: { type: "string", description: "File path, e.g. \"analysis/main.py\"." } }, required: ["path"] },
      effect: "read",
      origin,
      handler: async (args) => {
        const paper = env.getPaper();
        if (!paper) return noPaper();
        const file = (paper.code ?? []).find((f) => f.path === String(args["path"]));
        if (!file) return { outcome: "failed", data: `No code file "${String(args["path"])}". Files: ${(paper.code ?? []).map((f) => f.path).join(", ") || "none"}.` };
        const numbered = file.content.split("\n").map((l, i) => `${String(i + 1).padStart(3)}  ${l}`).join("\n");
        return ok({ path: file.path, language: file.language ?? "text", content: numbered.slice(0, 16000) });
      },
    },
    {
      name: "lookup_scholarly_record",
      description: "Look up the paper's public record on OpenAlex (by DOI or title): publication year, venue, citation count and retraction status.",
      inputSchema: {
        type: "object",
        properties: { doi: { type: "string", description: "DOI, e.g. \"10.1234/abcd\"." }, title: { type: "string", description: "Title, used when there is no DOI." } },
      },
      effect: "read",
      origin,
      contacts: [OPENALEX],
      handler: async (args, ctx) => {
        const doi = typeof args["doi"] === "string" && args["doi"].trim() ? args["doi"].trim().replace(/^https?:\/\/doi\.org\//i, "") : "";
        const title = typeof args["title"] === "string" ? args["title"].trim() : "";
        if (!doi && !title) return { outcome: "failed", data: "Give a DOI or a title." };
        const url = doi
          ? `${OPENALEX}/works/doi:${encodeURIComponent(doi)}`
          : `${OPENALEX}/works?search=${encodeURIComponent(title)}&per-page=1`;
        const res = await doFetch(url, { signal: ctx.signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
        if (res.status === 404) return ok({ found: false, note: "OpenAlex has no record for this DOI." });
        if (!res.ok) return { outcome: "failed", data: `OpenAlex returned HTTP ${res.status}.` };
        const body: unknown = await res.json();
        const work = isPlainObject(body) && Array.isArray(body["results"]) ? body["results"][0] : body;
        if (!isPlainObject(work)) return ok({ found: false });
        const loc = isPlainObject(work["primary_location"]) ? work["primary_location"] : {};
        const source = isPlainObject(loc["source"]) ? loc["source"] : {};
        return ok({
          found: true,
          title: (work["title"] as JsonValue) ?? null,
          year: (work["publication_year"] as JsonValue) ?? null,
          venue: (source["display_name"] as JsonValue) ?? null,
          cited_by_count: (work["cited_by_count"] as JsonValue) ?? null,
          is_retracted: (work["is_retracted"] as JsonValue) ?? null,
          openalex_id: (work["id"] as JsonValue) ?? null,
        });
      },
    },
    {
      name: "publish_report",
      description: "Show the verification report on the page: a summary and one verdict per claim with evidence. Replaces any earlier report; the visitor can see and copy it.",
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
      handler: async (args) => {
        const verdicts = (Array.isArray(args["verdicts"]) ? args["verdicts"] : []).filter(isPlainObject).map((v) => {
          const o = v as JsonObject;
          return {
            claim_id: String(o["claim_id"] ?? ""),
            claim: String(o["claim"] ?? ""),
            status: (["supported", "contradicted", "inconclusive", "unverifiable"].includes(String(o["status"])) ? o["status"] : "inconclusive") as ReportStatus,
            rationale: String(o["rationale"] ?? ""),
            evidence: Array.isArray(o["evidence"]) ? o["evidence"].map(String) : [],
          };
        });
        env.onReport({ title: String(args["title"] ?? "Verification report"), summary: String(args["summary"] ?? ""), verdicts });
        return ok({ published: true, verdicts: verdicts.length }, `Report shown on the page with ${verdicts.length} verdicts.`);
      },
    },
  ];
}
