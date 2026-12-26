import type { ChatMessage, JsonValue, ModelRequest, ScriptedTurn } from "@apv/core";
import { checkReportedP, correctionWords, decimalsOf, MULTIVARIATE_EVIDENCE, OTHER_INTERVAL_EVIDENCE, pValue, ROBUST_F_EVIDENCE, WILKS_LAMBDA, wilksRaoF, type WilksFit, SPHERICITY_EVIDENCE, RANK_TEST_EVIDENCE, FISHER_EVIDENCE, findDoi, findReportedNumbers, findReportedTests, ONE_TAILED, paperHeader, sentenceAround, TWO_TAILED, type PaperDocument, type ReportedNumber } from "@apv/core/verifier";
import { CODE_CLAIMS, CODE_TOPIC, codeFindings } from "./code-rules.ts";
import { field, id, lastToolText, offers, result, stepOf, turnMessages } from "./turns.ts";
import { CHECK_FAILED } from "../lib/report-groups.ts";

/**
 * The no-key check of a pasted paper. It drives the same four agents and tools as a live
 * model, but each decision is a fixed rule: the extractor reads every section through the
 * site actions and finds reported numbers by pattern (`@apv/core/verifier` extract.ts), the
 * verifier recomputes each with the coded statistics tools and looks up the paper's DOI on
 * OpenAlex, and the synthesis publishes what the tools returned. It judges nothing that needs
 * reading, such as design, causal or code claims, and its summary claims only what ran.
 *
 * A rule says contradicted or supported only when the numbers and the text leave no other
 * reading; otherwise the item is left to the reader with a rationale that states only facts.
 * So prose about test direction or corrections never decides a verdict: whether a paper's
 * statement covers a given test needs reading. Only a label printed right after a result,
 * "p = .018 (one-tailed)", is taken as that result's.
 */

/** Numbers checked in one run; a paper with more gets the first ones in reading order and says which were left. */
const MAX_NUMBERS = 40;
/** The same for the numbers in its tables, which a paper has many more of. */
const MAX_TABLE_NUMBERS = 80;

const SKIP_SECTION = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:references|bibliography)$/i;

interface Claim {
  id: string;
  text: string;
  kind: "quantitative" | "methodological";
  location: string;
  /** The section heading, so evidence can cite it as "Heading: quote". */
  section: string;
  numbers: string;
  /** For a number in a table, the name of its row. */
  row?: string;
}

interface Finding {
  claim_id: string;
  status: "supported" | "contradicted" | "inconclusive" | "unverifiable";
  rationale: string;
  evidence: string[];
  /** For the public record: the claim its row states, and its sentence in the answer and the summary. */
  claim?: string;
  headline?: string;
}

const RECORD_ID = "R1";
/** Anchored: a title from OpenAlex can hold any words. */
const NOT_LOOKED_UP = /^The public record was not looked up:/;
const REFERENCES_ID = "R2";

const VERIFY_INTENT = /verif|claim|check|p.?value|statistic|percentage|consisten|report/i;

/** Both ways are behind that one line of the page. */
export const ADD_MODEL = "add an API key, or take the shared free model, under “Use your own model”";

const CRITIC_NEEDS_MODEL =
  `Methods Critic, the partner site, reads a study design with a model. For a paper of your own, ${ADD_MODEL}. Without a model I can run the rule-based check: ask me to verify the paper, and I will recompute its reported test results, ratios with confidence intervals, percentages and means and look up its DOI.`;

/** The attached code files, quoted and listed ("“a.py” and “b.R”"); "" when the paper has none. */
const codeNames = (paper: PaperDocument) => new Intl.ListFormat("en", { type: "conjunction" }).format((paper.code ?? []).map((f) => `“${f.path}”`));

function codeNeedsModel(paper: PaperDocument): string {
  const names = codeNames(paper);
  const why = names
    ? `Without a key, verifying the paper compares ${names} with the paper only for test direction and outlier cutoffs; anything else about the code needs a live model: ${ADD_MODEL} to have it read ${names}.`
    : "Comparing analysis code with the Methods section needs a live model, and this paper has no code attached (Paste can attach analysis files).";
  return `${why} Without a model I can run the rule-based check: ask me to verify the paper, and I will recompute its reported test results, ratios with confidence intervals, percentages and means and look up its DOI.`;
}

const HELP =
  `Without a key, a pasted paper gets a rule-based check: I find the test results it reports in APA style (t, F, r, χ², z), odds, hazard and risk ratios printed with their confidence interval, percentages printed with their count and total, and means printed with their n, recompute each with this site's statistics tools, compare attached code with the paper's stated test direction and outlier cutoff, check an eta squared printed right after an F test with the Effect Size MCP server on another site if you allow it, and look up the paper's DOI on OpenAlex. In a paper opened from PubMed Central I read the tables too. Try “Verify the key claims of this paper.”, or ${ADD_MODEL} to ask anything.`;

/** Where the rules look for the paper's DOI, as paperHeader takes it. */
const doiPlace = (paper: PaperDocument) =>
  paper.sections.length > 1 || paper.sections[0]?.heading !== "Text" ? "before the first heading" : "in the first 2,000 characters (the paste has no headings)";

function parseArray<T>(text: string): T[] | null {
  try {
    const v = JSON.parse(text) as unknown;
    return Array.isArray(v) ? (v as T[]) : null;
  } catch {
    return null;
  }
}

/** "C1, C4, C7–C31": a long run of numbers in a row is written as a range. */
function idList(ids: string[]): string {
  const out: string[] = [];
  const at = (x: string | undefined) => (/^C\d+$/.test(x ?? "") ? Number(x!.slice(1)) : NaN);
  for (let i = 0; i < ids.length; ) {
    let end = i;
    while (at(ids[end + 1]) === at(ids[end]) + 1) end++;
    if (end - i >= 5) out.push(`${ids[i]}–${ids[end]}`);
    else out.push(...ids.slice(i, end + 1));
    i = end + 1;
  }
  return out.join(", ");
}

const NOT_PUBLISHED = "The report could not be published:";
const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

/**
 * How many of the paper's reported numbers the claims cover, and the sections holding the
 * rest. The paper is matched against the claims by section and matched text, so numbers left
 * by the cap, numbers in a part that could not be read and numbers whose check could not run count as not checked.
 */
