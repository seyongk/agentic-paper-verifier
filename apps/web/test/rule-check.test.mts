// End-to-end: the no-key rule-based check on pasted papers, through the real runtime, site actions and coded tools.
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { CodedToolSandbox, type CodedToolExecutor, AgentRuntime, ScriptedRouter, loadSite, loadNetwork, resolveLimits, type RuntimeEvent } from "../../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS, parsePlainTextPaper, type PaperDocument } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../../../apps/web/src/demo/paper.ts";
import { createDemoPolicy } from "../../../apps/web/src/demo/script.ts";
import { RULE_MODEL } from "../../../apps/web/src/lib/providers.ts";
import { logRows, readingLabel } from "../../../apps/web/src/lib/trace.ts";
import { evidenceQuoteFound } from "../../../apps/web/src/lib/evidence.ts";

const ROOT = fileURLToPath(new URL("../../../apps", import.meta.url));
const files: Record<string, string> = {
  "http://localhost:5173/agent-manifest.json": `${ROOT}/web/public/agent-manifest.json`,
  "http://localhost:5173/paper_verifier.network.json": `${ROOT}/web/public/paper_verifier.network.json`,
  "http://localhost:5173/verifier-tools.js": `${ROOT}/web/public/verifier-tools.js`,
};
let openalex: Record<string, unknown> | null = null;
const openalexUrls: string[] = [];
const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url === "http://localhost:5173/links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  if (url.startsWith("https://api.openalex.org/")) {
    openalexUrls.push(url);
    return openalex ? new Response(JSON.stringify(openalex)) : new Response("{}", { status: 404 });
  }
  const f = files[url];
  if (!f) return new Response("not found", { status: 404 });
  return new Response(await readFile(f, "utf8"));
}) as typeof fetch;

const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    const Tool = mod[job.className.split(".").pop()!];
    return JSON.parse(JSON.stringify(new Tool().invoke(job.args)));
  },
};
const site = await loadSite("http://localhost:5173/", fakeFetch);

let failures = 0;
const expect = (cond: boolean, label: string) => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}`);
  if (!cond) failures++;
};

async function run(paper: PaperDocument, input = "Verify the key claims of this paper.", approve = true) {
  let report: any = null;
  const events: RuntimeEvent[] = [];
  const actions = createVerifierActions({ origin: "http://localhost:5173", getPaper: () => paper, onReport: (r) => (report = r), fetch: fakeFetch });
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const runtime = new AgentRuntime({
    pageOrigin: "http://localhost:5173",
    router: new ScriptedRouter(createDemoPolicy(() => paper), { model: RULE_MODEL, thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: approve, scope: "once" }) },
    limits: resolveLimits({}),
    actions,
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: site.manifest.allowed_peers ?? [],
    fetch: fakeFetch,
    codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
    onEvent: (e) => events.push(e),
  });
  const res = await runtime.run({ network, input });
  const verdicts: Record<string, string> = {};
  for (const v of report?.verdicts ?? []) verdicts[v.claim_id] = v.status;
  // Every passage the rules quote must be where they cite it: the page flags any that is not.
  for (const v of report?.verdicts ?? []) for (const ev of v.evidence) if (evidenceQuoteFound(ev, paper) === false) expect(false, `${v.claim_id} quotes its cited place (${ev.slice(0, 120)})`);
  if (process.env.SHOW) {
    console.log(res.answer);
    if (report) {
      console.log(report.title, "\n", report.summary);
      for (const v of report.verdicts) console.log(`  ${v.claim_id} ${v.status}: ${v.claim}\n     ${v.rationale}\n     ${v.evidence.join(" | ")}`);
    }
    for (const r of logRows(events, network)) console.log("   log:", r.title, "|", r.detail ?? "");
  }
  return { res, report, verdicts, events, network };
}

// 1. The sample paper's own text, pasted: the rules must find its planted errors without the script.
const sampleText = [DEMO_PAPER.title, `doi:${DEMO_PAPER.doi}`, ...DEMO_PAPER.sections.flatMap((s) => [s.heading, s.text])].join("\n");
const pastedSample = parsePlainTextPaper(sampleText);
console.log("== pasted sample:", pastedSample.sections.map((s) => s.heading).join(" / "), "| doi", pastedSample.doi);
expect(pastedSample.doi === DEMO_PAPER.doi, "DOI taken from the header");
{
  const { res, report, verdicts } = await run(pastedSample);
  expect(res.status === "completed", "sample: run completed");
  const v = Object.entries(verdicts).map(([k, s]) => `${k}:${s}`).join(" ");
  console.log("   verdicts:", v);
  const byText = (re: RegExp) => report.verdicts.find((x: any) => re.test(x.evidence[0] ?? ""));
  const t58 = byText(/t\(58\) = 2\.10/);
  expect(t58?.status === "inconclusive" && /fits the one-tailed p/.test(t58.rationale) && /check what the paper says/.test(t58.rationale), "sample: t(58)=2.10, p=.02 fits only one-tailed -> left to the reader");
  expect(byText(/F\(2, 116\) = 2\.91/)?.status === "contradicted" && /changes significance/.test(byText(/F\(2, 116\) = 2\.91/).rationale), "sample: F(2,116)=2.91, p<.05 contradicted with a decision error");
  expect(byText(/r\(58\) = .\.31/)?.status === "supported", "sample: r(58)=-.31, p=.016 supported");
  expect(byText(/20\.45/)?.status === "inconclusive", "sample: mean age 20.45 with n=30 is inconclusive (GRIM fails, whole numbers unknown)");
  expect(byText(/20\.30/)?.status === "supported", "sample: mean age 20.30 with n=30 possible");
  expect(byText(/41 \(73\.2%\)/)?.status === "contradicted", "sample: 41 of 60 = 73.2% contradicted");
  expect(report.verdicts.every((x: any) => x.claim_id === "R1" || x.evidence.some((e: string) => /^(check_p_value|check_percentage|grim_check)/.test(e))), "sample: every verdict is a recomputed number or the record");
  expect(/fits? only a one-tailed test \(C\d+(?:, C\d+)*\)/.test(report.summary) && /planned one-tailed/.test(report.summary), `sample: summary names the one-tailed fit (${report.summary.slice(0, 200)})`);
  expect(verdicts["R1"] === "unverifiable", "sample: DOI not in OpenAlex -> unverifiable");
  // The abstract and the results print F(2, 116) = 2.91 and r(58) = −.31 both: one verdict each, quoting both places.
  for (const re of [/F\(2, 116\) = 2\.91/, /r\(58\) = .\.31/]) {
    const hits = report.verdicts.filter((x: any) => x.evidence.some((e: string) => re.test(e)));
    expect(hits.length === 1 && hits[0].evidence.filter((e: string) => re.test(e) && /^[^:“]+: “/.test(e)).length === 2 && /printed again in “/.test(hits[0].rationale), `sample: ${re.source} printed twice is one verdict (${hits.length})`);
  }
  expect(/without a model/.test(report.summary) && report.title.startsWith("Rule-based check:"), "sample: report says it ran without a model");
  expect(/rule-based check/.test(res.answer), "sample: answer names the rule-based check");
}

// 2. A paper whose numbers are right, with a declared one-tailed test.
const clean = parsePlainTextPaper(`Effects of practice on recall
https://doi.org/10.1234/clean.5678.
Abstract
We tested recall after practice.
Methods
Hypotheses were directional, so the practice effect was tested one-tailed. Of 40 participants, 12/40 (30%) were men.
Results
Practice improved recall, t(28) = 2.20, p = .036. The interaction was significant, F(1, 48) = 4.50, p = .039.
Recall and sleep were related, r(98) = .25, p = .012. Group predicted completion, χ2(1, N = 100) = 3.84, p = .05.
The planned contrast was z = 1.96, p = .05. The practice test gave t(40) = 1.80, p = .04, one-tailed.
Ratings averaged M = 3.47, SD = 1.10, n = 15.
References
Smith, J. (2020). Old results, t(10) = 5.00, p = .50. https://doi.org/10.9999/ref.1
`);
openalex = { title: "Effects of practice on recall", publication_year: 2021, primary_location: { source: { display_name: "J. Test" } }, cited_by_count: 3, is_retracted: false, doi: "https://doi.org/10.1234/clean.5678" };
{
  console.log("== clean paper | doi", clean.doi);
  expect(clean.doi === "10.1234/clean.5678", "DOI trailing period removed");
  const { res, report, verdicts } = await run(clean);
  console.log("   verdicts:", Object.entries(verdicts).map(([k, s]) => `${k}:${s}`).join(" "));
  expect(res.status === "completed", "clean: run completed");
  const statuses = report.verdicts.filter((x: any) => x.claim_id !== "R1").map((x: any) => x.status);
  expect(!statuses.includes("contradicted"), "clean: nothing contradicted");
  expect(!report.verdicts.some((x: any) => /5\.00/.test(x.claim + x.evidence.join(""))), "clean: references skipped");
  const oneT = report.verdicts.find((x: any) => /t\(40\) = 1\.80/.test(x.evidence.join("")));
  expect(oneT?.status === "supported" && /one-tailed/.test(oneT.rationale), "clean: t(40)=1.80, p=.04, one-tailed (label right after it) -> supported");
  expect(verdicts["R1"] === "supported", "clean: OpenAlex record found, not retracted");
  // "supported" must be about what the lookup shows, not the paper's findings.
  expect(/^The paper's public record \(doi:10\.1234\/clean\.5678\) does not mark it retracted$/.test(report.verdicts.find((x: any) => x.claim_id === "R1")?.claim ?? ""), "clean: R1's claim is that the record does not mark the paper retracted");
  expect(openalexUrls.at(-1)?.includes("10.1234%2Fclean.5678") || openalexUrls.at(-1)?.includes("10.1234/clean.5678") || false, `clean: looked up the header DOI (${openalexUrls.at(-1)})`);
  expect(/Every recomputed number matches/.test(report.summary), "clean: summary says everything matches");
}

// 3. Nothing to check.
{
  const prose = parsePlainTextPaper("A theory of everything\nAbstract\nWe argue that things are connected.\nDiscussion\nThey are.");
  const { res, report } = await run(prose);
  expect(res.status === "completed" && report === null && /nothing to recompute/.test(res.answer), "prose: no report, answer says nothing to recompute");
}

// 4. A long Results section: parts are read in order and a result past the first part is found.
{
  const filler = "Participants completed the task in a quiet room and the session lasted about twenty minutes in total. ";
  const results = filler.repeat(118) + "The first test gave t(30) = 2.04, p = .050. " + filler.repeat(140) + "The late test gave t(20) = 3.00, p = .007.";
  const long = parsePlainTextPaper(`Long paper\nAbstract\nShort.\nResults\n${results}`);
  const { res, report, events } = await run(long);
  const reads = events.filter((e) => e.type === "tool.called" && e.tool === "website_read_paper_section").length;
  console.log("   results chars", results.length, "reads", reads, "verdicts", report?.verdicts?.length);
  expect(res.status === "completed" && reads >= 4, "long: section read in several parts");
  expect(report?.verdicts?.some((x: any) => /3\.00/.test(x.evidence.join("")) && x.status === "supported"), "long: result in a later part found and supported");
  expect(report?.verdicts?.some((x: any) => /2\.04/.test(x.evidence.join(""))), "long: result near the first part's end found");
}

// 5. Retracted record, and a critic question without a key.
openalex = { title: "Retracted", publication_year: 2019, is_retracted: true };
{
  const p = parsePlainTextPaper("Retracted\ndoi: 10.4321/retr.1\nResults\nIt worked, t(20) = 2.50, p = .021.");
  const { report, verdicts } = await run(p);
  expect(verdicts["R1"] === "contradicted" && /retracted/.test(report.summary), "retracted: R1 contradicted, summary leads with it");
  const critic = await run(p, "Ask the methods critic whether the study design supports the causal claim.");
  expect(critic.res.status === "completed" && /with a model\. For a paper of your own, add an API key, or take the shared free model/.test(critic.res.answer) && !critic.events.some((e) => e.type === "tool.called"), "critic question: answered without calling anything");
  const declined = await run(p, "Verify the key claims of this paper.", false);
  expect(declined.verdicts["R1"] === "unverifiable", "declined OpenAlex consent -> R1 unverifiable");
}

// 6. Corrections: in the sentence or anywhere in the paper the result is left to the reader; without one, or "uncorrected", it is an error.
{
  const own = await run(parsePlainTextPaper("Own\nResults\nThe first contrast held after Bonferroni correction, t(30) = 2.50, p = .054."));
  const v = own.report.verdicts.find((x: any) => /2\.50/.test(x.evidence[0]) && x.evidence.some((e: string) => e.startsWith("check_p_value")));
  expect(v?.status === "inconclusive" && /Its sentence has the words “Bonferroni”; check whether they describe a correction applied to this p\.$/.test(v.rationale), "corrected p in its own sentence: inconclusive");
  const other = await run(parsePlainTextPaper("Other\nResults\nThe first contrast held after Bonferroni correction, t(30) = 2.50, p = .054. The second was t(30) = 2.50, p = .054."));
  const second = other.report.verdicts.filter((x: any) => /“t\(30\)/.test(x.evidence[0]));
  expect(second.length === 2 && second.every((x: any) => x.status === "inconclusive" && /has the words “[^”]*Bonferroni[^”]*”/.test(x.rationale) && /check whether they describe a correction applied to this p\.$/.test(x.rationale)), "a correction mentioned in a sentence leaves its results to the reader");
  const later = await run(parsePlainTextPaper("Later\nResults\nThe first contrast held after Bonferroni correction, t(30) = 2.50, p = .054. The second was t(30) = 2.50, p = .054."));
  expect(later.report.verdicts.filter((x: any) => /“t\(30\)/.test(x.evidence[0]))[1]?.status === "inconclusive", "a correction mentioned anywhere in the paper leaves a larger p to the reader");
  const wide = await run(parsePlainTextPaper("Wide\nMethods\nAll p values were Bonferroni-corrected for multiple comparisons (Holm 1979).\nResults\nThe contrast was t(30) = 2.50, p = .054."));
  const w = wide.report.verdicts.find((x: any) => /2\.50/.test(x.evidence[0]));
  expect(w?.status === "inconclusive" && /The paper has the words “[^”]*Bonferroni[^”]*” \(Methods: “All p values were Bonferroni-corrected/.test(w.rationale) && w.evidence.some((e: string) => e.startsWith("Methods: “All p values")), "paper-wide correction statement: inconclusive, quotes it");
  expect(!/was corrected\b|were corrected\b/.test(w.rationale.replace(/check whether this p was corrected/, "")) , "the rationale never says the p was corrected");
  expect(!wide.report.verdicts.some((x: any) => /Bonferroni/.test(x.claim)), "the correction statement is not a claim of its own");
  const none = await run(parsePlainTextPaper("None\nResults\nThe contrast was t(30) = 2.50, p = .054. Uncorrected p values are reported."));
  expect(none.report.verdicts.find((x: any) => /2\.50/.test(x.evidence[0]))?.status === "contradicted", "no correction (uncorrected): contradicted");
  const smaller = await run(parsePlainTextPaper("Smaller\nMethods\nAll p values were Holm-adjusted.\nResults\nThe contrast was t(30) = 2.50, p = .002."));
  expect(smaller.report.verdicts.find((x: any) => /2\.50/.test(x.evidence[0]))?.status === "contradicted", "a reported p below the uncorrected one is still an error under a correction");
}

// 8. Rounding ties, e-notation, p = .000.
{
  const p = parsePlainTextPaper(`Ties
