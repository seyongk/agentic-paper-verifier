import type { ActionResult, JsonObject, JsonValue, SiteActionDefinition } from "../types.ts";
import { isPlainObject } from "../util.ts";
import { outline, searchPaper, type PaperDocument } from "./paper.ts";
import { checkPercentage, checkReportedP, grimTest, type TestKind } from "./stats.ts";

/** Names of the verifier's site actions, as listed in the manifest's `actions.agentTools`. */
export const VERIFIER_ACTIONS = [
  "get_paper_outline",
  "read_paper_section",
  "search_paper",
  "check_p_value",
  "grim_check",
  "check_percentage",
  "read_code_file",
  "lookup_scholarly_record",
  "publish_report",
] as const;

export type ReportStatus = "supported" | "contradicted" | "inconclusive" | "unverifiable";

/** The report the Synthesis agent publishes to the page through `publish_report`. */
export interface PublishedReport {
  title: string;
  summary: string;
  verdicts: Array<{ claim_id: string; claim: string; status: ReportStatus; confidence: number; rationale: string; evidence: string[] }>;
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
 * The verifier's grounded capabilities, registered as site actions. All reads run without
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
      description: "Read the full text of one section of the loaded paper by its id from get_paper_outline.",
      inputSchema: {
        type: "object",
        properties: { section_id: { type: "string", description: "Section id, e.g. \"results\"." } },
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
        return ok({ section_id: section.id, heading: section.heading, text: section.text.slice(0, 12000) });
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
      name: "check_p_value",
      description:
        "Recompute a p value from a reported test statistic and degrees of freedom (statcheck method) and say whether the reported p is consistent. Copy numbers exactly as printed in the paper.",
      inputSchema: {
        type: "object",
        properties: {
          test: { type: "string", enum: ["t", "F", "chi2", "z", "r"], description: "Test statistic type." },
          value: { type: "string", description: "Statistic as printed, e.g. \"2.10\"." },
          df1: { type: "number", description: "Degrees of freedom (first df for F; n − 2 for r). Omit for z." },
          df2: { type: "number", description: "Second degrees of freedom, for F only." },
          reported_p: { type: "string", description: "p as printed, e.g. \".02\"." },
          comparator: { type: "string", enum: ["=", "<", ">"], description: "How p was reported." },
        },
        required: ["test", "value", "reported_p", "comparator"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        try {
          const r = checkReportedP({
            test: args["test"] as TestKind,
            value: String(args["value"]),
            ...(typeof args["df1"] === "number" ? { df1: args["df1"] } : {}),
            ...(typeof args["df2"] === "number" ? { df2: args["df2"] } : {}),
            reportedP: String(args["reported_p"]),
            comparator: args["comparator"] as "=" | "<" | ">",
          });
          return ok({ ...r, recomputedP: Number(r.recomputedP.toPrecision(4)), pRange: r.pRange.map((x) => Number(x.toPrecision(4))) });
        } catch (err) {
          return { outcome: "failed", data: `Cannot check: ${(err as Error).message}` };
        }
      },
    },
    {
      name: "grim_check",
      description: "GRIM test: is a reported mean of integer data (e.g. ages, Likert items) possible for the sample size? Copy the mean exactly as printed.",
      inputSchema: {
        type: "object",
        properties: {
          mean: { type: "string", description: "Mean as printed, e.g. \"20.47\"." },
          n: { type: "integer", description: "Sample size.", minimum: 1 },
          items: { type: "integer", description: "Items averaged per participant; default 1.", minimum: 1 },
        },
        required: ["mean", "n"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        try {
          return ok(grimTest(String(args["mean"]), Number(args["n"]), typeof args["items"] === "number" ? args["items"] : 1) as unknown as JsonValue);
        } catch (err) {
          return { outcome: "failed", data: `Cannot check: ${(err as Error).message}` };
        }
      },
    },
    {
      name: "check_percentage",
      description: "Check that a reported percentage matches its count and total.",
      inputSchema: {
        type: "object",
        properties: {
          count: { type: "number" },
          total: { type: "number" },
          reported_percent: { type: "string", description: "Percentage as printed, without %, e.g. \"73.2\"." },
        },
        required: ["count", "total", "reported_percent"],
      },
      effect: "read",
      origin,
      handler: async (args) => {
        try {
          return ok(checkPercentage(Number(args["count"]), Number(args["total"]), String(args["reported_percent"])) as unknown as JsonValue);
        } catch (err) {
          return { outcome: "failed", data: `Cannot check: ${(err as Error).message}` };
        }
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
                confidence: { type: "number", minimum: 0, maximum: 1 },
                rationale: { type: "string" },
                evidence: { type: "array", items: { type: "string" } },
              },
              required: ["claim_id", "claim", "status", "confidence", "rationale"],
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
            confidence: Math.min(1, Math.max(0, Number(o["confidence"] ?? 0.5))),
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