function coverage(paper: PaperDocument, all: Claim[], findings: Finding[]): { checked: number; total: number; unchecked: string[] } {
  const failed = new Set(findings.filter((f) => f.rationale.startsWith(CHECK_FAILED)).map((f) => f.claim_id));
  const claims = all.filter((c) => !failed.has(c.id));
  const left = new Map<string, number>();
  for (const c of claims) if (c.kind === "quantitative") left.set(`${c.location}\u0000${c.numbers}`, (left.get(`${c.location}\u0000${c.numbers}`) ?? 0) + 1);
  let total = 0;
  let checked = 0;
  const unchecked = new Set<string>();
  for (const s of paper.sections) {
    if (SKIP_SECTION.test(s.heading.trim())) continue;
    for (const x of findReportedNumbers(s.text)) {
      total++;
      const key = `${s.id}\u0000${x.text}`;
      const n = left.get(key) ?? 0;
      if (n > 0) {
        left.set(key, n - 1);
        checked++;
      } else unchecked.add(s.heading);
    }
  }
  // A paper can have a dozen tables; the first few say where to look.
  const names = [...unchecked].map((h) => `“${h}”`);
  return { checked, total, unchecked: names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} other sections`] : names };
}

/**
 * "It checked 40 of the 57 numbers it found; the other 17, in “Results” and “Discussion”, were not checked." or "".
 * `failed`: the rest is exactly the numbers whose check could not run (allFailed), with their ids where the text does not list them already.
 */
function coverageSentence(cov: ReturnType<typeof coverage>, subject: "I" | "It", failed?: { ids: string }): string {
  if (cov.total <= cov.checked) return "";
  const rest = cov.total - cov.checked;
  const where = cov.unchecked.length ? `, in ${new Intl.ListFormat("en", { type: "conjunction" }).format(cov.unchecked)},` : "";
  return `${subject} checked ${cov.checked} of the ${cov.total} numbers ${subject === "I" ? "I" : "it"} found; the other ${rest}${where} ${rest === 1 ? "was" : "were"} not checked${failed ? ` because ${rest === 1 ? "the check" : "their checks"} could not run${failed.ids && ` (${failed.ids})`}` : ""}.`;
}

/** Are the numbers left unchecked exactly those whose check could not run? Then one sentence says both. */
const allFailed = (cov: ReturnType<typeof coverage>, failed: number) => failed > 0 && cov.total - cov.checked === failed;

/** What the rules did with the attached code, for the lead's answer. */
function codeLine(paper: PaperDocument, findings: Finding[]): string {
  const ids = findings.filter((f) => f.claim_id in CODE_CLAIMS).map((f) => f.claim_id);
  return ids.length
    ? `The rules compared ${codeNames(paper)} with the paper for ${topics(ids)} (${ids.join(", ")}) and judged nothing else in the code.`
    : `The rules looked in ${codeNames(paper)} only for a one-sided test call or an outlier cutoff they could compare with the paper, and found none.`;
}

/** "test direction", "outlier cutoff" or both, for the code comparisons that were made. */
const topics = (ids: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(ids.map((i) => CODE_TOPIC[i]!));

export function ruleLead(req: ModelRequest, paper: PaperDocument): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const step = stepOf(after);
  if (step === 0) {
    if (/critic/i.test(input)) return { text: CRITIC_NEEDS_MODEL };
    if (!VERIFY_INTENT.test(input)) {
      if (/design|causal|confound|control group/i.test(input)) return { text: CRITIC_NEEDS_MODEL };
      if (/\bcode\b|script|repositor/i.test(input)) return { text: codeNeedsModel(paper) };
      return { text: HELP };
    }
    return { toolCalls: [{ id: id("extract"), name: "claim_extractor", arguments: { focus: "every reported test result, ratio with its confidence interval, percentage with its count and total, and mean with its n" } }] };
  }
  const claimsText = lastToolText(after, "extract");
  const claims = parseArray<Claim>(claimsText);
  if (step === 1) {
    if (!claims) return { text: `Claim extraction failed: ${claimsText}` };
    const cov = coverage(paper, claims, []);
    if (claims.every((c) => c.kind !== "quantitative") && !paper.doi && !codeFindings(paper, mention).length) {
      if (cov.total) return { text: `I could not read the part of the paper that prints its ${plural(cov.total, "number")} to check, in ${new Intl.ListFormat("en", { type: "conjunction" }).format(cov.unchecked)}, so nothing was checked. Ask me again to repeat the check.` };
      return {
        text: `The rules found no test result in APA style (such as “t(28) = 2.10, p = .04”), no ratio printed with its confidence interval (such as “OR = 1.90, 95% CI 1.14–3.16”), no percentage printed with its count and total, no mean printed with its n, and no DOI ${doiPlace(paper)} that it could use, so there is nothing to recompute without a model. ${ADD_MODEL.replace(/^a/, "A")} to have a live model read the paper${paper.code?.length ? ` and ${codeNames(paper)}` : ""}.`,
      };
    }
    return { toolCalls: [{ id: id("verify"), name: "evidence_verifier", arguments: { claims: claimsText } }] };
  }
  const findingsText = lastToolText(after, "verify");
  if (step === 2) {
    if (!parseArray<Finding>(findingsText)) return { text: `Verification failed: ${findingsText}` };
    return { toolCalls: [{ id: id("synth"), name: "synthesis_agent", arguments: { claims: claimsText, findings: findingsText } }] };
  }
  const published = lastToolText(after, "synth");
  const findings = parseArray<Finding>(findingsText) ?? [];
  const by = (s: Finding["status"]) => findings.filter((f) => f.status === s).map((f) => f.claim_id);
  // A number finding says whether the printed numbers agree, not whether the sentence's conclusion holds (statusLabel in ChatPanel.tsx).
  const zeroP = new Set(findings.filter(formatOnly).map((f) => f.claim_id));
  const isNumber = new Set((claims ?? []).filter((c) => c.kind === "quantitative" && !zeroP.has(c.id)).map((c) => c.id));
  const split = (ids: string[]) => [ids.filter((x) => isNumber.has(x)), ids.filter((x) => !isNumber.has(x))] as const;
  const [disagree, contradicted] = split(by("contradicted"));
  const [agree, consistent] = split(by("supported"));
  const failed = findings.filter((f) => f.rationale.startsWith(CHECK_FAILED)).map((f) => f.claim_id);
  const count = (ids: string[], one: string, many: string) => (ids.length ? `${ids.length} ${ids.length === 1 ? one : many} (${idList(ids)}).` : "");
  const cov = coverage(paper, claims ?? [], findings);
  const oneSentence = allFailed(cov, failed.length);
  const parts = [
    `I ran the rule-based check, with no model, on “${paper.title}” and checked ${plural(findings.length - failed.length - by("unverifiable").length, "item")}.`,
    coverageSentence(cov, "I", oneSentence ? { ids: idList(failed) } : undefined),
    count(disagree, "has printed numbers that disagree with each other", "have printed numbers that disagree with each other"),
    contradicted.length ? count(contradicted, "is contradicted", "are contradicted") : disagree.length || failed.length ? "" : "None is contradicted.",
    count(agree, "has printed numbers that agree", "have printed numbers that agree"),
    count(consistent, "is consistent", "are consistent"),
    count(by("inconclusive").filter((x) => !failed.includes(x) && x !== REFERENCES_ID), "needs a reader's judgement", "need a reader's judgement"),
    oneSentence ? "" : count(failed, "check could not run", "checks could not run"),
    findings.find((f) => f.claim_id === REFERENCES_ID)?.headline ?? "",
    count(by("unverifiable"), "could not be checked", "could not be checked"),
    published.startsWith(NOT_PUBLISHED) ? published : published.startsWith("Error") ? `${NOT_PUBLISHED} ${published}` : "The report with each recomputation is on the page.",
    paper.code?.length ? codeLine(paper, findings) : "",
    `Design, causal and ${paper.code?.length ? "other " : ""}code claims need a live model: ${ADD_MODEL}.`,
  ];
  return { text: parts.filter(Boolean).join(" ") };
}

interface Part {
  heading: string;
  text: string;
  offset: number;
  /** Set only on a part of a section too long to come whole. */
  total: number | null;
}

/** Successful section reads of this invocation, by section id, in offset order. */
function readParts(after: ChatMessage[]): Map<string, Part[]> {
  const parts = new Map<string, Part[]>();
  for (const m of after) {
    if (m.role !== "tool" || !m.tool_call_id.startsWith("call_read_")) continue;
    let d: JsonValue = null;
    try {
      const parsed = JSON.parse(m.content) as { outcome?: string; data?: JsonValue };
      if (parsed.outcome === "succeeded") d = parsed.data ?? null;
    } catch {
      continue;
    }
    const sectionId = field(d, "section_id");
    const text = field(d, "text");
    if (typeof sectionId !== "string" || typeof text !== "string") continue;
    const offset = field(d, "offset");
    const total = field(d, "total_chars");
    const list = parts.get(sectionId) ?? [];
    list.push({ heading: String(field(d, "heading") ?? sectionId), text, offset: typeof offset === "number" ? offset : 0, total: typeof total === "number" ? total : null });
    parts.set(sectionId, list.sort((a, b) => a.offset - b.offset));
  }
  return parts;
}

/**
 * The section's text from its start, joined only while the parts meet; a part after a gap is left out.
 * Where the rest could not be read, the text ends with the last whole sentence or table cell: "p = 1.00" may go on "e-5".
 */
function joined(list: Part[]): string {
  let text = "";
  for (const p of list) {
    if (p.offset !== text.length) break;
    text += p.text;
  }
  const total = list[0]?.total ?? null;
  return total === null || text.length >= total ? text : text.slice(0, Math.max(0, ...["\n\n", " | ", ". "].map((x) => text.lastIndexOf(x) + 1)));
}

/** A result of a table row (`tableLines` in the core): the row's name, and the result with it, "Age, Multivariate analysis: HR (95% CI) = 1.48 (1.06–2.08), p = .02". */
function rowAround(text: string, index: number, length: number): { text: string; row?: string } {
  const gap = text.lastIndexOf("\n\n", index);
  const start = gap < 0 ? 0 : gap + 2;
  const from = text.lastIndexOf(" | ", index);
  if (from < start) return { text: sentenceAround(text, index, length) };
  const whole = text.slice(start, text.indexOf(" | ", start));
  const row = whole.length > 160 ? `${whole.slice(0, 160)}…` : whole;
  const end = text.slice(index + length).search(/ \| |\n\n|$/) + index + length;
  return { text: `${row}, ${text.slice(from + 3, end)}`, row };
}

export function ruleExtractor(req: ModelRequest): ScriptedTurn {
  const { after } = turnMessages(req);
  const step = stepOf(after);
  if (step === 0) return { toolCalls: [{ id: id("outline"), name: "website_get_paper_outline", arguments: {} }] };
  const outline = result(after, "outline");
  if (!outline?.ok) return { text: `I could not read the paper's outline: ${outline?.raw ?? "no result"}` };
  const listed = field(outline.data, "sections");
  const sections = (Array.isArray(listed) ? listed : [])
    .map((s) => ({ id: field(s, "id"), heading: field(s, "heading"), table: field(s, "table") === true }))
    .filter((s): s is { id: string; heading: string; table: boolean } => typeof s.id === "string" && typeof s.heading === "string" && !SKIP_SECTION.test(s.heading.trim()));
  if (step === 1) return { toolCalls: sections.map((s) => ({ id: id("read"), name: "website_read_paper_section", arguments: { section_id: s.id } })) };

  const parts = readParts(after);
  if (step === 2) {
    // Parts are cut at fixed offsets, so every other part of a long section can be asked for at once.
    const rest = sections.flatMap((s) => {
      const first = parts.get(s.id)?.[0];
      if (!first || first.total === null || first.text.length === 0) return [];
      const offsets: number[] = [];
      for (let o = first.offset + first.text.length; o < first.total; o += first.text.length) offsets.push(o);
      return offsets.map((offset) => ({ section_id: s.id, offset }));
    });
    if (rest.length) return { toolCalls: rest.map((args) => ({ id: id("read"), name: "website_read_paper_section", arguments: args })) };
  }

  const found: Claim[] = [];
  const room = { text: MAX_NUMBERS, table: MAX_TABLE_NUMBERS };
  for (const s of sections) {
    const list = parts.get(s.id);
    if (!list?.length) continue;
    const text = joined(list);
    for (const x of findReportedNumbers(text)) {
      if (room[s.table ? "table" : "text"]-- <= 0) break;
      found.push({ id: `C${found.length + 1}`, ...(s.table ? rowAround(text, x.index, x.text.length) : { text: sentenceAround(text, x.index, x.text.length) }), kind: "quantitative", location: s.id, section: list[0]!.heading, numbers: x.text });
    }
  }
  return { text: JSON.stringify(found, null, 2) };
}