Results
Of the 40 participants, 23 (58%) agreed. Also 1/8 (12%) and 1/16 (6.2%) and 23/40 (57%) did so.
The effect was t(30) = 2.50, p = 1.8e-2. Another gave t(30) = 2.50, p = 2.0e-3. A third gave t(30) = 5.20, p = .000.
A fourth gave t(30) = 2.50, p = .000.`);
  const { report } = await run(p);
  const find = (re: RegExp) => report.verdicts.find((x: any) => re.test(x.evidence[0]));
  expect(find(/23 \(58%\)/)?.status === "supported" && find(/1\/8/)?.status === "supported" && find(/1\/16/)?.status === "supported" && find(/23\/40/)?.status === "supported", "percent ties round either way");
  expect(find(/1\.8e-2/)?.status === "supported", "p = 1.8e-2 fits t(30) = 2.50");
  expect(find(/2\.0e-3/)?.status === "contradicted", "p = 2.0e-3 does not fit t(30) = 2.50");
  const z = find(/5\.20, p = \.000/);
  expect(z?.status === "contradicted" && /cannot be exactly 0/.test(z.rationale) && /is consistent, allowing for rounding of the printed statistic, with \.000/.test(z.rationale) && /APA style writes p < \.001/.test(z.rationale), "p = .000: reporting error, value rounds");
  const z2 = find(/2\.50, p = \.000/);
  expect(z2?.status === "contradicted" && /changes significance/.test(z2.rationale) === false && /inconsistent/.test(z2.rationale), "p = .000 that is also wrong: explanation kept");
}

// 9. Direction wording: only a label printed right after the result decides; prose leaves it to the reader.
{
  const one = (r: any) => r.report.verdicts.find((x: any) => /1\.80/.test(x.evidence[0]));
  const onlyNumbers = (r: any) => r.report.verdicts.every((x: any) => x.claim_id === "R1" || x.evidence.some((e: string) => /^(check_p_value|check_percentage|grim_check)/.test(e)));
  for (const [label, text, want] of [
    ["directional prose", "Methods\nHypotheses were directional.\nResults\nPractice helped, t(40) = 1.80, p = .04.", "inconclusive"],
    ["paper says two-tailed", "Methods\nAll tests were two-tailed.\nResults\nPractice helped, t(40) = 1.80, p = .04.", "inconclusive"],
    ["paper says one-sided", "Methods\nThe practice test was one-sided.\nResults\nPractice helped, t(40) = 1.80, p = .04.", "inconclusive"],
    ["label before the result", "Results\nA planned 1-tailed test gave t(40) = 1.80, p = .04.", "inconclusive"],
    ["mixed statement", "Methods\nAll tests were two-tailed except the planned contrast, which was one-tailed.\nResults\nThe contrast gave t(40) = 1.80, p = .04.", "inconclusive"],
    ["(1-tailed) after the result", "Methods\nAll tests were two-tailed.\nResults\nA planned test gave t(40) = 1.80, p = .04 (1-tailed).", "supported"],
    ["(one-tail) after the result", "Results\nPractice helped, t(40) = 1.80, p = .04 (one-tail).", "supported"],
    [", one-tailed. after the result", "Results\nPractice helped, t(40) = 1.80, p = .04, one-tailed.", "supported"],
    ["[one-sided] after the result", "Results\nPractice helped, t(40) = 1.80, p = .04 [one-sided].", "supported"],
    ["(two-sided) after the result", "Results\nPractice helped, t(40) = 1.80, p = .04 (two-sided).", "contradicted"],
    ["(both one-tailed)", "Results\nPractice helped, t(40) = 1.80, p = .04 (both one-tailed).", "inconclusive"],
    ["(not one-tailed)", "Results\nPractice helped, t(40) = 1.80, p = .04 (not one-tailed).", "inconclusive"],
    [", one-tailed tests follow", "Results\nPractice helped, t(40) = 1.80, p = .04, one-tailed tests follow.", "inconclusive"],
    ["two-sided test named before", "Results\nThe two-sided test gave t(40) = 1.80, p = .04.", "inconclusive"],
  ] as const) {
    const r = await run(parsePlainTextPaper(`P\n${text}`));
    const v = one(r);
    const why = want === "inconclusive" ? /fits the one-tailed p \(0\.0\d+\), not the two-tailed p/.test(v?.rationale ?? "") && /check what the paper says/.test(v?.rationale ?? "") : want === "supported" ? /labels this result one-tailed/.test(v?.rationale ?? "") : /labels this result two-tailed/.test(v?.rationale ?? "");
    expect(v?.status === want && why && onlyNumbers(r), `${label}: ${want} (${v?.status}: ${v?.rationale})`);
  }
  const flip = await run(parsePlainTextPaper("P\nResults\nPractice helped, t(40) = 1.80, p = .04."));
  expect(/Two-tailed, this changes significance/.test(one(flip)?.rationale ?? "") && /two-tailed, significance changes for C1/.test(flip.report.summary), "a one-tailed fit that flips significance says so, in the verdict and the summary");
}

// 10. A DOI whose record has another title is not applied; a lookup that did not run is not claimed.
openalex = { title: "A completely different study of fish", publication_year: 2015, is_retracted: true };
{
  const p = parsePlainTextPaper("Sleep timing and memory consolidation\ndoi: 10.5678/sleep.1\nResults\nSleep helped, t(20) = 2.50, p = .021.");
  const { report, verdicts } = await run(p);
  const r1 = report.verdicts.find((x: any) => x.claim_id === "R1");
  expect(verdicts["R1"] === "unverifiable" && /nor those of its first two lines/.test(r1.rationale), "title mismatch: R1 unverifiable");
  expect(!/retracted/.test(report.summary) && /neither this paper's first line nor its first two lines, so it was not applied/.test(report.summary), "title mismatch: summary does not claim retraction");
  const declined = await run(p, "Verify the key claims of this paper.", false);
  expect(!/looked up the DOI/.test(declined.report.summary) && /did not complete/.test(declined.report.summary), `declined lookup: summary does not claim it (${declined.report.summary})`);
  const said = declined.report.verdicts.find((x: any) => x.claim_id === "R1")?.rationale;
  // Until 2026-12-27 the row repeated the whole question of the dialog, with the action's description for models.
  expect(said === "The public record was not looked up: the request to OpenAlex was declined.", `declined lookup: the row says so in a few words (${said})`);
}

// 11. The summary claims only what holds: a GRIM question is not "every number matches".
{
  const p = parsePlainTextPaper("Grim\nResults\nAge was M = 20.45, SD = 1.71, n = 30.");
  const { report, res } = await run(p);
  expect(!/Every recomputed number matches/.test(report.summary) && /No recomputed number contradicts/.test(report.summary) && /left to the reader \(C1\)/.test(report.summary), `GRIM question: summary honest (${report.summary})`);
  expect(/No DOI was printed before the first heading, so no public record was looked up/.test(report.summary), "no DOI: summary says the record was not looked up");
  expect(/^No recomputed number contradicts what the paper reports\. 1 number could not be settled/.test(report.summary), "no lead: the open count does not say 'other'");
  expect(/1 needs a reader's judgement \(C1\)/.test(res.answer), "answer counts the open item");
}

// 12. A 127,000-character section is read whole in one more step; the last result is found.
{
  const filler = "Participants completed the task in a quiet room and the session lasted about twenty minutes in total. ";
  const body = filler.repeat(1240) + "The last test gave t(20) = 3.00, p = .007.";
  const long = parsePlainTextPaper(`Very long\nAbstract\nShort.\nResults\n${body}`);
  const { report, events } = await run(long);
  const reads = events.filter((e: any) => e.type === "tool.called" && e.tool === "website_read_paper_section");
  const steps = new Set(reads.map((e: any) => (e.args?.offset === undefined ? "first" : "rest")));
  console.log("   body chars", body.length, "reads", reads.length);
  const rest = reads.filter((e: any) => e.args?.offset !== undefined).map((e: any) => e.args.offset);
  const lastFirst = reads.map((e: any) => e.args?.offset === undefined).lastIndexOf(true);
  expect(reads.length === long.sections.length + Math.ceil(body.length / 12000) - 1 && rest.join() === Array.from({ length: 10 }, (_, k) => (k + 1) * 12000).join() && lastFirst === long.sections.length - 1, `long: every part asked for once, after the first reads (${rest.join()})`);
  expect(report?.verdicts?.some((x: any) => /3\.00/.test(x.evidence[0]) && x.status === "supported"), "long: the result at the very end found");
}

// 13. More numbers than the cap: the answer and summary say how many and where the rest are.
{
  const many = Array.from({ length: 45 }, (_, i) => `Test ${i + 1} gave t(30) = 2.50, p = .018.`);
  const p = parsePlainTextPaper(`Many\nResults\n${many.slice(0, 38).join(" ")}\nDiscussion\n${many.slice(38).join(" ")}`);
  const { report, res } = await run(p);
  expect(/checked 40 of the 45 numbers I found; the other 5, in “Discussion”, were not checked/.test(res.answer), `cap: answer says 40 of 45 and where (${res.answer.slice(0, 260)})`);
  expect(/checked 40 of the 45 numbers it found; the other 5, in “Discussion”, were not checked/.test(report.summary), "cap: summary says so too");
}

// 14. The chips route as they say.
{
  const p = parsePlainTextPaper("Chips\nResults\nIt worked, t(20) = 2.50, p = .021.");
  const code = await run(p, "Does the analysis code match what the Methods section says?");
  expect(/no code attached/.test(code.res.answer) && !code.events.some((e) => e.type === "tool.called"), "code chip: says it needs a model and code");
  const pv = await run(p, "Are the reported p values consistent with the test statistics?");
  expect(pv.report !== null, "p-value chip: runs the check");
  const critic = await run(p, "Ask the methods critic whether the study design supports the causal claim.");
  expect(/with a model\. For a paper of your own, add an API key, or take the shared free model/.test(critic.res.answer) && !critic.events.some((e) => e.type === "tool.called"), "critic chip: critic text, nothing called");
}

// 15. Round-2 review: negated, conditional and cited statements; labels bound to their result; comment papers; header titles.
{
  const res = (t: string) => run(parsePlainTextPaper(t));
  const num = (r: any, re: RegExp) => r.report.verdicts.find((x: any) => re.test(x.evidence[0]));
  for (const [label, methods] of [
    ["conditional correction", "Had we applied a Bonferroni correction, the effect would not survive."],
  ]) {
    const r = await res(`P\nMethods\n${methods}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    const v = num(r, /2\.50/);
    expect(v?.status === "inconclusive" && v.rationale.includes(`(Methods: “${methods}”)`) && /check whether they describe a correction applied to this p\.$/.test(v.rationale), `${label}: the mention is quoted and the reader decides (${v?.rationale})`);
  }
  for (const [label, methods] of [
    ["Holm citation", "Holm and Larsen (2018) reported similar gains in older adults."],
    ["uncorrected", "Uncorrected p values are reported."],
  ]) {
    const r = await res(`P\nMethods\n${methods}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    expect(num(r, /2\.50/)?.status === "contradicted" && /changes significance/.test(num(r, /2\.50/).rationale), `${label}: not a correction, decision error kept`);
    expect(!/Every recomputed|No recomputed number contradicts/.test(r.report.summary), `${label}: summary leads with the error`);
  }
  for (const [label, methods] of [
    ["negated one-tailed", "One-tailed tests were not used in this study."],
    ["counterfactual one-tailed", "Had we used one-tailed tests, the second effect would also have reached significance."],
    ["cited one-tailed", "The original study used one-tailed tests."],
    ["cited with year", "Smith (2018) used one-tailed tests."],
  ]) {
    const r = await res(`P\nMethods\n${methods}\nResults\nThe effect was reliable, t(28) = 2.20, p = .018.`);
    const v = num(r, /“t\(28\)/);
    expect(v?.status === "inconclusive" && !r.report.verdicts.some((x: any) => x.claim_id !== v.claim_id && /one-tailed/.test(x.claim)), `${label}: no statement taken, result left to reader (${v?.status})`);
  }
  const cited = await res("P\nMethods\nFollowing Smith et al. (2018), we used one-tailed tests.\nResults\nThe effect was reliable, t(28) = 2.20, p = .018.");
  expect(num(cited, /“t\(28\)/)?.status === "inconclusive", "own statement after a citation clause: still left to the reader");
  const leak = await res("P\nResults\nH1 held, t(28) = 2.20, p = .018 (one-tailed), but H2 did not, t(28) = 1.20, p = .12.");
  expect(num(leak, /“t\(28\) = 2\.20/)?.status === "supported" && num(leak, /“t\(28\) = 1\.20/)?.status !== "supported", "a label binds to the nearest result only");
  const corrLeak = await res("P\nResults\nH1 held after Bonferroni correction, t(30) = 2.50, p = .054, and H2 was t(30) = 2.50, p = .054.");
  expect(corrLeak.report.verdicts.filter((x: any) => /“t\(30\)/.test(x.evidence[0])).every((x: any) => x.status === "inconclusive"), "a correction in the sentence leaves both results to the reader");
  const etol = await res("P\nMethods\nAll tests were one-tailed.\nResults\nMemory improved, t(100) = 4.40, p = 1.5e-5.");
  expect(num(etol, /4\.40/)?.status === "contradicted", "e-notation tolerance: 1.5e-5 fits neither tail");
}
openalex = { title: "Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance", publication_year: 2010, is_retracted: true };
{
  const comment = parsePlainTextPaper("Comment on “Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance”\nCarney, D. R., Cuddy, A. J. C., & Yap, A. J. (2010). Psychological Science, 21, 1363–1368.\nhttps://doi.org/10.1177/0956797610383437\nResults\nThe reanalysis gave t(40) = 1.10, p = .278.");
  const c = await run(comment);
  expect(c.verdicts["R1"] === "unverifiable" && !/retracted/.test(c.report.summary) && /neither this paper's first line nor its first two lines, so it was not applied/.test(c.report.summary), `comment: a commented work's DOI under the title is looked up but not applied (${comment.doi})`);
  const journal = await run(parsePlainTextPaper("Psychological Science\nComment on “Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance”\nhttps://doi.org/10.1177/0956797610383437\nResults\nThe reanalysis gave t(40) = 1.10, p = .278."));
  expect(journal.verdicts["R1"] !== "contradicted" && !/retracted/.test(journal.report.summary), `comment on the second line under a journal name: not applied (${journal.verdicts["R1"]})`);
  const titled = parsePlainTextPaper("Comment on “Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance”\nA. Author and B. Author\n\nhttps://doi.org/10.1177/0956797616000001\nResults\nThe reanalysis gave t(40) = 1.10, p = .278.");
  const { report, verdicts } = await run(titled);
  expect(verdicts["R1"] === "unverifiable" && !/retracted/.test(report.summary) && /neither this paper's first line nor its first two lines, so it was not applied/.test(report.summary), "comment: the discussed work's record is not applied");
  expect(parsePlainTextPaper("Paper\nORIGINAL ARTICLE https://doi.org/10.1002/ejsp.2345\nResults\nx").doi === "10.1002/ejsp.2345", "ORIGINAL ARTICLE label keeps the DOI");
}
openalex = { title: "Breath training and memory", publication_year: 2020, is_retracted: true };
{
  const journal = parsePlainTextPaper("Journal of Experimental Psychology: General\nBreath training and memory\nhttps://doi.org/10.1037/xge0000123\nResults\nMemory improved, t(40) = 2.10, p = .042.");
  const { verdicts, report } = await run(journal);
  expect(verdicts["R1"] === "unverifiable" && !/retracted/.test(report.summary), "journal name on the first line: the record is not applied (line 1 is not its title)");
}

// 16. DOI wording: a printed DOI the rule did not use is named; a reply keeps its own DOI and record.
{
  const repo = await run(parsePlainTextPaper("Sleep and memory\nData: https://doi.org/10.17605/OSF.IO/ABCDE\nResults\nSleep helped, t(20) = 2.50, p = .021."));
  expect(/The DOI before the first heading \(doi:10\.17605\/OSF\.IO\/ABCDE\) looks like another work's/.test(repo.report.summary) && !repo.verdicts["R1"], `a skipped DOI is named, not denied (${repo.report.summary})`);
  openalex = { title: "Reply to Smith et al.: Sleep still helps memory", publication_year: 2021, is_retracted: false };
  const reply = await run(parsePlainTextPaper("Reply to Smith et al.: Sleep still helps memory\nhttps://doi.org/10.1111/reply.1\nResults\nSleep helped, t(20) = 2.50, p = .021."));
  expect(reply.verdicts["R1"] === "supported", "a reply's own DOI is looked up and its matching record applied");
  openalex = { title: "Amygdala response to fearful faces", publication_year: 2019, is_retracted: true };
  const oneLine = await run(parsePlainTextPaper("Amygdala response to fearful faces https://doi.org/10.1111/amyg.1\nResults\nIt held, t(20) = 2.50, p = .021."));
  expect(oneLine.verdicts["R1"] === "contradicted" && /retracted/.test(oneLine.report.summary), "a one-line title with 'response to' keeps its DOI and record");
  openalex = { title: "Gut bacteria and mood", publication_year: 2018, is_retracted: true };
  const later = await run(parsePlainTextPaper("Sleep and memory\nA. Author\n\nCited work: Gut bacteria and mood\nhttps://doi.org/10.1111/gut.1\nResults\nIt held, t(20) = 2.50, p = .021."));
  expect(later.verdicts["R1"] === "unverifiable" && !/retracted/.test(later.report.summary), "a title on a later header line is not this paper's");
}

// 17. Round 5: a number after a label, wording that is not multiple-comparison correction, sphericity, title lines, DOI place.
{
  const res = (x: string) => run(parsePlainTextPaper(x));
  const first = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  for (const text of ["Recall improved, t(28) = 2.20, p = .018 (two-tailed .036).", "Recall improved, t(28) = 2.20, p = .018, two-tailed .036."]) {
    const r = await res(`P\nResults\n${text}`);
    expect(first(r)?.status === "inconclusive", `a label followed by a number is another p's: ${text} (${first(r)?.status})`);
  }
  for (const methods of ["Outliers were down-weighted with Tukey's biweight method.", "We report covariate-adjusted p values from ANCOVA.", "Benjamini's approach to replicability motivates our design."]) {
    const r = await res(`P\nMethods\n${methods}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    expect(first(r)?.status === "contradicted" && !/correcting p values/.test(first(r)?.rationale ?? ""), `not multiple-comparison wording: ${methods.slice(0, 40)} (${first(r)?.status})`);
  }
  const gg = await res("P\nMethods\nGreenhouse–Geisser corrected p values are reported for within-subject effects.\nResults\nThe session effect was F(2, 56) = 3.50, p = .061.");
  expect(first(gg)?.status === "inconclusive" && /sphericity correction/.test(first(gg).rationale) && /Methods: “Greenhouse–Geisser corrected/.test(first(gg).rationale), `sphericity wording leaves a larger F-test p to the reader (${first(gg)?.rationale})`);
  const ggT = await res("P\nMethods\nGreenhouse–Geisser corrected p values are reported for within-subject effects.\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.");
  expect(first(ggT)?.status === "contradicted", "sphericity wording does not touch a t test");
  openalex = { title: "Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance", publication_year: 2010, is_retracted: true };
  const revisit = await res("Is power posing real?\nRevisiting “Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance”\nhttps://doi.org/10.1177/0956797610383437\nResults\nThe reanalysis gave t(40) = 1.10, p = .278.");
  expect(revisit.verdicts["R1"] === "unverifiable" && !/retracted/.test(revisit.report.summary) && /nor those of its first two lines/.test(revisit.report.verdicts.find((x: any) => x.claim_id === "R1").rationale), "a second line quoting another title does not apply its record");
  const oneLineRevisit = await res("Is power posing real? Revisiting “Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance” https://doi.org/10.1177/0956797610383437\nResults\nThe reanalysis gave t(40) = 1.10, p = .278.");
  expect(oneLineRevisit.verdicts["R1"] === "unverifiable", "a one-line title quoting another title does not apply its record");
  openalex = { title: "Correcting misinformation in older adults", publication_year: 2021, is_retracted: false };
  const running = await res("Correcting misinformation in older adults\nRunning head: MISINFORMATION CORRECTION\nhttps://doi.org/10.1037/pag0000999\nResults\nRecall improved, t(40) = 2.10, p = .042.");
  expect(running.verdicts["R1"] === "supported", "a running head does not stop a matching record");
  openalex = { title: "Saccadic adaptation and error <i>correction</i>", publication_year: 2021, is_retracted: true };
  const sacc = await res("Saccadic adaptation and error correction https://doi.org/10.1167/jov.21.5.1\nResults\nIt held, t(40) = 2.10, p = .042.");
  expect(sacc.verdicts["R1"] === "contradicted", "a one-line title with its DOI and an <i> tag in the record still matches");
  const front = "Sleep and memory\nA. Author\n" + "We studied sleep in a long unheaded abstract. ".repeat(60) + "\nData and materials: https://doi.org/10.17605/OSF.IO/ABCDE\nIntroduction\nText.\nResults\nRecall improved, t(40) = 2.10, p = .042.";
  const d1 = await res(front);
  expect(/The DOI before the first heading \(doi:10\.17605\/OSF\.IO\/ABCDE\)/.test(d1.report.summary), "a DOI after 2,000 characters of front matter is named");
  const d2 = await res("Sleep and memory\n" + "We studied sleep in a long paste with no headings at all. ".repeat(40) + " https://doi.org/10.1111/late.1 Recall improved, t(40) = 2.10, p = .042.");
  expect(/No DOI was printed in the first 2,000 characters \(the paste has no headings\)/.test(d2.report.summary), `a paste with no headings says where it looked (${d2.report.summary.slice(-260)})`);
}

// 18. Round 6: a question made of the target's words; disclosed post hoc procedures; a title broken over two lines.
{
  const res = (x: string) => run(parsePlainTextPaper(x));
  const first = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  openalex = { title: "Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance", publication_year: 2010, is_retracted: true };
  const question = await res("Do brief nonverbal displays affect neuroendocrine levels?\nA. Critic\nhttps://doi.org/10.1177/0956797610383437\nAbstract\nWe question the claim.\nResults\nThe reanalysis gave t(40) = 1.10, p = .278.");
  expect(question.verdicts["R1"] === "unverifiable" && !/retracted/.test(question.report.summary), "a question made of the target's words does not take its record");
  const target = parsePlainTextPaper("Do brief nonverbal displays affect neuroendocrine levels?\nA. Critic\nTarget article: https://doi.org/10.1177/0956797610383437\nAbstract\nx");
  expect(target.doi === undefined, "'Target article:' before a DOI skips it");
  openalex = { title: "Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance", publication_year: 2010, is_retracted: false };
  const broken = await res("Power posing: Brief nonverbal displays affect\nneuroendocrine levels and risk tolerance\nhttps://doi.org/10.1177/0956797610383437\nResults\nIt held, t(40) = 2.10, p = .042.");
  const r1 = broken.report.verdicts.find((x: any) => x.claim_id === "R1");
  expect(r1?.status === "supported" && /its title is this paper's first two lines/.test(r1.rationale), `a title broken over two lines: supported, 'first two lines' (${r1?.rationale})`);
  const whole = await res("Power posing: Brief nonverbal displays affect neuroendocrine levels and risk tolerance\nhttps://doi.org/10.1177/0956797610383437\nResults\nIt held, t(40) = 2.10, p = .042.");
  expect(/its title is this paper's first line/.test(whole.report.verdicts.find((x: any) => x.claim_id === "R1")?.rationale ?? ""), "the whole title on line 1: 'is'");
  for (const [methods, result] of [
    ["Holm's method was applied to the six contrasts.", "The contrast was reliable, t(30) = 2.50, p = .054."],
    ["P values were corrected for the number of tests performed.", "The contrast was reliable, t(30) = 2.50, p = .054."],
    ["P values were adjusted for multiplicity.", "The contrast was reliable, t(30) = 2.50, p = .054."],
    ["Post hoc comparisons used Tukey's HSD.", "Group A scored higher than group C, t(57) = 2.50, p = .040."],
    ["Each dose was compared with placebo using Dunnett's test.", "The dose effect was t(57) = 2.50, p = .040."],
    ["Post hoc contrasts used Scheffé's method.", "The contrast was t(76) = 2.50, p = .090."],
    ["Pairwise tests used the Games–Howell procedure.", "The contrast was t(76) = 2.50, p = .090."],
  ]) {
    const r = await res(`P\nMethods\n${methods}\nResults\n${result}`);
    expect(first(r)?.status === "inconclusive" && first(r).rationale.includes(`(Methods: “${methods}”)`), `disclosed procedure leaves the p to the reader: ${methods.slice(0, 45)} (${first(r)?.status})`);
  }
}

// 19. Round 7: a record whose title extends the first line; wording about covariates or authors.
{
  const res = (x: string) => run(parsePlainTextPaper(x));
  const first = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  openalex = { title: "Mindfulness and memory: A meta-analysis", publication_year: 2020, is_retracted: true };
  const p1 = await res("Mindfulness and memory\nWe tested 40 adults. A prior meta-analysis found small effects (Smith, 2019; https://doi.org/10.1037/bul0000999). Recall improved, t(38) = 2.10, p = .042.");
  const p2 = await res("Mindfulness and memory\nA. Author\nExtends https://doi.org/10.1037/bul0000999\nAbstract\nWe tested 40 adults.\nResults\nRecall improved, t(38) = 2.10, p = .042.");
  expect([p1, p2].every((r) => r.verdicts["R1"] !== "contradicted" && !/retracted/.test(r.report.summary)), "a record whose title extends the first line is not applied");
  const p3 = await res("Mindfulness and memory:\nA meta-analysis\nhttps://doi.org/10.1037/bul0000999\nResults\nRecall improved, t(38) = 2.10, p = .042.");
  expect(p3.verdicts["R1"] === "contradicted", "the same title broken over two lines is applied");
  openalex = { title: "Sleep & memory in adolescents", publication_year: 2020, is_retracted: false };
  const amp = await res("Sleep and memory in adolescents\nhttps://doi.org/10.1111/amp.1\nResults\nRecall improved, t(38) = 2.10, p = .042.");
  expect(amp.verdicts["R1"] === "supported", "'&' and 'and' are the same word");
  for (const sentence of ["Dunnett and Kiefer (2015) found similar effects.", "We used the Holm and Larsen sequential priming task.", "Outliers were down-weighted with Tukey's biweight method."]) {
    const r = await res(`P\nIntroduction\n${sentence}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    expect(first(r)?.status === "contradicted", `a surname is not correction wording: ${sentence.slice(0, 50)} (${first(r)?.status})`);
  }
  // A quote never stops just before words that make it something else: covariate, continuity and repeated-measures wording is no correction.
  for (const sentence of ["We controlled for the number of comparisons participants made per day.", "Holm (2015) adjusted scores for age, and so do we.", "P values were adjusted for number of children and age.", "Cells were controlled for multiplicity of infection.", "Models accounted for multiple tests per participant.", "Models were adjusted for multiple confounders.", "Analyses controlled for multiple sclerosis subtype.", "P values were adjusted for age and sex.", "We report BMI-adjusted p values.", "For 2 x 2 tables we report continuity-corrected p values."]) {
    const r = await res(`P\nMethods\n${sentence}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    expect(first(r)?.status === "contradicted", `not a correction, in context: ${sentence.slice(0, 50)} (${first(r)?.status}: ${first(r)?.rationale?.slice(-120)})`);
  }
  // Words that can describe a correction leave a larger p to the reader; the rationale quotes them whole and asserts nothing more.
  for (const sentence of ["Familywise error inflation is a known problem in this literature.", "We corrected for the number of comparisons.", "P values were adjusted for multiplicity of testing.", "Analyses accounted for the number of tests performed.", "All p values were Bonferroni-corrected for multiple comparisons (Holm 1979)."]) {
    const r = await res(`P\nMethods\n${sentence}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    const v = first(r);
    expect(v?.status === "inconclusive" && /The paper has the words “[^”]+” \(Methods: “/.test(v.rationale) && /check whether they describe a correction applied to this p\.$/.test(v.rationale), `quoted words, nothing asserted: ${sentence.slice(0, 50)} (${v?.status})`);
  }
  for (const sentence of ["Alpha was adjusted for the number of tests.", "Holm-adjusted p values are reported.", "Pairwise contrasts used Dunnett's procedure.", "Significance levels were Bonferroni-corrected for multiple comparisons."]) {
    const r = await res(`P\nMethods\n${sentence}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    expect(first(r)?.status === "inconclusive", `correction wording kept: ${sentence} (${first(r)?.status})`);
  }
}

// A paper that says it made no correction: that sentence was quoted with "check whether they describe one", as if it were a sign of one.
{
  const res = (x: string) => run(parsePlainTextPaper(x));
  const first = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  const paper = (methods: string, result = "The contrast was reliable, t(30) = 2.50, p = .054.") => `P\nMethods\n${methods}\nResults\n${result}`;
  const ASKS = /\)\. If they mean that this result was not corrected, a correction does not explain the difference\.$/;
  for (const sentence of [
    "No adjustment for multiple comparisons was applied, so P values for secondary endpoints are descriptive.",
    "Due to the exploratory nature of the study, no formal adjustment for multiple comparisons was applied.",
    "P values were not adjusted for multiple comparisons.",
    "P values have not been corrected for multiple comparisons.",
    "We didn’t correct for multiple testing.",
    "We did not apply any correction for multiple testing.",
    "Because the contrasts were planned, no Bonferroni correction was applied.",
    // Only some results, or none: the rule cannot tell, so the verdict stays with the reader.
    "For secondary outcomes, no adjustment for multiple comparisons was made.",
    "P values were not adjusted for multiple comparisons unless stated.",
  ]) {
    const v = first(await res(paper(sentence)));
    expect(v?.status === "inconclusive" && ASKS.test(v.rationale) && v.rationale.includes(`(Methods: “${sentence}”)`), `a denial is quoted as one: ${sentence.slice(0, 60)} (${v?.status}: ${v?.rationale.slice(-120)})`);
  }
  const ratio = first(await res(paper("No formal adjustment for multiple comparisons was applied.", "Age predicted the outcome (OR 1.092, 95% CI 0.995–1.199, p = 0.0006).")));
  expect(ratio?.status === "inconclusive" && ASKS.test(ratio.rationale), `and for a ratio (${ratio?.status}: ${ratio?.rationale})`);
  const own = first(await res("P\nResults\nWe made no correction for multiple comparisons, and the contrast was reliable, t(30) = 2.50, p = .054."));
  expect(own?.rationale.includes("Its sentence has the words “no correction for multiple comparisons”. If they mean"), `the "no" is quoted too (${own?.rationale})`);
  for (const sentence of ["No group differed when corrected for multiple comparisons.", "P values were not only corrected for multiple comparisons."]) {
    const v = first(await res(paper(sentence)));
    expect(v?.status === "inconclusive" && /; check whether they describe a correction applied to this p\.$/.test(v.rationale), `a "no" elsewhere in the sentence is no denial: ${sentence} (${v?.rationale.slice(-120)})`);
  }
  for (const methods of ["No adjustment for multiple comparisons was made. Post hoc tests used the Holm method.", "No adjustment for multiple comparisons was made.\nDiscussion\nPost hoc tests used the Holm method."]) {
    const both = first(await res(paper(methods)));
    expect(both?.status === "inconclusive" && /“Holm method” \((?:Methods|Discussion): “Post hoc tests used the Holm method\.”\); check whether/.test(both.rationale), `the correction named elsewhere is the one quoted (${both?.rationale})`);
  }
}

// 20. Round 10: neuroimaging corrections; the rationale asks and never asserts.
{
  const res = (x: string) => run(parsePlainTextPaper(x));
  const first = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  for (const methods of ["We report FWE-corrected p values.", "Peaks survived whole-brain FWE correction.", "Results are cluster-corrected.", "We used small volume corrected p values.", "Permutation-corrected p values are reported.", "Clusters were TFCE-corrected."]) {
    const r = await res(`fMRI\nMethods\n${methods}\nResults\nThe amygdala peak was reliable, t(23) = 4.50, p = .030.`);
    expect(first(r)?.status === "inconclusive", `neuroimaging correction leaves the p to the reader: ${methods} (${first(r)?.status})`);
  }
  const own = await res("fMRI\nResults\nThe amygdala peak was reliable, t(23) = 4.50, p = .030, pFWE.");
  expect(first(own)?.status === "inconclusive" && /Its sentence has the words “pFWE”/.test(first(own).rationale), "pFWE in the result's sentence");
  for (const methods of ["Outliers were removed with Tukey's method (values beyond 1.5 IQR).", "Speeches by FDR were coded for optimism.", "Models controlled for the number of tests, age and sex."]) {
    const r = await res(`Study\nMethods\n${methods}\nResults\nThe contrast was reliable, t(30) = 2.50, p = .054.`);
    const v = first(r);
    expect(v?.status === "contradicted" || (v?.status === "inconclusive" && /check whether they describe a correction applied to this p\.$/.test(v.rationale) && !/can describe|describes? a correction\b(?! applied)/.test(v.rationale)), `a stray match asks, never asserts: ${methods.slice(0, 40)} (${v?.status})`);
  }
}

// 21. Round 22, from real papers and their review: numbered list lines stay text, so their correction words are still found;
// a table caption in the body is not a heading; tables after the references are read.
{
  const head = "Effects of practice on Stroop interference\nA. Author, B. Author\nhttps://doi.org/10.1234/abcd.5678\n\nAbstract\nWe tested whether practice reduces Stroop interference.\n";
  openalex = { title: "Effects of practice on Stroop interference", publication_year: 2022, is_retracted: false };
  const c1 = (r: any) => r.report.verdicts.find((x: any) => x.claim_id === "C1");
  const list = await run(parsePlainTextPaper(head + "\n2. Method\n2.4 Statistical analysis\nWe ran the following analyses:\n1. Paired t tests between the three conditions, with Bonferroni correction\nfor the three comparisons.\n2. Correlations between interference and practice time.\n\n3. Results\nInterference was smaller after practice, t(29) = 2.10, p = .13.\n"));
  expect(c1(list)?.status === "inconclusive" && /The paper has the words “Bonferroni”/.test(c1(list).rationale), `correction words in a numbered list line are found (${c1(list)?.status})`);
  const fig = await run(parsePlainTextPaper(head + "\nResults\nMean response times are shown in Fig.\n2. All post hoc tests used the Bonferroni correction and showed that\nthe congruent condition was faster than the neutral condition,\nt(29) = 2.10, p = .13.\n\nDiscussion\nPractice helps.\n"));
  expect(c1(fig)?.status === "inconclusive" && c1(fig).evidence[0].startsWith("Results:"), `a wrapped line starting "2." stays in its paragraph (${c1(fig)?.status}, ${c1(fig)?.evidence[0]})`);
  const body = await run(parsePlainTextPaper(head + "\nResults\nTable 1 Means by condition.\nCongruent\t512\nIncongruent\t580\nThe groups differed, t(29) = 2.10, p = .045.\n"));
  expect(c1(body)?.status === "supported" && c1(body).evidence[0].startsWith("Results:"), `text after a body table caption is cited under Results (${c1(body)?.evidence[0]})`);
  const manuscript = await run(parsePlainTextPaper(head + "\nMethod\nParticipants completed three Stroop blocks.\n\nResults\nInterference was smaller after practice than before, t(29) = 2.10, p = .13 (see Table 1).\n\nDiscussion\nPractice may reduce interference.\n\nReferences\nStroop, J. R. (1935). Studies of interference in serial verbal reactions. Journal of Experimental Psychology, 18, 643-662.\n\nTable 1\nPairwise comparisons of interference between blocks\nBlock 1 vs. Block 2: t(29) = 2.10, p = .13\nBlock 1 vs. Block 3: t(29) = 3.40, p = .006\nBlock 2 vs. Block 3: t(29) = 1.20, p = .48\nNote. p values are Bonferroni-corrected for three comparisons.\n"));
  const ms = manuscript.report.verdicts.filter((x: any) => /^C/.test(x.claim_id));
  // A table row may be a different comparison from a text sentence with the same numbers: both stay.
  expect(ms.length === 4 && ms.every((x: any) => x.status === "inconclusive") && ms.slice(1).every((x: any) => x.evidence[0].startsWith("Table 1:")), `a table after the references is read and its note quoted (${ms.map((x: any) => x.status).join(",")})`);
}

// 22. Round 25: attached analysis code. The rules say what they compared in it; read_code_file returns a long file in parts of whole lines.
{
  const head = "Effects of practice on Stroop interference\nA. Author\nhttps://doi.org/10.1234/abcd.5678\n\nResults\nInterference was smaller after practice, t(29) = 2.10, p = .045.\n";
  openalex = { title: "Effects of practice on Stroop interference", publication_year: 2022, is_retracted: false };
  const withCode: PaperDocument = { ...parsePlainTextPaper(head), code: [{ path: "analysis.py", language: "python", content: "import scipy.stats as st\nprint(st.ttest_rel(a, b))" }] };
  const checked = await run(withCode);
  expect(/The rules looked in “analysis\.py” only for a one-sided test call or an outlier cutoff they could compare with the paper, and found none\./.test(checked.res.answer), `the answer names the attached file and what was looked for (${checked.res.answer.slice(-200)})`);
  expect(/It looked in the attached code \(“analysis\.py”\) only for a one-sided test call or an outlier cutoff it could compare with the paper, and found none\./.test(checked.report?.summary ?? ""), "the summary names the attached file and what was looked for");
  const two = await run({ ...withCode, code: [...withCode.code!, { path: "models.R", language: "r", content: "lm(y ~ x)" }] });
  expect(/looked in “analysis\.py” and “models\.R” only/.test(two.res.answer) && /\(“analysis\.py” and “models\.R”\) only for/.test(two.report?.summary ?? ""), "two attached files are listed with “and”");
  const asked = await run(withCode, "Does the analysis code match the Methods?");
  expect(/add an API key, or take the shared free model, under “Use your own model” to have it read “analysis\.py”/.test(asked.res.answer), `a code question names the attached file (${asked.res.answer.slice(0, 120)})`);
  const bare = await run({ ...parsePlainTextPaper("A note\n\nResults\nIt worked."), code: withCode.code! });
  expect(/to have a live model read the paper and “analysis\.py”\./.test(bare.res.answer), `nothing to recompute: the answer still names the attached file (${bare.res.answer.slice(-90)})`);
  const none = await run(parsePlainTextPaper(head), "Does the analysis code match the Methods?");
  expect(/this paper has no code attached/.test(none.res.answer) && !/looked in|attached code/.test((await run(parsePlainTextPaper(head))).res.answer), "without code: no attached-file wording");

  const lines = Array.from({ length: 2000 }, (_, i) => `x_${i + 1} = compute(${i + 1})  # step ${i + 1}`);
  const paper: PaperDocument = { ...parsePlainTextPaper(head), code: [{ path: "long.py", language: "python", content: lines.join("\n") }, { path: "wide.py", language: "python", content: `a = 1\n${"y".repeat(20000)}\nb = 2` }, { path: "short.py", language: "python", content: "a = 1\nb = 2" }] };
  const read = createVerifierActions({ origin: "http://localhost:5173", getPaper: () => paper, onReport: () => {}, fetch: fakeFetch }).find((a) => a.name === "read_code_file")!;
  const call = async (args: Record<string, unknown>) => (await read.handler(args as any, {} as any)) as any;
  const short = await call({ path: "short.py" });
  expect(JSON.stringify(short.data) === JSON.stringify({ path: "short.py", language: "python", content: "  1  a = 1\n  2  b = 2" }), "a short file comes whole, without part fields");
  const seen: number[] = [];
  let part = await call({ path: "long.py" });
  let parts = 0;
  while (part.outcome === "succeeded" && parts < 20) {
    parts++;
    const nums = String(part.data.content).split("\n").map((r) => Number(r.trim().split(/\s+/)[0]));
    expect(part.data.content.length <= 16000 && nums[0] === part.data.first_line && nums.at(-1) === part.data.last_line && part.data.total_lines === 2000, `part ${parts}: lines ${part.data.first_line}-${part.data.last_line}, ${part.data.content.length} chars`);
    seen.push(...nums);
    if (!part.data.next_line) break;
    part = await call({ path: "long.py", from_line: part.data.next_line });
  }
  expect(parts > 1 && seen.length === 2000 && seen.every((n, i) => n === i + 1), `a long file comes in ${parts} parts that hold every line once`);
  // The first part names every part's start, so the rest can be asked for in one model step.
  const first = await call({ path: "long.py" });
  const starts: number[] = first.data.part_starts;
  const atOnce = await Promise.all(starts.map((n) => call({ path: "long.py", from_line: n })));
  const joined = atOnce.map((r) => r.data.content).join("\n").split("\n").map((r: string) => Number(r.trim().split(/\s+/)[0]));
  expect(starts.length === parts && starts[0] === 1 && atOnce.every((r) => JSON.stringify(r.data.part_starts) === JSON.stringify(starts)) && joined.length === 2000 && joined.every((n: number, i: number) => n === i + 1), `part_starts ${JSON.stringify(starts)} fetch every line once, in one step`);
  const exact = `${"z".repeat(7995)}\n${"z".repeat(7994)}`; // two numbered rows of 8,000 and 7,999 characters and a newline
  const fits = await createVerifierActions({ origin: "http://localhost:5173", getPaper: () => ({ ...paper, code: [{ path: "exact.py", content: exact }] }), onReport: () => {}, fetch: fakeFetch }).find((a) => a.name === "read_code_file")!.handler({ path: "exact.py" }, {} as any) as any;
  expect(fits.data.content.length === 16000 && fits.data.first_line === undefined, `numbered lines of exactly 16,000 characters come whole (${fits.data.content.length})`);
  const before = await call({ path: "wide.py" });
  const wide = await call({ path: "wide.py", from_line: before.data.next_line });
  expect(before.data.last_line === 1 && before.data.line_cut_short === undefined, "a part stops before an over-long line rather than cutting it");
  expect(wide.data.line_cut_short === 2 && wide.data.last_line === 2 && wide.data.next_line === 3 && wide.data.content.length === 16000, `an over-long line comes alone, cut and named (${JSON.stringify({ ...wide.data, content: undefined })})`);
  const past = await call({ path: "long.py", from_line: 2001 });
  expect(past.outcome === "failed" && /outside this file, which has 2000 lines/.test(past.data), "a line past the end fails and says how many lines there are");
}

// 23. Attached code against the paper's text, with no model: a one-sided test where the paper says
// two-tailed, and an outlier cutoff other than the stated one. Each finding quotes the code line
// and the sentence, and the run reads those lines with read_code_file.
{
  const main = DEMO_PAPER.code![0]!;
  const sample = { ...pastedSample, code: [main] };
  const r = await run(sample);
  const v = (id: string) => r.report?.verdicts.find((x: any) => x.claim_id === id);
  const line = (needle: string) => main.content.split("\n").findIndex((l) => l.includes(needle)) + 1;
  const reads = r.events.filter((e: any) => e.type === "tool.completed" && e.tool === "website_read_code_file" && e.outcome === "succeeded");
  expect(v("K1")?.status === "contradicted" && v("K1").evidence[0] === `analysis/main.py line ${line('alternative="greater"')}: ${main.content.split("\n")[line('alternative="greater"') - 1]!.trim()}` && /two-tailed/.test(v("K1").evidence[1]), `one-sided code against two-tailed text (${v("K1")?.status}: ${v("K1")?.evidence?.join(" | ")})`);
  expect(v("K2")?.status === "contradicted" && v("K2").evidence[0].startsWith(`analysis/main.py line ${line("cutoff=2.0")}:`) && /2\.5 standard deviations/.test(v("K2").evidence[1]) && /states 2\.5 SD, but .* uses 2\.0/.test(v("K2").rationale), `cutoff 2.0 in code against 2.5 SD in text (${v("K2")?.rationale})`);
  expect(reads.length === 2, `the quoted code lines are read with the site action (${reads.length})`);
  expect(/The attached analysis code contradicts what the paper states \(K1, K2\)\./.test(r.report?.summary ?? "") && /compared .*with the paper for the test direction and the outlier cutoff \(K1, K2\) and judged nothing else/.test(r.res.answer), "summary and answer name the code findings");
  expect(/^The analysis code runs the tests in the direction the paper states/.test(v("K1")?.claim ?? ""), "the code claims are worded as claims");
  {
    // The verdict JSON for 12 claims runs past 4,000 characters; a trace that cut it showed raw JSON in the log.
    const rows = logRows(r.events, r.network).filter((x) => x.title === "Evidence & Code Verifier finished" || x.title === "Evidence & Code Verifier returned");
    for (const row of rows) expect(String(row.data ?? "").length > 4000 && /^\d+ verdicts: /.test(row.detail ?? ""), `“${row.title}” reads the long output as a verdict count (${String(row.data ?? "").length} chars: ${row.detail?.slice(0, 60)})`);
    expect(rows.length === 2, `both the finished and the returned row are there (${rows.length})`);
    // The log said "3 contradicted" where the report said "numbers disagree" (judge panel, 2026-12-21).
    for (const row of rows) expect(/numbers disagree/.test(row.detail ?? "") && /\d+ contradicted/.test(row.detail ?? ""), `number verdicts read as the report labels them, code findings keep their status (${row.detail})`);
  }

  const say = (from: string, to: string) => ({ ...sample, sections: sample.sections.map((s) => ({ ...s, text: s.text.replace(from, to) })) });
  const agrees = await run({ ...say("2.5 standard deviations", "2.0 standard deviations"), code: [main] });
  expect(agrees.verdicts["K2"] === "supported", `the same cutoff in code and text is supported (${agrees.verdicts["K2"]})`);
  const planned = await run({ ...say("two-tailed", "two-tailed, except the primary test, which was one-tailed as preregistered,"), code: [main] });
  expect(planned.verdicts["K1"] === "inconclusive", `a paper that also says one-tailed leaves the direction to the reader (${planned.verdicts["K1"]})`);
  const commented = { ...sample, code: [{ ...main, content: main.content.replace('alternative="greater"', 'alternative="two-sided"').replace("cutoff=2.0", "cutoff=2.5") + '\n# t, p = stats.ttest_ind(a, b, alternative="greater")' }] };
  const clean = await run(commented);
  expect(clean.verdicts["K1"] === undefined && clean.verdicts["K2"] === "supported", `a commented-out one-sided call is not read as code (${JSON.stringify([clean.verdicts["K1"], clean.verdicts["K2"]])})`);
  const r2 = { ...sample, code: [{ path: "models.R", language: "r", content: 'res <- t.test(acc ~ group, data = d, alternative = "less")\nd <- d[abs(scale(d$rt)) < 3, ]' }] };
  const rr = await run(r2);
  expect(rr.verdicts["K1"] === "contradicted" && rr.verdicts["K2"] === "contradicted", `R: alternative = "less" and |z| < 3 (${JSON.stringify(rr.verdicts)})`);
  const noCodeTool = await run({ ...pastedSample, sections: [{ id: "x", heading: "Methods", text: "Two-tailed tests were used." }], code: [main] });
  // It reports no t test, so the one-sided call is left to the reader (it could be a check script).
  expect(noCodeTool.verdicts["K1"] === "inconclusive" && !Object.keys(noCodeTool.verdicts).some((k) => k.startsWith("C")), `a paper with only a code finding still gets a report (${JSON.stringify(noCodeTool.verdicts)})`);
}

// 24. Code that only looks like the compared things gives no verdict, or leaves it to the reader
// (review cases, 2026-12-21): counts, plots, significance cutoffs, power calls, comments.
{
  const codeK = async (content: string, methods = "All tests were two-tailed. Responses more than 2.5 standard deviations from the group mean were excluded.") => {
    const p = { ...parsePlainTextPaper(`A study\n\nMethods\n${methods}\n\nResults\nThe groups differed, t(38) = 2.10, p = .042; a Mann-Whitney test agreed.`), code: [{ path: "a.py", language: "python", content }] };
    return (await run(p)).verdicts;
  };
  const none = (v: Record<string, string>) => v["K1"] === undefined && v["K2"] === undefined;
  for (const [label, content] of [
    ["a power calculation", 'n = pwr.t.test(d = .5, power = .8, alternative = "greater")'],
    ["a statsmodels power call", 'n = tt_ind_solve_power(effect_size=.5, alpha=.05, power=.8, alternative="larger")'],
    ["a trailing comment", 'res = stats.ttest_ind(a, b)  # alternative="greater"'],
    ["a docstring", 'def f():\n    """Use stats.ttest_ind(a, b, alternative="less") for directional tests."""\n    return 1'],
    ["an unused options dict", 'OPTIONS = dict(alternative="greater")'],
    ["a test call in a log message", 'log.info("ran stats.ttest_ind(a, b, alternative=\'greater\')")'],
    ["a statsmodels power function", 'n = ttest_power(0.5, nobs=30, alpha=0.05, alternative="larger")'],
    ["a one-sided option in a label", 'p = ttest_ind(a, b).pvalue; label = "alternative=\'greater\'"'],
    ["a count of outliers", "n_outliers = 2\noutlier_count = 3"],
    ["a plotting interval", "ax.errorbar(x, m, yerr=2*sd)\nax.fill_between(x, m - 1*sd, m + 1*sd)"],
    ["a significance cutoff", "sig = abs(t_stat) > 1.96\nif abs(delta) < 1: pass"],
    ["random numbers", "x = 2 * std.normal(0, 1)"],
  ] as const) {
    const v = await codeK(content);
    expect(none(v), `${label}: no code verdict (${JSON.stringify([v["K1"], v["K2"]])})`);
  }
  expect((await codeK("flags = np.abs(stats.zscore(resid)) > 3"))["K2"] === "inconclusive", "a z-score cutoff on a line that removes nothing is left to the reader");
  expect((await codeK("CUTOFF = 3\nkeep = d[abs(d.z) < CUTOFF]"))["K2"] === "inconclusive", "a module-level named cutoff is left to the reader");
  expect((await codeK("d = d[abs(d.z) < 3]\ne = e[abs(e.z) < 2.5]"))["K2"] === "inconclusive", "two cutoffs in code, one matching, are left to the reader");
  expect((await codeK("d = d[abs(d.z) < 3]", "We did not exclude outliers beyond 3 SD. All tests were two-tailed."))["K2"] === undefined, "a negated exclusion sentence states no cutoff");
  expect((await codeK('t, p = stats.ttest_ind(a, b, alternative="greater")', "We report two-sided 95% confidence intervals."))["K1"] === undefined, "two-sided confidence intervals are not a statement about tests");
  for (const [label, methods] of [
    ["an SD that describes probing", "Simple slopes were probed at ±1 SD of anxiety after outliers were removed. All tests were two-tailed."],
    ["an SD that describes the excluded", "The excluded participants scored 2 SD below the sample mean. All tests were two-tailed."],
  ] as const) expect((await codeK("d = d[abs(d.z) < 3]", methods))["K2"] === undefined, `${label} is not a stated cutoff`);
  expect((await codeK("keep = pars[abs(zeta) < 2]"))["K2"] === undefined, "zeta is not a z-score");
  {
    const m = async (content: string) => {
      const p = { ...parsePlainTextPaper("A study\n\nMethods\nAll tests were two-tailed.\n\nResults\nThe groups differed, t(38) = 2.10, p = .042; a Mann-Whitney test agreed."), code: [{ path: "analysis.m", language: "matlab", content }] };
      return (await run(p)).verdicts["K1"];
    };
    expect((await m("[h,p] = ttest(x, y); % 'Tail','right' for H2")) === undefined, "a MATLAB % comment is not code");
    expect((await m("[h,p] = ttest(x', y'); % 'Tail','right' for H2")) === undefined, "a transpose before a % comment is not a quote");
    expect((await m("[h,p] = ttest(x', y', 'Tail', 'right');")) === "contradicted", "a one-sided MATLAB test after a transpose is still read");
    expect((await m("[h,p] = ttest(x, y, 'Tail', 'right'); % 100% sure")) === "contradicted", "a one-sided MATLAB test before a comment is still read");
    expect((await m("[h,p] = ttest(x, y);  # 'Tail','right' for H2")) === undefined, "an Octave # comment is not code");
    expect((await m("[h,p] = ttest(x, y, ... 'Tail','right' was the old call")) === undefined, "text after a ... continuation is a comment");
    expect((await m("%{\n[h,p] = ttest(x, y, 'Tail', 'right');\n%}\n[h,p] = ttest(x, y);")) === undefined, "a %{ %} block is a comment");
    expect((await m("%{\n%{\n%}\n[h,p] = ttest(x, y, 'Tail', 'right');\n%}")) === undefined, "nested %{ %} blocks are one comment");
    expect((await m("fprintf(\"ttest(x,'Tail','right')\\n\")")) === undefined, "a test call written in a string is not a call");
    expect((await m("[h,p] = ttest(x, y, 'Tail', 'right'); disp('done')")) === "contradicted", "a real call next to a string is still read");
    expect((await m("[h,p] = ttest(x, y, Tail=\"right\");")) === "contradicted", "MATLAB name=value Tail is read");
    expect((await m("d = \"C:\\data\\\"; [h,p] = ttest(x, y, 'Tail', 'right');")) === "contradicted", "a backslash escapes nothing in a MATLAB double-quoted string");
    expect((await m("parts = strsplit(f, '\\'); [h,p] = ttest(x, y); % 'Tail','right'")) === undefined, "a backslash does not escape a MATLAB quote");
    expect((await m("fprintf('it''s 50% done\\n'); [h,p] = ttest(x,y,'Tail','right');")) === "contradicted", "a '' escape keeps the char array open");
  }
  expect((await codeK("sig = res[np.abs(res.z) > 1.96]\nsig2 <- res[abs(res$z) > 2.58, ]"))["K2"] === undefined, "selecting significant results at a critical value is not an outlier cutoff");
  {
    const p = { ...parsePlainTextPaper("A study\n\nIntroduction\nSmith (2010) reported two-tailed tests of the effect.\n\nMethods\nWe ran the script.\n\nResults\nThe groups differed, t(38) = 2.10, p = .042; a Mann-Whitney test agreed."), code: [{ path: "a.py", language: "python", content: 'res = stats.ttest_ind(a, b, alternative="greater")' }] };
    expect((await run(p)).verdicts["K1"] === undefined, "two-tailed tests described in the introduction are not this paper's");
  }
  for (const [label, content] of [
    ["a call inside f-string braces", 'print(f"p={stats.ttest_ind(a, b, alternative=\'greater\').pvalue:.3f}")'],
    ["a call after a string ending in an escaped backslash", 'out = "results\\\\"; t, p = ttest_ind(a, b, alternative="greater")'],
    ["a call after floor division", 'n = len(a) // 2; t, p = ttest_ind(a[:n], b, alternative="greater")'],
    ["a call after a quoted option", 'print("alternative=\'less\'"); t, p = ttest_ind(a, b, alternative="greater")'],
  ] as const) expect((await codeK(content))["K1"] === "contradicted", `${label} is read (${(await codeK(content))["K1"]})`);
  // Code-rule limits from the 2026-12-21 review: a line with a triple-quoted string was skipped
  // whole, a power call on the line hid the test beside it, and Julia's tail=:right was not read.
  for (const [label, content] of [
    ["a call before a one-line docstring", 'res = stats.ttest_ind(a, b, alternative="greater")  """Primary test."""'],
    ["a call after a docstring closes", 'def f(a, b):\n    """Primary\n    test."""; return stats.ttest_ind(a, b, alternative="greater")'],
    ["a test beside a power call", 'n = tt_ind_solve_power(effect_size=.5, power=.8); t, p = ttest_ind(a, b, alternative="greater")'],
    ["a test after ttest_power", 'pw = ttest_power(0.5, nobs=30, alpha=0.05); t, p = ttest_ind(a, b, alternative="less")'],
  ] as const) expect((await codeK(content))["K1"] === "contradicted", `${label} is read (${(await codeK(content))["K1"]})`);
  for (const [label, content] of [
    ["a power call's option beside a two-sided test", 'n = tt_ind_solve_power(effect_size=.5, power=.8, alternative="larger"); t, p = ttest_ind(a, b)'],
    ["a one-sided call inside a one-line docstring", '"""Example: stats.ttest_ind(a, b, alternative="less")."""'],
    ["a one-sided call in a docstring's last line", 'def f():\n    """Run it as\n    stats.ttest_ind(a, b, alternative="less")."""\n    return 1'],
    ["a one-sided call in a multi-line string after code", 'x = 1; s = """\nttest_ind(a, b, alternative="less")\n"""'],
    ["a docstring after a line quoting both triple quotes", 'QUOTES = ("\'\'\'", \'"""\')\ndef f():\n    """Run\n    ttest_ind(a, b, alternative="less")."""\n    return 1'],
    ["a call in a string after a quoted triple", 's = "\'\'\'"; t = \'x\'; u = "ttest_ind(a, b, alternative=\'less\')"'],
    ["a docstring after a commented triple quote", 'x = 1  # """\ndef f():\n    """Run\n    ttest_ind(a, b, alternative="less")."""\n    return 1'],
    ["a call in a \'\'\' docstring after a line holding only \"\"\"", "def f():\n    \'\'\'Example:\n    \"\"\"\n    ttest_ind(a, b, alternative='less')\n    \'\'\'\n    return 1"],
  ] as const) expect((await codeK(content))["K1"] === undefined, `${label}: no K1 (${(await codeK(content))["K1"]})`);
  {
    const jl = async (content: string) => {
      const p = { ...parsePlainTextPaper("A study\n\nMethods\nAll tests were two-tailed.\n\nResults\nThe groups differed, t(38) = 2.10, p = .042; a Mann-Whitney test agreed."), code: [{ path: "analysis.jl", language: "julia", content }] };
      return (await run(p)).verdicts["K1"];
    };
    expect((await jl("p = pvalue(UnequalVarianceTTest(a, b), tail=:right)")) === "contradicted", "Julia tail=:right is read");
    expect((await jl("p = pvalue(MannWhitneyUTest(a, b); tail = :left)")) === "contradicted", "Julia tail = :left after a semicolon is read");
    expect((await jl("p = pvalue(UnequalVarianceTTest(a, b))  # tail=:right")) === undefined, "a Julia comment is not code");
    expect((await jl("p = pvalue(UnequalVarianceTTest(a, b), tail=:both)")) === undefined, "Julia tail=:both is two-sided");
    expect((await jl("ci = confint(OneSampleTTest(x), tail=:left)")) === undefined, "a one-sided Julia confidence interval is not a one-sided test");
    expect((await jl("p = pvalue(OneSampleTTest(x)); plot(h; tail=:right)")) === undefined, "a tail keyword outside pvalue is not the test's");
    expect((await jl("t = OneSampleTTest(x); p = pvalue(t; tail=:right)")) === "contradicted", "Julia pvalue of a test made earlier on the line is read");
  }
  expect((await codeK('res = stats.ttest_ind(a, b, alternative="greater")'))["K1"] === "contradicted", "a one-sided test call against two-tailed tests is contradicted");
  // A one-sided test whose result the paper cannot report (2026-12-21 review): a power simulation,
  // or a test of a kind the paper reports nothing of. Left to the reader, not contradicted.
  for (const [label, content] of [
    ["a power simulation", 'n_sims = 1000\nfor i in range(n_sims):\n    a = rng.normal(0.5, 1, 30); b = rng.normal(0, 1, 30)\n    hits += stats.ttest_ind(a, b, alternative="greater").pvalue < .05'],
    ["an R simulation", 'sims <- replicate(1000, {\n  x <- rnorm(30, .5); y <- rnorm(30)\n  t.test(x, y, alternative = "greater")$p.value\n})'],
    ["a binomial check against chance", 'p_chance = stats.binomtest(k_correct, n_trials, 0.5, alternative="greater").pvalue'],
  ] as const) expect((await codeK(content))["K1"] === "inconclusive", `${label} is left to the reader (${(await codeK(content))["K1"]})`);
  expect((await codeK('p_chance = stats.binomtest(k, n, 0.5, alternative="greater").pvalue', "All tests were two-tailed. Accuracy was above chance in a binomial test."))["K1"] === "contradicted", "a one-sided binomial test the paper reports is contradicted");
  expect((await codeK('r, p = stats.pearsonr(x, y, alternative="greater")'))["K1"] === "inconclusive", "a one-sided correlation in a paper that reports only t tests is left to the reader");
  {
    // An SD pattern with overlapping receiver alternatives took 2.4 s on a 120-character line.
    const { codeFindings } = await import("../src/demo/code-rules.ts");
    const p = { ...parsePlainTextPaper("A\n\nMethods\nAll tests were two-tailed.\n\nResults\nok"), code: [{ path: "a.py", language: "python", content: "x = 3 * " + "np.".repeat(40) + "x!\n" + "d = d[abs(" + "a_".repeat(5000) + "z) < 3]" }] };
    const t0 = performance.now();
    codeFindings(p as PaperDocument, () => null);
    const ms = performance.now() - t0;
    expect(ms < 100, `long receiver chains and _z names stay fast (${ms.toFixed(0)} ms)`);
  }
  expect((await codeK('p = my_ztest(c, n, alternative="larger")', "All tests were two-tailed. The groups differed, z = 2.10, p = .036."))["K1"] === undefined, "a user's own *_ztest helper is not read as a test");
  expect((await codeK("x = x[abs(x_z) < 3]"))["K2"] === undefined, "a one-letter _z coordinate is not a z-score");
  expect((await codeK('z, p = proportions_ztest(count, nobs, alternative="larger")', "All tests were two-tailed. The proportions differed, z = 2.10, p = .036."))["K1"] === "contradicted", "a prefixed z test name is read");
  for (const [label, content, methods] of [
    ["a variable named like a t test", 'stats.binomtest(posttest_k, n, 0.5, alternative="greater")', undefined],
    ["a correlation assigned to a t-test-like name", 'ttest_like = stats.pearsonr(x, y, alternative="greater")', undefined],
    ["draws far above the test", "a = rng.normal(0.5, 1, 30)\n" + "x = 1\n".repeat(20) + 't, p = stats.ttest_ind(a, b, alternative="greater")', undefined],
    ["a simulation helper called later", 'def one_p(a, b):\n    return stats.ttest_ind(a, b, alternative="greater").pvalue\nps = [one_p(rng.normal(.5, 1, 30), rng.normal(0, 1, 30)) for _ in range(1000)]', undefined],
    ["scipy rvs draws", 'a = stats.norm.rvs(0.5, 1, size=30)\nt, p = stats.ttest_ind(a, b, alternative="greater")', undefined],
    ["a correlation the paper only mentions in prose", 'r, p = stats.pearsonr(x, y, alternative="greater")', "All tests were two-tailed. Errors were correlated across blocks."],
  ] as const) expect((await codeK(content, methods))["K1"] === "inconclusive", `${label} is left to the reader (${(await codeK(content, methods))["K1"]})`);
  {
    const intro = async (content: string, introText: string) => (await run({ ...parsePlainTextPaper(`A study\n\nIntroduction\n${introText}\n\nMethods\nAll tests were two-tailed.\n\nResults\nThe groups differed, F(1, 38) = 4.41, p = .042.`), code: [{ path: "a.py", language: "python", content }] })).verdicts["K1"];
    expect((await intro('t, p = stats.ttest_ind(a, b, alternative="greater")', "Smith found t(20) = 2.5, p = .02.")) === "inconclusive", "a t test cited in the introduction is not this paper's result");
    expect((await intro('r, p = stats.pearsonr(x, y, alternative="greater")', "Anxiety is correlated with sleep (Lee, 2019).")) === "inconclusive", "a correlation cited in the introduction is not this paper's result");
  }
  for (const [label, content, methods] of [
    ["a seeded analysis script", 'np.random.seed(1)\nrng = np.random.default_rng(1)\nt, p = stats.ttest_ind(a, b, alternative="greater")', undefined],
    ["a t value printed without df", 't, p = stats.ttest_ind(a, b, alternative="greater")', "All tests were two-tailed. The groups differed, t = 2.10, p = .042."],
    ["a t value with the effect size before p", 't, p = stats.ttest_ind(a, b, alternative="greater")', "All tests were two-tailed. The groups differed, t(29) = 2.10, d = 0.4, p = .042."],
  ] as const) expect((await codeK(content, methods))["K1"] === "contradicted", `${label} is still contradicted (${(await codeK(content, methods))["K1"]})`);
  {
    const both = await codeK('r, p = stats.pearsonr(x, y, alternative="greater")\nt, p = stats.ttest_ind(a, b, alternative="greater")');
    expect(both["K1"] === "contradicted", `a reported kind among unreported ones is contradicted (${both["K1"]})`);
  }
  expect((await codeK("d = d[abs(d.z) < 3]"))["K2"] === "contradicted", "a z-score filter at 3 against 2.5 SD is contradicted");
  // A cutoff on a measure the sentence does not name may be another rule (2026-12-21 review).
  const rtSentence = "All tests were two-tailed. Response times more than 2.5 standard deviations from the mean were excluded.";
  for (const [label, content] of [
    ["an accuracy z-score against an RT sentence", "d = d[abs(d.z_acc) < 3]"],
    ["zscore of accuracy against an RT sentence", 'd = d[np.abs(stats.zscore(d["accuracy"])) < 3]'],
    ["an R scale of a questionnaire score", "d <- d[abs(scale(d$anxiety)) < 3, ]"],
    ["an R k * sd of accuracy", "d <- d[abs(d$acc - mean(d$acc)) < 3 * sd(d$acc), ]"],
    ["zscore of accuracy values", 'd = d[np.abs(stats.zscore(d["acc"].values)) < 3]'],
    ["a compound accuracy name", "d = d[abs(d.z_mean_acc) < 3]"],
    ["a z suffix on accuracy", "d = d[abs(d.acc_z) < 3]"],
    ["a quoted z column of accuracy", 'd = d[abs(d["z_acc"]) < 3]'],
    ["a method SD of accuracy", "d = d[d.acc < d.acc.mean() + 3 * d.acc.std()]"],
  ] as const) expect((await codeK(content, rtSentence))["K2"] === "inconclusive", `${label} is left to the reader (${(await codeK(content, rtSentence))["K2"]})`);
  for (const [label, content] of [
    ["an RT z-score", "d = d[abs(d.z_rt) < 3]"],
    ["zscore of log RT", 'd = d[np.abs(stats.zscore(d["log_rt"])) < 3]'],
    ["a generic z", "d = d[abs(d.z) < 3]"],
    ["sd of rt", "d = d[d.rt < d.rt.mean() + 3 * sd]"],
    ["a log RT z-score", "d = d[abs(d.z_rt_log) < 3]"],
    ["zscore of RT with an option", 'd = d[np.abs(stats.zscore(d.rt, nan_policy="omit")) < 3]'],
    ["a z suffix on RT", "d = d[abs(d.rt_z) < 3]"],
    ["a quoted z column of RT", 'd = d[abs(d["z_rt"]) < 3]'],
    ["a method SD of RT", "d = d[d.rt < d.rt.mean() + 3 * d.rt.std()]"],
  ] as const) expect((await codeK(content, rtSentence))["K2"] === "contradicted", `${label} is still contradicted (${(await codeK(content, rtSentence))["K2"]})`);
  expect((await codeK("d = d[abs(d.z_rt) < 3]", "All tests were two-tailed. Trials more than 2.5 standard deviations from the mean were excluded."))["K2"] === "contradicted", "an RT cutoff against a sentence about trials is still contradicted");
}

// 25. Only an abstract repeating a body result is joined to it (review cases, 2026-12-21): two
// experiments or two contrasts with the same numbers are two results.
{
  const nums = (r: any, re: RegExp) => r.report.verdicts.filter((x: any) => x.evidence.some((e: string) => re.test(e)));
  const twoStudies = await run(parsePlainTextPaper("Two studies\n\nExperiment 1\nGroup A remembered more words, t(40) = 2.50, p = .017.\n\nExperiment 2\nWith a new sample, Group B was slower, t(40) = 2.50, p = .017.\n"));
  const summaryOf = await run({ ...parsePlainTextPaper("x"), title: "Two studies", sections: [{ id: "s1", heading: "Summary of Experiment 1", text: "Group A remembered more words, t(40) = 2.50, p = .017." }, { id: "s2", heading: "Experiment 2", text: "With a new sample, Group B was slower, t(40) = 2.50, p = .017." }] } as PaperDocument);
  expect(nums(summaryOf, /t\(40\) = 2\.50/).length === 2, `a body section titled "Summary of …" is not an abstract (${nums(summaryOf, /t\(40\)/).length})`);
  expect(nums(twoStudies, /t\(40\) = 2\.50/).length === 2, `the same numbers in two experiments are two verdicts (${nums(twoStudies, /t\(40\)/).length})`);
  const contrasts = await run(parsePlainTextPaper("Contrasts\n\nAbstract\nBoth contrasts were reliable, t(29) = 2.10, p = .045.\n\nResults\nGroup A improved, t(29) = 2.10, p = .045. Group B also improved, t(29) = 2.10, p = .045.\n"));
  const hits = nums(contrasts, /t\(29\) = 2\.10/);
  expect(hits.length === 2 && /printed again in “Results” \(C2\), with the same check result\.$/.test(hits[0].rationale), `the abstract joins one Results copy and the second contrast stays (${hits.length}: ${hits[0]?.rationale.slice(-90)})`);
}

// 7. The sample paper itself still runs the scripted demo.
{
  const { res, verdicts } = await run(DEMO_PAPER);
  expect(res.status === "completed" && verdicts["C1"] === "contradicted" && Object.keys(verdicts).length === 8, "sample paper still uses the scripted demo (8 verdicts)");
}

// 8. Ratios with their intervals run through the network's own coded tool.
{
  const text = (extra: string) => `Sleep and falls\nAbstract\nWe followed adults.\nMethods\nWe fitted logistic models.${extra}\nResults\nFalls were more likely in short sleepers (OR = 1.90, 95% CI: 1.14–3.16, p = .014). Age mattered (OR = 1.50, 95% CI 1.20–1.88, p = .30). Sex did not (OR = 1.25, 95% CI 1.31–1.90). Income did (OR = 1.57; 95% CI: 1.06–1.65).`;
  const plain = await run(parsePlainTextPaper(text("")));
  expect(JSON.stringify(plain.verdicts) === JSON.stringify({ C1: "supported", C2: "contradicted", C3: "contradicted", C4: "inconclusive" }), `ratios: ${JSON.stringify(plain.verdicts)}`);
  expect(/4 ratios with their confidence intervals/.test(plain.report.summary) && /1 reported result changes significance when recomputed \(C2\)/.test(plain.report.summary), "ratios: counted in the summary");
  const boot = await run(parsePlainTextPaper(text(" Intervals were bootstrapped.")));
  expect(boot.verdicts["C2"] === "inconclusive" && boot.verdicts["C3"] === "inconclusive", "ratios: a paper that names a bootstrap leaves a mismatch to the reader");
}

// The rule-based check credits the rules, not the agent, for what was read (no model reads anything).
expect(readingLabel("Claim Extractor", false, true) === "read by Claim Extractor's rules", "rules: read by the agent's rules");
expect(readingLabel("Claim Extractor", true, true) === "Claim Extractor's rules are reading", "rules: reading now");
expect(readingLabel("Claim Extractor", false, false) === "read by Claim Extractor", "model: read by the agent");

console.log(failures ? `FAILURES: ${failures}` : "ALL PASS");
process.exit(failures ? 1 : 0);
