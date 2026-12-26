import { isCodedTool, normalizeSchema, validateArgs, type CodedToolSandbox, type JsonObject, type JsonSchema, type LoadedNetwork } from "@apv/core";
import { parsePlainTextPaper, type PaperDocument } from "@apv/core/verifier";
import { checkOne } from "./batch.ts";
import { openArticle, parseArticleRef } from "./pmc.ts";
import { headline, problemsFirst, statusLabel } from "./report-groups.ts";

/**
 * The checks of this page offered to the browser's own agent through WebMCP
 * (https://developer.chrome.com/docs/ai/webmcp), beside the network other agent sites load. All only
 * read: they never see the visitor's key, open a paper on the page, run a language model or change
 * anything. The four single checks are the network's own coded tools, so one definition serves our
 * agents, the sites that load our network, and a browser's agent.
 */
export interface PageTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: { readOnlyHint: true; untrustedContentHint?: true };
  execute: (input: unknown, options?: { signal?: AbortSignal }) => Promise<string>;
}

/** The part of WebMCP's `document.modelContext` used here (Chrome 160). */
export interface ModelContext {
  registerTool(tool: PageTool, options?: { signal?: AbortSignal }): Promise<unknown> | unknown;
}

export const modelContextOf = (doc: object): ModelContext | null => {
  const context = (doc as { modelContext?: ModelContext }).modelContext;
  return typeof context?.registerTool === "function" ? context : null;
};

/** WebMCP asks for at most 1,500 characters in a tool's answer. */
const MAX_ANSWER = 1500;
const MAX_TEXT = 400_000;

export interface PageToolDeps {
  network: LoadedNetwork;
  codedTools: CodedToolSandbox;
  pageOrigin: string;
  /** Test seam. */
  open?: typeof openArticle;
}

/** The rule-based check of a paper in a few lines: the count, then every result that is not consistent, problems first. */
async function checkPaper(paper: PaperDocument, deps: PageToolDeps, signal: AbortSignal | undefined, title = ""): Promise<string> {
  const report = await checkOne(paper, { ...deps, ...(signal && { signal }) });
  const checked = (report?.verdicts ?? []).filter((v) => v.checks);
  const name = title && `${title.slice(0, 300)}\n`;
  if (!checked.length) return name + "No printed result was found that these rules can recompute. They read results such as t(58) = 2.10, p = .02, counts with percentages, means of whole numbers with their n, and ratios with a confidence interval.";
  const open = problemsFirst(checked.map((v) => [v])).groups.flat().filter((v) => v.status !== "supported");
  const end = "Checked by fixed rules without a language model. A mismatch says that printed numbers disagree, not which one is wrong.";
  const rows = open.map((v) => `- ${statusLabel(v)}: ${v.checks}. ${v.rationale}`.replace(/\s+/g, " "));
  const head = `${name}${headline(checked)}.`;
  const rest = (n: number) => `${n} more not listed here; open the paper on ${deps.pageOrigin} to see all.`;
  let room = MAX_ANSWER - head.length - rest(rows.length).length - end.length - 2;
  const shown = rows.filter((r) => (room -= r.length + 1) >= 0);
  return [head, ...shown, ...(shown.length < rows.length ? [rest(rows.length - shown.length)] : []), end].join("\n");
}

export function pageTools(deps: PageToolDeps): PageTool[] {
  const { network, codedTools } = deps;
  const tools: PageTool[] = [
    {
      name: "check_paper_text",
      description: "Recompute the statistics printed in a research paper's text and list the ones that do not fit together: test results with their p values, counts with percentages, means with their sample size, ratios with confidence intervals. Pass the text as printed, one sentence or the whole paper.",
      inputSchema: { type: "object", properties: { text: { type: "string", description: "The paper's text, or the sentences with the results, as printed." } }, required: ["text"] },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        const { text } = input as { text: string };
        if (!text.trim()) throw new Error("The text is empty.");
        if (text.length > MAX_TEXT) throw new Error(`The text is longer than ${MAX_TEXT.toLocaleString("en")} characters.`);
        return checkPaper(parsePlainTextPaper(text), deps, options?.signal);
      },
    },
    {
      name: "check_open_access_paper",
      description: "Read an open-access paper from PubMed Central by its PMCID or DOI, recompute the statistics it prints, tables included, and list the ones that do not fit together. The browser fetches the paper from NCBI; no other site is contacted.",
      inputSchema: { type: "object", properties: { id: { type: "string", description: "PMCID or DOI, e.g. \"PMC12208418\" or \"10.3389/fpsyg.2025.1612768\"." } }, required: ["id"] },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: async (input, options) => {
        const ref = parseArticleRef((input as { id: string }).id);
        if (!ref) throw new Error("Not a PMCID or DOI.");
        const { paper } = await (deps.open ?? openArticle)(ref, options?.signal);
        return checkPaper(paper, deps, options?.signal, paper.title);
      },
    },
  ];
  const bundle = network.codedTools;
  for (const t of network.definition.tools) {
    if (!bundle || !isCodedTool(t) || !t.function) continue;
    tools.push({
      name: t.name,
      description: t.function.description ?? "",
      inputSchema: normalizeSchema(t.function.parameters ?? { type: "object", properties: {} }),
      annotations: { readOnlyHint: true },
      execute: async (input, options) => JSON.stringify(await codedTools.run({ ...bundle, className: t.class, args: input as JsonObject, signal: options?.signal ?? new AbortController().signal })),
    });
  }
  // The browser does not promise that the input fits the schema, and it tells the agent only "Tool
  // execution failed." of an error (Chrome 160), so the reason is given as the answer.
  return tools.map((t) => ({
    ...t,
    execute: async (input, options) => {
      const args = input ?? {};
      const problems = typeof args === "object" && !Array.isArray(args) ? validateArgs(t.inputSchema, args as JsonObject) : ["The input must be an object."];
      if (problems.length) return `Error: ${problems.join(" ")}`;
      try {
        return await t.execute(args, options);
      } catch (err) {
        if (options?.signal?.aborted) throw err;
        return `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
    },
  }));
}

/** Registers the tools until `signal` aborts. A tool the browser refuses leaves the others in place. */
export async function registerPageTools(context: ModelContext, tools: readonly PageTool[], signal: AbortSignal): Promise<string[]> {
  const names: string[] = [];
  for (const tool of tools) {
    try {
      await context.registerTool(tool, { signal });
      names.push(tool.name);
    } catch (err) {
      if (!signal.aborted) console.warn(`WebMCP did not take ${tool.name}:`, err);
    }
  }
  return names;
}