/** What the agreeing numbers of each table are listed under, by the table's section id. */
const tableClaims = (paper: PaperDocument) =>
  new Map(
    paper.sections
      .filter((s) => s.kind === "table")
      .map((s) => {
        const caption = s.text.split("\n\n")[0]!;
        return [s.id, `Results printed in ${s.heading}${caption.includes(" | ") ? "" : `: ${caption.length > 200 ? `${caption.slice(0, 200)}…` : caption}`}`] as const;
      }),
  );

/** The number a claim stands for: the one whose text is the claim's, as the extractor matched it. */
const numberOf = (c: Claim): ReportedNumber | undefined => {
  const all = findReportedNumbers(c.numbers);
  return all.find((x) => x.text === c.numbers) ?? all[0];
};

type EtaSquared = Extract<ReportedNumber, { kind: "eta_squared" }>;
/** Eta squared values sent to the MCP server in one run: with its discovery and the DOI lookup, within the runtime's 12 remote calls. */
const MAX_ETAS = 8;
const EFFECT_REQUEST = "Check each eta squared against its F test with check_eta_squared, copying F, df1, df2 and the reported value: ";
const EFFECT_UNAVAILABLE = "The Effect Size MCP server is not available in this run (it was not approved, or could not be reached), so nothing was checked.";

/**
 * The Effect Size Checker in the rule-based check: one check_eta_squared call per item the
 * verifier sent (EFFECT_REQUEST followed by JSON), then the results as JSON.
 */
export function ruleEffect(req: ModelRequest): ScriptedTurn | null {
  const { input, after } = turnMessages(req);
  if (!input.startsWith(EFFECT_REQUEST)) return null;
  const items = parseArray<{ id: string; f: string; df1: number; df2: number; reported: string }>(input.slice(EFFECT_REQUEST.length)) ?? [];
  if (!offers(req, (n) => n === "check_eta_squared")) return { text: EFFECT_UNAVAILABLE };
  if (stepOf(after) === 0) return { toolCalls: items.map((x) => ({ id: id(`eta${x.id}`), name: "check_eta_squared", arguments: { f: x.f, df1: x.df1, df2: x.df2, reported: x.reported } })) };
  return {
    text: JSON.stringify(
      items.map((x) => {
        const text = lastToolText(after, `eta${x.id}`);
        try {
          const d = JSON.parse(text) as JsonValue;
          const status = field(d, "status");
          if (typeof status === "string") return { id: x.id, status, explanation: String(field(d, "explanation") ?? "") };
        } catch {
          /* an error message, below */
        }
        return { id: x.id, error: text.replace(/^Error from .*?: /, "") || "no result" };
      }),
    ),
  };
}

function toolArguments(x: Exclude<ReportedNumber, EtaSquared>): { name: string; arguments: Record<string, JsonValue> } {
  switch (x.kind) {
    case "test":
      return {
        name: "check_p_value",
        arguments: { test: x.test, value: x.value, ...(x.df1 !== undefined ? { df1: x.df1 } : {}), ...(x.df2 !== undefined ? { df2: x.df2 } : {}), reported_p: x.reportedP, comparator: x.comparator },
      };
    case "percentage":
      return { name: "check_percentage", arguments: { count: x.count, total: x.total, reported_percent: x.percent } };
    case "mean":
      return { name: "grim_check", arguments: { mean: x.mean, n: x.n } };
    case "ratio":
      return {
        name: "check_ratio_ci",
        arguments: { ratio: x.estimate, ci_lower: x.lower, ci_upper: x.upper, ci_level: x.level, ...(x.reportedP !== undefined && x.comparator !== undefined ? { reported_p: x.reportedP, comparator: x.comparator } : {}) },
      };
  }
}

/** How `check_ratio_ci` words an interval printed on the log scale beside a ratio. */
const LOG_SCALE_INTERVAL = /looks like the interval of the log ratio/;
/** Sections that repeat results from the body rather than report them. */
const ABSTRACT_HEADING = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:(?:structured )?abstract|(?:lay |plain language )?summary|highlights|significance statement)\s*$/i;
/** Marks a result whose reported p fits only the one-tailed p; the synthesis groups them by it. */
export const ONE_TAILED_FIT = "fits the one-tailed p";
const num = (v: JsonValue | undefined): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const fmtP = (p: number) => (p < 0.0001 ? p.toExponential(2) : p.toFixed(4));
/** The runtime's message without its "Error from <target>: " prefix; a target may hold "https:" but not ": ". */
const reason = (raw: string) => raw.replace(/^Error from .*?: /, "");

/** Does the reported p fit the one-tailed p (half the two-tailed range), by the rule check_p_value applies? */
export function fitsOneTailed(x: Omit<TestNumber, "index">, range: [number, number]): boolean {
  if (x.test !== "t" && x.test !== "z" && x.test !== "r") return false;
  const [lo, hi] = [range[0] / 2, range[1] / 2];
  const reported = Number(x.reportedP);
  const tol = 0.5 * 10 ** -decimalsOf(x.reportedP);
  return x.comparator === "=" ? reported >= lo - tol && reported <= hi + tol : x.comparator === "<" ? lo < reported : hi > reported;
}

/** Does the reported p fit one minus half the two-tailed p: a one-tailed test whose result went the other way? */
const fitsOtherTail = (x: { reportedP?: string; comparator?: string }, [lo, hi]: [number, number]): boolean => {
  const reported = Number(x.reportedP);
  if (x.reportedP === undefined || reported <= 0.5) return false;
  const tol = 0.5 * 10 ** -decimalsOf(x.reportedP);
  return x.comparator === "=" ? reported >= 1 - hi / 2 - tol && reported <= 1 - lo / 2 + tol : x.comparator === ">" && 1 - lo / 2 > reported;
};
const otherTail = (p: number) => `The reported p fits a one-tailed test whose result went the other way (${fmtP(1 - p / 2)}); check whether this test was planned one-tailed.`;

/**
 * A direction label printed right after this result and nothing else: "p = .018 (one-tailed)"
 * or "p = .018, one-tailed." A number after the label ("(two-tailed .036)") makes it another
 * p's label. Any other wording ("one-tailed tests showed …", "(both
 * one-tailed)", "Smith reported a one-tailed effect") needs reading, so it gives null.
 */
const P_ZERO = "A p value cannot be exactly 0";
/** A p printed as 0 whose recomputed p rounds to it: a reporting-style error, while the numbers themselves agree. */
const ZERO_P_FITS = "is consistent, allowing for rounding of the printed statistic, with";
const formatOnly = (f: Finding) => f.status === "contradicted" && f.rationale.startsWith(P_ZERO) && f.rationale.includes(ZERO_P_FITS);

const effectWords = (fit: { outcomes: number; effectDf: number }) => `${fit.outcomes} ${fit.outcomes === 1 ? "outcome" : "outcomes"} and an effect with ${fit.effectDf} df`;

/** Where a claim's numbers start in its sentence, at their n-th occurrence: a whole extracted result, so "p = .04" never matches the start of "p = .048". */
function numbersAt(sentence: string, numbers: string, occurrence = 0): number {
  const same = findReportedNumbers(sentence).filter((n) => n.text === numbers);
  return same[occurrence]?.index ?? -1;
}

/**
 * The multivariate statistic printed right before an F ("Wilks’ Λ = 0.957, F(4, 436) = …"), so that in a
 * sentence with several results each F is read with its own statistic, and a univariate F is not.
 */
function criterionBefore(sentence: string, at: number, re: RegExp): RegExpExecArray | null {
  if (at < 0) return null;
  const before = sentence.slice(Math.max(0, at - 80), at);
  const m = [...before.matchAll(new RegExp(re.source, `${re.flags}g`))].at(-1);
  return m && /^\s*(?:=\s*(?:\d+(?:\.\d+)?|\.\d+)\s*)?[)\]]?\s*[,;:]?\s*[([]?\s*$/.test(before.slice(m.index! + m[0].length)) ? (m as RegExpExecArray) : null;
}

/**
 * The printed F's own range after rounding, and whether a Rao F range from Λ overlaps it. Blame goes
 * to the F only when no split of df1 gives the printed F: otherwise the F may be right and the p wrong.
 */
const fRangeOf = (value: string): [number, number] => {
  const half = 0.5 * 10 ** -decimalsOf(value);
  return [Number(value) - half, Number(value) + half];
};
const overlaps = (a: [number, number], b: [number, number]) => a[0] <= b[1] && b[0] <= a[1];

const SIGNIFICANCE_UNDECIDED = "which F is converted from; which printed number is wrong needs reading, so whether significance changes is not decided here.";

type TestNumber = Extract<ReportedNumber, { kind: "test" }>;
type EtaNumber = Extract<ReportedNumber, { kind: "eta_squared" }>;

/** The F test and the eta squared printed with it, starting where the claim's numbers start. */
function resultAt(sentence: string, at: number): { test: TestNumber | undefined; eta: EtaNumber | undefined } {
  const here = findReportedNumbers(sentence.slice(at)).filter((n) => n.index === 0);
  return { test: here.find((n): n is TestNumber => n.kind === "test"), eta: here.find((n): n is EtaNumber => n.kind === "eta_squared") };
}

/**
 * Whether the Wilks' Λ printed right before an F backs its printed p (and its eta squared, if one is
 * printed) while giving a different F. Rao's F from Λ is tried for each split of df1 into outcomes ×
 * effect df. The F is named as the odd one out only when the p is printed with "=" and is not 0, no
 * split gives the printed F (allowing for rounding of Λ and F), and for one split a single Λ within
 * the rounding of the printed Λ gives a p and an eta squared that both round to the printed ones, and
 * all of Λ's rounding range keeps p on the printed side of .05.
 * Otherwise which number is wrong is left to the reader (fit null).
 */
function wilksBlame(sentence: string, at: number): { w: RegExpExecArray; fit: WilksFit | null } | null {
  const w = criterionBefore(sentence, at, WILKS_LAMBDA);
  if (!w) return null;
  const { test: x, eta } = resultAt(sentence, at);
  const reported = Number(x?.reportedP);
  if (!x || x.test !== "F" || x.df1 === undefined || x.df2 === undefined || x.comparator !== "=" || !(reported > 0)) return { w, fit: null };
  // An eta squared the extractor did not pair with this F (after a semicolon, say) could back the F instead.
  if (!eta && /η|eta\b/i.test(sentence.slice(at + x.text.length).split(/\b[FtzrΛ]\s*\(|Wilks|Pillai/)[0]!)) return { w, fit: null };
  const fits = wilksRaoF(w[1]!, x.df1, x.df2);
  if (fits.some((f) => overlaps(f.fRange, fRangeOf(x.value)))) return { w, fit: null };
  const roundsTo = (value: number, printed: string) => Math.abs(value - Number(printed)) <= 0.5 * 10 ** -decimalsOf(printed) * (1 + 1e-9);
  const lam = Number(w[1]);
  const half = 0.5 * 10 ** -decimalsOf(w[1]!);
  const df1 = x.df1;
  const df2 = x.df2;
  const sig = reported <= 0.05;
  const fit = fits.find((f) => {
    // Λ's rounding must also leave p on the printed side of .05, since the finding says significance agrees with Λ.
    if ((f.pRange[0] <= 0.05) !== sig || (f.pRange[1] <= 0.05) !== sig) return false;
    for (let k = 0; k <= 400; k++) {
      const l = lam - half + (2 * half * k) / 400;
      const root = l ** (1 / f.s);
      if (roundsTo(pValue("F", ((1 - root) / root) * (df2 / df1), df1, df2), x.reportedP) && (!eta || roundsTo(1 - root, eta.value))) return true;
    }
    return false;
  });
  return { w, fit: fit ?? null };
}

/**
 * An F printed right after the Wilks' Λ (or other multivariate statistic) it is converted from: which
 * printed number the statistic backs (wilksBlame). Either way the finding must not say significance
 * changes, as that comes from F alone.
 */
function multivariateNote(sentence: string, x: Omit<TestNumber, "index">, at: number): string | null {
  if (x.test !== "F" || x.df1 === undefined || x.df2 === undefined) return null;
  const blame = wilksBlame(sentence, at);
  if (blame?.fit) {
    const { w, fit } = blame;
    return `The sentence also prints ${w[0]}, which F is converted from. If the design has ${effectWords(fit)}, Rao's F(${x.df1}, ${x.df2}) = ${fit.f.toFixed(2)} and p = ${fmtP(fit.p)}; over the rounding of Λ, p runs from ${fmtP(fit.pRange[0])} to ${fmtP(fit.pRange[1])}, consistent after rounding with the printed p = ${x.reportedP}, and no split of the ${x.df1} df gives the printed F. If so, the printed F is the number that disagrees, and the printed p and whether it is significant agree with Λ.`;
  }
  if (blame) return `The sentence also prints “${blame.w[0]}”, ${SIGNIFICANCE_UNDECIDED}`;
  const m = criterionBefore(sentence, at, MULTIVARIATE_EVIDENCE);
  return m ? `The sentence also prints “${m[0]}”, ${SIGNIFICANCE_UNDECIDED}` : null;
}

/** How `besideF` starts when Λ fits the printed p and the F does not. */
export const LAMBDA_FITS_P = "But the same sentence prints ";

/** The Wilks' Λ printed right before an F that disagrees with its p, where it backs that p (wilksBlame): its words, the design it needs and the p it gives. */
export function lambdaFor(sentence: string, x: Omit<TestNumber, "index">, at: number): { words: string; design: string; p: number; pRange: [number, number] } | null {
  const blame = x.test === "F" ? wilksBlame(sentence, at) : null;
  return blame?.fit ? { words: blame.w[0], design: effectWords(blame.fit), p: blame.fit.p, pRange: blame.fit.pRange } : null;
}

/** What the statistic printed right before an F that disagrees with its p says about it, in a few words for the chat, or null. */
export function besideF(sentence: string, x: Omit<TestNumber, "index">, at: number): string | null {
  const own = lambdaFor(sentence, x, at);
  if (!own) return multivariateNote(sentence, x, at);
  return `${LAMBDA_FITS_P}${own.words}, which F is converted from. If the design has ${own.design}, that Λ gives p = ${fmtP(own.p)} (range ${fmtP(own.pRange[0])}–${fmtP(own.pRange[1])} after rounding), which fits the printed p. So the F, not the p, may be the misprint.`;
}

/**
 * An eta squared that disagrees with its F, where the Wilks' Λ printed right before that F backs the p and this
 * eta squared (wilksBlame), and the F itself disagrees with its p: only then does the F's own finding name the F.
 */
function wilksEtaNote(sentence: string, at: number): string | null {
  const blame = wilksBlame(sentence, at);
  if (!blame?.fit) return null;
  const { test: x } = resultAt(sentence, at);
  if (!x || checkReportedP({ test: x.test, value: x.value, ...(x.df1 !== undefined ? { df1: x.df1 } : {}), ...(x.df2 !== undefined ? { df2: x.df2 } : {}), reportedP: x.reportedP, comparator: x.comparator }).consistent) return null;
  const { w, fit } = blame;
  const s = Number.isInteger(fit.s) ? String(fit.s) : fit.s.toFixed(2);
  return `It agrees with the sentence's ${w[0]} if the design has ${effectWords(fit)}: 1 − Λ^(1/${s}) = ${fit.etaSquared.toFixed(4)}. If so, the printed F is the number that disagrees.`;
}

function adjacentLabel(sentence: string, numbers: string, occurrence: number): "one" | "two" | null {
  const r = findReportedTests(sentence).filter((t) => t.text === numbers)[occurrence];
  if (!r) return null;
  const after = sentence.slice(r.index + r.text.length, r.index + r.text.length + 40);
  const m = /^\s{0,2}[,(\[]\s{0,2}([^\s,;.()\[\]]{1,20})\s{0,2}(?:[)\],;]|\.(?!\d)|$)(?!\s{0,3}\.?\d)/.exec(after);
  if (!m) return null;
  const label = m[1]!;
  const exact = (re: RegExp) => new RegExp(`^(?:${re.source})$`, "i").test(label);
  return exact(ONE_TAILED) ? "one" : exact(TWO_TAILED) ? "two" : null;
}

/** The paper's first words (references aside) that `re` matches, with their sentence cited as "Heading: “sentence”". */
function mention(paper: PaperDocument, re: RegExp): { words: string; cite: string } | null {
  for (const s of paper.sections) {
    if (SKIP_SECTION.test(s.heading.trim())) continue;
    const m = re.exec(s.text);
    if (m) return { words: m[0], cite: `${s.heading}: “${sentenceAround(s.text, m.index, m[0].length, 200)}”` };
  }
  return null;
}

/** The words about a correction that a result is left to the reader for, quoted, and what to check: a "no" or "not" before them may mean that there was none. */
function correctionWording(own: { words: string; denied: boolean } | null, paper: ReturnType<typeof mentionedCorrection>, whether: string): string {
  const said = own ? `Its sentence has the words “${own.words}”` : `The paper has the words “${paper!.words}” (${paper!.cite})`;
  return (own ?? paper)!.denied ? `${said}. If they mean that this result was not corrected, a correction does not explain the difference.` : `${said}; check ${whether}.`;
}

/** The paper's words about a correction for multiple comparisons, as `mention` gives them: a sentence that does not deny one goes first. */
function mentionedCorrection(paper: PaperDocument): { words: string; cite: string; denied: boolean } | null {
  let first: ReturnType<typeof mentionedCorrection> = null;
  for (const s of paper.sections) {
    const m = SKIP_SECTION.test(s.heading.trim()) ? null : correctionWords(s.text);
    if (!m || (m.denied && first)) continue;
    first = { words: m.words, denied: m.denied, cite: `${s.heading}: “${sentenceAround(s.text, m.index, m.words.length, 200)}”` };
    if (!m.denied) break;
  }
  return first;
}

const TOKEN = /[\p{L}\p{N}]+/gu;
/** The words in order, case, punctuation, ligatures and OpenAlex's inline tags (<i>, <sub>) aside. */
const words = (t: string) => t.normalize("NFKC").replace(/<\/?[a-z]{1,10}>/gi, " ").replace(/&/g, " and ").toLowerCase().match(TOKEN) ?? [];
/** A header line's words without the DOI or link printed on it. */
const lineWords = (t: string) => words(t.replace(/https?:\/\/\S+|\bdoi:?\s*10\.\S+|(?<![\w.])10\.\d{4,9}\/\S+/gi, " "));

/**
 * Which of the paper's header lines the record's title is, word for word: its first line, or its
 * first two lines together (a title broken over two lines); null for neither. A title that only
 * begins with the first line ("X: A meta-analysis" for a paper titled "X") is another work's.
 */
function titleLines(paper: PaperDocument, recordTitle: string): "first line" | "first two lines" | null {
  const lines = paperHeader(paper.sections)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const first = lines[0] ?? paper.title;
  const title = words(recordTitle).join(" ");
  if (!title) return null;
  if (lineWords(first).join(" ") === title) return "first line";
  if (lines[1] !== undefined && [...lineWords(first), ...lineWords(lines[1])].join(" ") === title) return "first two lines";
  return null;
}

/** The code comparisons for this paper, when the asking agent can read code to show for them. */

export function ruleVerifier(req: ModelRequest, paper: PaperDocument): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const step = stepOf(after);
  // The page holds the attached files, so the comparison does not depend on the read below.
  const code = codeFindings(paper, mention);
  const claims = parseArray<Claim>(input) ?? [];
  const parsed = new Map(claims.flatMap((c) => { const x = c.kind === "quantitative" ? numberOf(c) : undefined; return x ? [[c.id, x] as const] : []; }));
  const etas = [...parsed].filter((e): e is [string, EtaSquared] => e[1].kind === "eta_squared");
  const hasEffectAgent = offers(req, (n) => n === "effect_size_checker");
  if (step === 0) {
    const calls: { id: string; name: string; arguments: Record<string, JsonValue> }[] = [...parsed].flatMap(([claimId, x]) => (x.kind === "eta_squared" ? [] : [{ id: id(`v${claimId}`), ...toolArguments(x) }]));
    if (etas.length && hasEffectAgent) {
      const items = etas.slice(0, MAX_ETAS).map(([claimId, x]) => ({ id: claimId, f: x.f, df1: x.df1, df2: x.df2, reported: x.value }));
      calls.push({ id: id("veffect"), name: "effect_size_checker", arguments: { request: `${EFFECT_REQUEST}${JSON.stringify(items)}` } });
    }
    if (paper.doi) calls.push({ id: id("vrecord"), name: "website_lookup_scholarly_record", arguments: { doi: paper.doi } });
    // The code lines a comparison quotes are read with the site action, so the run shows them.
    const reads = offers(req, (n) => n === "website_read_code_file") ? [...new Map(code.flatMap((f) => f.reads).map((r) => [`${r.path}\u0000${r.line}`, r])).values()] : [];
    reads.forEach((r, i) => calls.push({ id: id(`vcode${i}`), name: "website_read_code_file", arguments: { path: r.path, from_line: Math.max(1, r.line - 5) } }));
    if (calls.length) return { toolCalls: calls };
  }

  // Rows of a table can print the same numbers, so the row's name goes first.
  const cite = (c: Claim) => `${c.section}: “${c.row ? `${c.row} … ` : ""}${c.numbers}”`;
  const findings: Finding[] = [];
  const effectText = lastToolText(after, "veffect");
  const paperRobustF = mention(paper, ROBUST_F_EVIDENCE);
  const sentToServer = new Set(etas.slice(0, MAX_ETAS).map(([claimId]) => claimId));
  const effects = new Map((parseArray<{ id: string; status?: string; explanation?: string; error?: string }>(effectText) ?? []).map((e) => [e.id, e]));
  const paperCorrection = mentionedCorrection(paper);
  const paperOtherInterval = mention(paper, OTHER_INTERVAL_EVIDENCE);
  const paperSphericity = mention(paper, SPHERICITY_EVIDENCE);
  const paperRankTest = mention(paper, RANK_TEST_EVIDENCE);
  const paperFisher = mention(paper, FISHER_EVIDENCE);
  const tables = tableClaims(paper);
  const seenIn = new Map<string, number>();
  for (const c of claims) {
    const x = parsed.get(c.id);
    if (!x) continue;
    // A sentence can print the same result twice; claims come in text order, so the n-th claim of a sentence and result is its n-th occurrence.
    const key = `${c.location}\u0000${c.text}\u0000${c.numbers}`;
    const occurrence = seenIn.get(key) ?? 0;
    seenIn.set(key, occurrence + 1);
    if (x.kind === "eta_squared") {
      const e = effects.get(c.id);
      const tool = (text: string) => `check_eta_squared (Effect Size MCP server): ${text}`;
      if (!e || e.error !== undefined || !e.status) {
        const why = !hasEffectAgent
          ? "this network has no Effect Size Checker."
          : !sentToServer.has(c.id)
            ? `a run sends at most ${MAX_ETAS} eta squared values to the Effect Size MCP server.`
            : e?.error ?? (effectText.replace(/^Error from .*?: /, "") || "no result");
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${CHECK_FAILED} ${why}`, evidence: [cite(c)] });
      } else if (e.status === "consistent") {
        findings.push({ claim_id: c.id, status: "supported", rationale: `${e.explanation} This checks the reported numbers, not the conclusion drawn from them.`, evidence: [cite(c), tool(e.explanation ?? "")] });
      } else {
        // Eta squared follows from an ANOVA F, not from a Welch, Brown–Forsythe or mixed-model F; where the paper names one, whether this F is it needs reading.
        const own = ROBUST_F_EVIDENCE.exec(c.text);
        const robust = e.status === "inconsistent" && (own || paperRobustF);
        const wording = own ? `Its sentence has the words “${own[0]}”` : paperRobustF ? `The paper has the words “${paperRobustF.words}” (${paperRobustF.cite})` : "";
        // Where the sentence's Wilks' Λ gives this eta squared (and the printed p), the F is the odd one out; the F's own
        // finding reports it, so this one is not counted as a second disagreement.
        const wilks = e.status === "inconsistent" && !robust ? wilksEtaNote(c.text, numbersAt(c.text, c.numbers, occurrence)) : null;
        findings.push({
          claim_id: c.id,
          status: e.status === "inconsistent" && !robust && !wilks ? "contradicted" : "inconclusive",
          rationale: robust
            ? `${e.explanation} ${wording}; check whether this F is such a test, whose eta squared comes from the sums of squares rather than from F.`
            : [e.explanation ?? "", wilks].filter(Boolean).join(" "),
          evidence: [cite(c), tool(e.explanation ?? ""), ...(robust && !own && paperRobustF ? [paperRobustF.cite] : [])],
        });
      }
      continue;
    }
    const r = result(after, `v${c.id}`);
    if (!r?.ok) {
      findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${CHECK_FAILED} ${reason(r?.raw ?? "no result")}`, evidence: [cite(c)] });
      continue;
    }
    const explanation = String(field(r.data, "explanation") ?? "");
    if (x.kind === "test") {
      const tool = `check_p_value: ${explanation}`;
      const p = num(field(r.data, "recomputedP"));
      // An exact p counts the possible outcomes; in a small sample it is not the p of the z or χ² printed with it. Fisher's can be much larger.
      const reported = Number(x.reportedP);
      const near = p !== null && (Math.max(reported / p, p / reported) <= 4 || (reported < 0.01 && p < 0.01));
      const exact =
        x.test === "z" && near
          ? RANK_TEST_EVIDENCE.exec(c.text)?.[0] ?? paperRankTest
          : x.test === "chi2" && (near || (p !== null && reported > p))
            ? FISHER_EVIDENCE.exec(c.text)?.[0] ?? paperFisher
            : null;
      const zero = x.comparator === "=" && reported === 0 && (field(r.data, "consistent") === true || !exact);
      const moreDecimals = p !== null && p >= 0.001 ? `it needs more decimals, such as p = ${p.toFixed(3)}` : "APA style writes p < .001";
      if (zero && tables.has(c.location) && field(r.data, "consistent") === true) {
        // Statistics programs fill whole columns with .000, so in a table it is a note on the row, not a finding of its own.
        findings.push({ claim_id: c.id, status: "supported", rationale: `${explanation} ${P_ZERO}: ${moreDecimals}.`, evidence: [cite(c), tool] });
        continue;
      }
      if (zero) {
        const zeroNote = multivariateNote(c.text, x, numbersAt(c.text, c.numbers, occurrence));
        const fits = field(r.data, "consistent") === true;
        // Beside the statistic F comes from, significance is not decided from F alone (multivariateNote).
        const fromF = zeroNote ? explanation.replace(/; this changes significance at α = [\d.]*\d/, "") : explanation;
        // statcheck's default (pZeroError): a p value is never exactly 0.
        findings.push({
          claim_id: c.id,
          status: "contradicted",
          rationale: `${P_ZERO}, so p = ${x.reportedP} is a reporting error${fits ? `; ${moreDecimals}` : ""}. ${fits ? `The recomputed p${p !== null ? `, ${fmtP(p)},` : ""} ${ZERO_P_FITS} ${x.reportedP}.` : fromF}${zeroNote ? ` ${zeroNote}` : ""}`,
          evidence: [cite(c), `check_p_value: ${fromF}`],
        });
        continue;
      }
      if (field(r.data, "consistent") === true) {
        findings.push({ claim_id: c.id, status: "supported", rationale: `${explanation} This checks the reported numbers, not the conclusion drawn from them.`, evidence: [cite(c), tool] });
        continue;
      }
      const range = field(r.data, "pRange");
      const lo = Array.isArray(range) ? num(range[0]) : null;
      const hi = Array.isArray(range) ? num(range[1]) : null;
      if (p !== null && lo !== null && hi !== null && fitsOneTailed(x, [lo, hi])) {
        const flips = field(r.data, "decisionError") === true ? " Two-tailed, this changes significance at α = .05." : "";
        const base = `The reported p ${x.comparator} ${x.reportedP} ${ONE_TAILED_FIT} (${fmtP(p / 2)}), not the two-tailed p (${fmtP(p)}).${flips}`;
        const label = adjacentLabel(c.text, c.numbers, occurrence);
        findings.push(
          label === "one"
            ? { claim_id: c.id, status: "supported", rationale: `${base} The paper labels this result one-tailed, so it is consistent.`, evidence: [cite(c), tool] }
            : label === "two"
              ? { claim_id: c.id, status: "contradicted", rationale: `${base} The paper labels this result two-tailed.`, evidence: [cite(c), tool] }
              : { claim_id: c.id, status: "inconclusive", rationale: `${base} It is consistent only if this test was planned one-tailed; check what the paper says about it.`, evidence: [cite(c), tool] },
        );
        continue;
      }
      if (p !== null && lo !== null && hi !== null && ["t", "z", "r"].includes(x.test) && fitsOtherTail(x, [lo, hi])) {
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${explanation} ${otherTail(p)}`, evidence: [cite(c), tool] });
        continue;
      }
      // A corrected p is larger than the uncorrected one recomputed here. Where the paper talks about corrections, whether this
      // p is one needs reading, so the result is left to the reader with the wording quoted.
      const own = correctionWords(c.text);
      if (hi !== null && x.comparator !== "<" && Number(x.reportedP) > hi && (own || paperCorrection)) {
        // The words are quoted, and no verdict rests on them: whether they describe a correction applied to this p needs reading.
        const wording = correctionWording(own, paperCorrection, "whether they describe a correction applied to this p");
        findings.push({
          claim_id: c.id,
          status: "inconclusive",
          rationale: `${explanation} A p corrected for multiple comparisons is larger than the uncorrected p recomputed here. ${wording}`,
          evidence: [cite(c), tool, ...(!own && paperCorrection ? [paperCorrection.cite] : [])],
        });
        continue;
      }
      if (exact) {
        findings.push({
          claim_id: c.id,
          status: "inconclusive",
          rationale: `${explanation} ${x.test === "z" ? "The exact p of a rank test" : "The p of Fisher's exact test"} differs from the p of the ${x.test === "z" ? "z" : "χ²"} in a small sample. ${typeof exact === "string" ? `Its sentence has the words “${exact}”` : `The paper has the words “${exact.words}” (${exact.cite})`}; check which test this p comes from.`,
          evidence: [cite(c), tool, ...(typeof exact === "string" ? [] : [exact.cite])],
        });
        continue;
      }
      const ownSphericity = x.test === "F" ? SPHERICITY_EVIDENCE.exec(c.text) : null;
      if (hi !== null && x.comparator !== "<" && Number(x.reportedP) > hi && (ownSphericity || (x.test === "F" && paperSphericity))) {
        const wording = ownSphericity ? `Its sentence has the words “${ownSphericity[0]}”` : `The paper has the words “${paperSphericity!.words}” (${paperSphericity!.cite})`;
        findings.push({
          claim_id: c.id,
          status: "inconclusive",
          rationale: `${explanation} A sphericity correction (Greenhouse–Geisser or Huynh–Feldt) lowers the df and so gives a larger p than the one recomputed from the printed df. ${wording}; check whether they describe a correction applied to this p.`,
          evidence: [cite(c), tool, ...(!ownSphericity && paperSphericity ? [paperSphericity.cite] : [])],
        });
        continue;
      }
      const mv = multivariateNote(c.text, x, numbersAt(c.text, c.numbers, occurrence));
      if (mv) {
        // The tool decides significance from F alone; with the statistic F comes from, that is not settled, so neither line says it.
        const fromF = explanation.replace(/; this changes significance at α = [\d.]*\d/, "");
        findings.push({ claim_id: c.id, status: "contradicted", rationale: `${fromF} ${mv}`, evidence: [cite(c), `check_p_value: ${fromF}`] });
        continue;
      }
      const open = x.comparator === ">" ? Number(x.reportedP) < 0.05 : x.comparator === "<" && Number(x.reportedP) > 0.05;
      const same = field(r.data, "decisionError") === true || open ? "" : " Whether it is significant at α = .05 does not change.";
      findings.push({ claim_id: c.id, status: "contradicted", rationale: `${explanation}${same}`, evidence: [cite(c), tool] });
    } else if (x.kind === "ratio") {
      const status = field(r.data, "status");
      const evidence = [cite(c), `check_ratio_ci: ${explanation}`];
      const pRange = field(r.data, "pRange");
      const [from, to] = Array.isArray(pRange) ? [num(pRange[0]), num(pRange[1])] : [null, null];
      const ratioRange: [number, number] | null = from !== null && to !== null ? [from, to] : null;
      if (status === "consistent") {
        findings.push({ claim_id: c.id, status: "supported", rationale: `${explanation} This checks the reported numbers, not the conclusion drawn from them.`, evidence });
      } else if ((status === "outside" || status === "inconsistent") && (OTHER_INTERVAL_EVIDENCE.test(c.text) || paperOtherInterval)) {
        const own = OTHER_INTERVAL_EVIDENCE.exec(c.text);
        const wording = own ? `Its sentence has the words “${own[0]}”` : `The paper has the words “${paperOtherInterval!.words}” (${paperOtherInterval!.cite})`;
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${explanation} This check assumes an interval from a normal approximation on the log scale. ${wording}; check whether this interval was built another way.`, evidence: [...evidence, ...(own ? [] : [paperOtherInterval!.cite])] });
      } else if (status === "outside") {
        findings.push({ claim_id: c.id, status: "contradicted", rationale: LOG_SCALE_INTERVAL.test(explanation) ? explanation : `${explanation} At least one of the three numbers is wrong.`, evidence });
      } else if (status === "reversed") {
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${explanation} Some papers print every interval that way; check whether this one does or a limit is misprinted.`, evidence });
      } else if (status === "asymmetric") {
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${explanation} A misprinted number does this, and so can an interval from another method, such as a bootstrap; check the paper's table.`, evidence });
      } else if (ratioRange && fitsOtherTail(x, ratioRange)) {
        findings.push({ claim_id: c.id, status: "inconclusive", rationale: `${explanation} ${otherTail(num(field(r.data, "recomputedP")) ?? ratioRange[1])}`, evidence });
      } else {
        // A correction for multiple comparisons can be in p, in the interval or in both; which needs reading.
        const own = correctionWords(c.text);
        const corrected = own || paperCorrection;
        findings.push({
          claim_id: c.id,
          status: status === "inconsistent" && !corrected ? "contradicted" : "inconclusive",
          rationale: corrected
            ? `${explanation} A correction for multiple comparisons applied to only one of them would make p and the interval differ. ${correctionWording(own, paperCorrection, "whether they describe one")}`
            : status === "inconsistent"
              ? explanation
              : `${explanation} A p from another kind of test than the interval's can differ from it; check which test this p comes from.`,
          evidence: [...evidence, ...(corrected && !own && paperCorrection ? [paperCorrection.cite] : [])],
        });
      }
    } else if (x.kind === "percentage") {
      const ok = field(r.data, "consistent") === true;
      findings.push({ claim_id: c.id, status: ok ? "supported" : "contradicted", rationale: explanation, evidence: [cite(c), `check_percentage: ${explanation}`] });
    } else {
      const ok = field(r.data, "consistent") === true;
      const nearest = field(r.data, "nearestPossible");
      const decimals = x.mean.split(".")[1]!.length;
      const near = Array.isArray(nearest) ? nearest.flatMap((v) => (typeof v === "number" ? [v.toFixed(decimals)] : [])).join(" and ") : "";
      findings.push(
        ok
          ? { claim_id: c.id, status: "supported", rationale: `A mean of ${x.mean} is possible for n = ${x.n}. GRIM can rule a mean out, not confirm it.`, evidence: [cite(c), `grim_check: ${explanation}`] }
          : {
              claim_id: c.id,
              status: "inconclusive",
              rationale: `If each value is a whole number (such as an age in whole years, one rating item or a count), a mean of ${x.mean} is impossible for n = ${x.n}${near ? `; the nearest possible means are ${near}` : ""}. A mean over several items or finer units can be ${x.mean}, so check how it was measured.`,
              evidence: [cite(c), `grim_check: ${explanation}`],
            },
      );
    }
  }
  if (paper.doi) findings.push(...recordFindings(result(after, "vrecord"), paper));
  for (const { reads: _, ...f } of code) findings.push(f);
  // A number verdict names its numbers, so the log reads it as the report does: "numbers disagree", not a verdict on the conclusion.
  const numbersOf = new Map(claims.filter((c) => c.kind === "quantitative").map((c) => [c.id, c.numbers]));
  const out = findings.map((f) => (numbersOf.has(f.claim_id) && !formatOnly(f) ? { ...f, checks: numbersOf.get(f.claim_id) } : f));
  return { text: JSON.stringify(out, null, 2) };
}

/** The record's verdict, and one on the works the paper cites when OpenAlex marks any as retracted. */
function recordFindings(r: ReturnType<typeof result>, paper: PaperDocument): Finding[] {
  const record = { claim: `The paper's public record (doi:${paper.doi ?? "?"}) does not mark it retracted`, ...recordFinding(r, paper) };
  const refs = field(r?.data ?? null, "references") ?? null;
  const listed = field(refs, "listed");
  // "unverifiable" is a record that was not found, or one whose title is not this paper's.
  if (record.status === "unverifiable" || typeof listed !== "number") return [record];
  const note = field(refs, "note");
  if (typeof note === "string") return [{ ...record, rationale: `${record.rationale} ${note}` }];
  const count = Number(field(refs, "retracted_count"));
  const array = (v: unknown): JsonValue[] => (Array.isArray(v) ? v : []);
  const named = (w: JsonValue) => {
    const [title, year, doi] = [field(w, "title"), field(w, "year"), field(w, "doi")];
    const about = [year, doi && `doi:${String(doi)}`].filter(Boolean).join(", ");
    return `${title ? `“${String(title)}”` : "a work without a title"}${about ? ` (${about})` : ""}`;
  };
  const some = (all: JsonValue[], total: number) => `${all.slice(0, 3).map(named).join("; ")}${total > 3 ? `; and ${total - 3} more` : ""}`;
  const kept = array(field(refs, "not_pulled"));
  const whyKept = "(it does so for a paper that a corrected version replaced and for a Cochrane review that went out of date)";
  if (count === 0) {
    const none = `OpenAlex marks none of the ${plural(listed, "reference")} it lists for this paper as retracted`;
    return [
      kept.length
        ? { ...record, rationale: `${record.rationale} ${none}, apart from ${kept.length} it does not count as pulled from the record ${whyKept}: ${some(kept, kept.length)}.` }
        : { ...record, rationale: `${record.rationale} ${none}.`, ...(record.status === "supported" && { claim: `${record.claim}, nor any of the ${plural(listed, "reference")} OpenAlex lists for it` }) },
    ];
  }
  const published = field(r?.data ?? null, "published");
  /** Whether the notice is older than the paper, as far as both dates are stated; null when they do not tell.
   *  A notice without a day can carry the date of its volume, months from the retraction, so then the years must differ. */
  const before = (on: unknown) => {
    if (typeof on !== "string" || typeof published !== "string") return null;
    const n = on.length === 10 ? Math.min(on.length, published.length) : 4;
    return on.slice(0, n) === published.slice(0, n) ? null : on < published;
  };
  const works = array(field(refs, "retracted")).slice(0, 3).map((w) => {
    const on = field(w, "retracted_on"), notice = field(w, "notice_doi"), order = before(on);
    return {
      order,
      text: `${named(w)}${typeof on === "string" ? `, retracted by a notice dated ${on}${order === null ? "" : order ? ", before this paper came out" : ", after this paper came out"}` : ""}`,
      evidence: `lookup_scholarly_record: cites ${named(w)}, retracted${typeof on === "string" ? `, notice ${typeof notice === "string" ? `doi:${notice} ` : ""}dated ${on}` : ""}`,
    };
  });
  const them = count === 1 ? "it" : "them";
  const all = (order: boolean) => works.length === count && works.every((w) => w.order === order);
  const advice = all(true)
    ? `A paper can cite a retracted work to discuss it, so read what it takes from ${them}.`
    : all(false)
      ? `By these dates the paper came out first, so read whether its argument holds without ${them}.`
      : `A paper can cite a retracted work to discuss it, or from before the retraction, so read what it takes from ${them}.`;
  return [
    record,
    {
      claim_id: REFERENCES_ID,
      status: "inconclusive",
      claim: "The paper does not rest on retracted work",
      rationale: `OpenAlex marks ${count} of the ${plural(listed, "reference")} it lists for this paper as retracted: ${works.map((w) => w.text).join("; ")}${count > works.length ? `; and ${count - works.length} more` : ""}. ${advice}${kept.length ? ` It marks ${kept.length} more but does not count ${kept.length === 1 ? "it" : "them"} as pulled from the record ${whyKept}: ${some(kept, kept.length)}.` : ""}`,
      evidence: works.map((w) => w.evidence),
      headline: `The paper cites ${plural(count, "work")} that OpenAlex marks as retracted${kept.length ? " and pulled from the record" : ""}${all(true) || all(false) ? `, by ${count === 1 ? "a notice" : "notices"} dated ${all(true) ? "before" : "after"} the paper came out` : ""} (${REFERENCES_ID}).`,
    },
  ];
}

/**
 * The public record found for the paper's DOI. Its retraction status is applied only when the
 * record's title is the paper's first line or first two lines (titleLines); otherwise the DOI
 * may be another work's, such as the work a comment discusses.
 */
function recordFinding(r: ReturnType<typeof result>, paper: PaperDocument): Finding {
  const doi = paper.doi ?? "";
  if (!r?.ok) {
    const why = reason(r?.raw ?? "no result");
    // The runtime repeats the whole question the visitor was asked, which holds the action's description for models.
    const short = why.startsWith("The user declined:") ? "the request to OpenAlex was declined." : why;
    return { claim_id: RECORD_ID, status: "unverifiable", rationale: `The public record was not looked up: ${short}`, evidence: [`lookup_scholarly_record: ${short}`] };
  }
  const d = r.data;
  if (field(d, "found") !== true) return { claim_id: RECORD_ID, status: "unverifiable", rationale: `OpenAlex has no record of doi:${doi}.`, evidence: ["lookup_scholarly_record: not found"] };
  const recordTitle = typeof field(d, "title") === "string" ? String(field(d, "title")) : "";
  const title = recordTitle ? `“${recordTitle}”` : "a record without a title";
  const where = [field(d, "venue"), field(d, "year")].filter((v) => typeof v === "number" || (typeof v === "string" && v.trim())).join(", ");
  const retracted = field(d, "is_retracted"), kept = field(d, "not_pulled") === true, withdrawn = field(d, "withdrawn") === true;
  const status = kept
    ? "retracted but not pulled from the record, as for a paper that a corrected version replaced or a Cochrane review that went out of date"
    : withdrawn
      ? "not retracted, but withdrawn or removed by its publisher, its host or its authors"
      : retracted === true ? "retracted" : retracted === false ? "not retracted" : "its retraction status unknown";
  const listed = `OpenAlex lists doi:${doi} as ${title}${where ? ` (${where})` : ""}, ${status}`;
  const lines = titleLines(paper, recordTitle);
  if (!lines) {
    return {
      claim_id: RECORD_ID,
      status: "unverifiable",
      rationale: `${listed}. That title's words are neither those of this paper's first line, “${paper.title}”, nor those of its first two lines together, so the DOI may be another work's, and the record is not applied to this paper; check the DOI.`,
      evidence: [`lookup_scholarly_record: ${title}, not this paper's title`],
    };
  }
  const matched = `${listed}; its title is this paper's ${lines}.`;
  const evidence = [`lookup_scholarly_record: ${title}, ${status}`];
  if (kept)
    return { claim_id: RECORD_ID, status: "inconclusive", claim: `This version of the paper (doi:${doi}) is the one that stands`, rationale: `${matched} Check whether there is a newer one.`, evidence, headline: `OpenAlex marks this paper's DOI as retracted but not as pulled from the record (${RECORD_ID}).` };
  if (withdrawn) return { claim_id: RECORD_ID, status: "contradicted", claim: `The paper's public record (doi:${doi}) does not mark it retracted or withdrawn`, rationale: matched, evidence, headline: "OpenAlex marks this paper's DOI as withdrawn or removed." };
  if (retracted === true) return { claim_id: RECORD_ID, status: "contradicted", rationale: matched, evidence, headline: "OpenAlex marks this paper's DOI as retracted." };
  return { claim_id: RECORD_ID, status: retracted === false ? "supported" : "inconclusive", rationale: matched, evidence };
}

export function ruleSynthesis(req: ModelRequest, paper: PaperDocument): ScriptedTurn {
  const { input, after } = turnMessages(req);
  if (stepOf(after) > 0) {
    const r = lastToolText(after, "publish");
    return { text: r.startsWith("Error") ? `${NOT_PUBLISHED} ${r}` : `The report is published on the page and covers ${String(field(result(after, "publish")?.data ?? null, "verdicts") ?? "its")} items.` };
  }
  let claims: Claim[] = [];
  let findings: Finding[] = [];
  try {
    const args = JSON.parse(input) as { claims?: string; findings?: string };
    claims = parseArray<Claim>(args.claims ?? "") ?? [];
    findings = parseArray<Finding>(args.findings ?? "") ?? [];
  } catch {
    /* no arguments: publish what there is */
  }
  // A result the abstract repeats from the body is one finding, not two: a body claim with the same
  // numbers, verdict and reasoning as an abstract claim joins it, one per body section, and the
  // verdict quotes both places. Elsewhere identical numbers can be two results (two experiments,
  // two contrasts), so they stay apart; so do checks that could not run.
  {
    const byId = new Map(claims.map((c) => [c.id, c]));
    const summaryPart = (c: Claim | undefined) => !!c && ABSTRACT_HEADING.test(c.section.trim());
    const keyOf = (f: Finding, c: Claim | undefined) => (c?.kind === "quantitative" && !f.rationale.startsWith(CHECK_FAILED) ? `${c.numbers.replace(/\s+/g, " ")}\u0000${f.status}\u0000${f.rationale}` : "");
    const inAbstract = new Map<string, { at: number; joined: Array<{ id: string; section: string }> }>();
    const merged: Finding[] = [];
    for (const f of findings) {
      const c = byId.get(f.claim_id);
      const key = keyOf(f, c);
      const host = key && !summaryPart(c) ? inAbstract.get(key) : undefined;
      if (host && !host.joined.some((j) => j.section === c!.section)) {
        host.joined.push({ id: f.claim_id, section: c!.section });
        const earlier = merged[host.at]!;
        merged[host.at] = { ...earlier, evidence: [...earlier.evidence, ...f.evidence.filter((e) => !earlier.evidence.includes(e))] };
        continue;
      }
      if (key && summaryPart(c) && !inAbstract.has(key)) inAbstract.set(key, { at: merged.length, joined: [] });
      merged.push(f);
    }
    for (const { at, joined } of inAbstract.values())
      if (joined.length) {
        const places = new Intl.ListFormat("en", { type: "conjunction" }).format(joined.map((j) => `“${j.section}” (${j.id})`));
        merged[at] = { ...merged[at]!, rationale: `${merged[at]!.rationale} The same numbers are printed again in ${places}, with the same check result.` };
      }
    findings = merged;
  }
  const checks = (c: Claim) => {
    const x = numberOf(c);
    return x?.kind === "eta_squared" ? `eta squared ${x.value} against F(${x.df1}, ${x.df2}) = ${x.f}` : c.numbers;
  };
  const claimText = new Map(claims.map((c) => [c.id, c.text]));
  // A table can hold dozens of numbers that agree: they share one line of the report. One that does not keeps its own row's name.
  const tables = tableClaims(paper);
  const tableClaim = new Map(claims.flatMap((c) => (c.kind === "quantitative" && tables.has(c.location) ? [[c.id, tables.get(c.location)!] as const] : [])));
  // Every number verdict names its number, so its status reads as "numbers agree/disagree" and not as a verdict on the sentence's conclusion.
  // A p printed as 0 that its statistic rounds to is not a disagreement, so it keeps the plain status.
  const zeroP = new Set(findings.filter(formatOnly).map((f) => f.claim_id));
  const checksOf = new Map(claims.flatMap((c) => (c.kind === "quantitative" && !zeroP.has(c.id) ? [[c.id, checks(c)] as const] : [])));
  const isNumber = new Set(claims.filter((c) => c.kind === "quantitative").map((c) => c.id));
  // Numbers whose check ran; a failed tool call is listed with the open items, not as recomputed.
  const failed = new Set(findings.filter((f) => f.rationale.startsWith(CHECK_FAILED)).map((f) => f.claim_id));
  const kinds = { test: 0, ratio: 0, percentage: 0, mean: 0, eta_squared: 0 };
  // Counted as the report lists them: a body copy joined to its abstract claim is not counted again.
  const reported = new Set(findings.map((f) => f.claim_id));
  for (const c of claims) {
    const x = c.kind === "quantitative" && !failed.has(c.id) && reported.has(c.id) ? numberOf(c) : undefined;
    if (x) kinds[x.kind]++;
  }
  const ids = (pred: (f: Finding) => boolean) => findings.filter(pred).map((f) => f.claim_id);
  const contradicted = findings.filter((f) => f.status === "contradicted");
  const record = findings.find((f) => f.claim_id === RECORD_ID);
  const decision = contradicted.filter((f) => isNumber.has(f.claim_id) && /changes significance/.test(f.rationale)).map((f) => f.claim_id);
  const other = contradicted.filter((f) => f.claim_id !== RECORD_ID && !(f.claim_id in CODE_CLAIMS) && !decision.includes(f.claim_id) && !zeroP.has(f.claim_id)).map((f) => f.claim_id);
  const codeContradicted = contradicted.filter((f) => f.claim_id in CODE_CLAIMS).map((f) => f.claim_id);
  const codeIds = findings.filter((f) => f.claim_id in CODE_CLAIMS).map((f) => f.claim_id);
  const oneTailed = findings.filter((f) => isNumber.has(f.claim_id) && f.status === "inconclusive" && f.rationale.includes(ONE_TAILED_FIT));
  const oneTailedFlips = oneTailed.filter((f) => /changes significance/.test(f.rationale)).map((f) => f.claim_id);
  const numberFindings = findings.filter((f) => isNumber.has(f.claim_id));
  const open = ids((f) => isNumber.has(f.claim_id) && (f.status === "inconclusive" || f.status === "unverifiable") && !(f.status === "inconclusive" && f.rationale.includes(ONE_TAILED_FIT)));
  const list = idList;
  const lead = [
    record?.headline ?? "",
    decision.length ? `${decision.length} reported ${decision.length === 1 ? "result changes" : "results change"} significance when recomputed (${list(decision)}).` : "",
    other.length ? `${other.length} ${decision.length ? "other " : ""}${other.length === 1 ? "item has" : "items have"} printed numbers that disagree with each other (${list(other)}).` : "",
    zeroP.size ? `${plural(zeroP.size, "p value")} ${zeroP.size === 1 ? "is" : "are"} printed as exactly 0, a reporting error, though the printed statistic allows a p that rounds to ${zeroP.size === 1 ? "it" : "them"} (${list([...zeroP])}).` : "",
    findings.find((f) => f.claim_id === REFERENCES_ID)?.headline ?? "",
    codeContradicted.length ? `The attached analysis code contradicts what the paper states (${list(codeContradicted)}).` : "",
    oneTailed.length
      ? `${plural(oneTailed.length, "reported p value")} ${oneTailed.length === 1 ? "fits" : "fit"} only a one-tailed test (${list(oneTailed.map((f) => f.claim_id))})${oneTailedFlips.length ? `; two-tailed, significance changes for ${list(oneTailedFlips)}` : ""}. Check whether ${oneTailed.length === 1 ? "it was" : "they were"} planned one-tailed.`
      : "",
  ].filter(Boolean);
  const numbersLine = !numberFindings.length
    ? ""
    : numberFindings.every((f) => f.status === "supported")
      ? "Every recomputed number matches what the paper reports."
      : contradicted.some((f) => isNumber.has(f.claim_id))
        ? ""
        : "No recomputed number contradicts what the paper reports.";
  const openLine = open.length ? `${plural(open.length, lead.length ? "other number" : "number")} could not be settled by the rules and ${open.length === 1 ? "is" : "are"} left to the reader (${list(open)}).` : "";
  const cov = coverage(paper, claims, findings);
  const oneSentence = allFailed(cov, failed.size);
  const found = numberFindings.length
    ? `it recomputed ${new Intl.ListFormat("en", { type: "conjunction" }).format([
        plural(kinds.test, "test result"),
        ...(kinds.ratio ? [plural(kinds.ratio, "ratio with its confidence interval", "ratios with their confidence intervals")] : []),
        plural(kinds.percentage, "percentage"),
        plural(kinds.mean, "mean"),
        ...(kinds.eta_squared ? [plural(kinds.eta_squared, "eta squared", "eta squared values")] : []),
      ])} found by pattern with this site's statistics tools${kinds.eta_squared ? " and the Effect Size MCP server on another site" : ""}${failed.size && !oneSentence ? ` (${plural(failed.size, "check")} could not run)` : ""}`
    : cov.total
      ? "it could not read the part of the paper whose numbers it found"
      : "it found no reported number by pattern";
  const printed = paper.doi ? null : findDoi(paperHeader(paper.sections));
  const recordLine = !paper.doi
    ? printed
      ? `The DOI ${doiPlace(paper)} (doi:${printed}) looks like another work's, such as a data repository or a commented paper, so no public record was looked up.`
      : `No DOI was printed ${doiPlace(paper)}, so no public record was looked up.`
    : record?.status === "unverifiable" && NOT_LOOKED_UP.test(record.rationale)
      ? "The DOI lookup on OpenAlex did not complete."
      : record?.status === "unverifiable" && /nor those of its first two lines/.test(record.rationale)
        ? "The DOI's record on OpenAlex has a title that is neither this paper's first line nor its first two lines, so it was not applied to this paper."
        : "";
  const summary = [
    ...lead,
    numbersLine,
    openLine,
    `This check ran without a model: ${found}${paper.doi && !NOT_LOOKED_UP.test(record?.rationale ?? "") ? ", and looked up the DOI on OpenAlex" : ""}.`,
    // The ids are in openLine above.
    coverageSentence(cov, "It", oneSentence ? { ids: "" } : undefined),
    recordLine,
    paper.code?.length
      ? codeIds.length
        ? `It compared the attached code (${codeNames(paper)}) with the paper for ${topics(codeIds)} and judged nothing else in it.`
        : `It looked in the attached code (${codeNames(paper)}) only for a one-sided test call or an outlier cutoff it could compare with the paper, and found none.`
      : "",
    `Claims that need reading, such as design, causal or ${codeIds.length ? "other " : ""}code claims and what the paper says about ${codeIds.includes("K1") ? "" : "test direction or "}corrections, were not judged; a live model can check them.`,
  ].filter(Boolean);
  return {
    toolCalls: [
      {
        id: id("publish"),
        name: "website_publish_report",
        arguments: {
          title: `Rule-based check: ${paper.title}`,
          summary: summary.join(" "),
          verdicts: findings.map((f) => ({
            claim_id: f.claim_id,
            claim: f.claim ?? CODE_CLAIMS[f.claim_id] ?? (f.status === "supported" ? tableClaim.get(f.claim_id) : undefined) ?? claimText.get(f.claim_id) ?? f.claim_id,
            ...(checksOf.has(f.claim_id) ? { checks: checksOf.get(f.claim_id)! } : {}),
            status: f.status,
            rationale: f.rationale,
            evidence: f.evidence.length ? f.evidence : [f.rationale],
          })),
        },
      },
    ],
  };
}
