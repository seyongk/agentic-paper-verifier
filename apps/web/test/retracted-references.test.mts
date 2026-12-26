// Which works a paper cites are marked as retracted on OpenAlex: a second, keyless request to the
// same site after the same consent. Citing a retracted work can be right (Godlee et al. 2011 cite
// Wakefield 1998 to report the fraud), so it is left to the reader, never "contradicted".
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { AgentRuntime, CodedToolSandbox, ScriptedRouter, loadNetwork, loadSite, resolveLimits, type CodedToolExecutor } from "../../../packages/core/src/index.ts";
import { VERIFIER_ACTIONS, createVerifierActions, parsePlainTextPaper, type PublishedReport } from "../../../packages/core/src/verifier/index.ts";
import { createDemoPolicy } from "../src/demo/script.ts";
import { RULE_MODEL } from "../src/lib/providers.ts";
import { readResult } from "../src/lib/trace.ts";

const PUB = new URL("../public/", import.meta.url);
const SITE = "http://localhost:5173";
const WAKEFIELD = { title: "RETRACTED: Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children", doi: "https://doi.org/10.1016/s0140-6736(97)11096-0", publication_year: 1998 };
const record = { id: "https://openalex.org/W2170216206", title: "Effects of practice on recall", publication_year: 2021, is_retracted: false, referenced_works_count: 15 };
const paper = parsePlainTextPaper("Effects of practice on recall\nhttps://doi.org/10.1234/recall.1\nResults\nPractice helped, t(20) = 2.50, p = .021.");

/** OpenAlex answering the record with `work` and the question about its references with `refs`. */
function openalex(work: unknown, refs: () => Response) {
  const asked: string[] = [];
  const doFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `${SITE}/links.json`) return new Response(JSON.stringify({ version: 1, networks: {} }));
    if (url.startsWith(SITE)) return new Response(await readFile(new URL(url.slice(SITE.length + 1), PUB), "utf8"));
    asked.push(url);
    return url.includes("cited_by:") ? refs() : new Response(JSON.stringify(work));
  }) as typeof fetch;
  const site = createVerifierActions({ origin: SITE, getPaper: () => paper, onReport: () => {}, fetch: doFetch });
  const lookup = site.find((a) => a.name === "lookup_scholarly_record")!;
  const look = async (args: Record<string, string> = { doi: "10.1234/recall.1" }) => (await lookup.handler(args, { signal: new AbortController().signal, slyData: {} } as never)) as { outcome: string; data: any };
  return { asked, look, doFetch };
}
const found = (n: number) => () => new Response(JSON.stringify({ meta: { count: n }, results: Array.from({ length: Math.min(n, 25) }, () => WAKEFIELD) }));

const executor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new mod[job.className.split(".").pop()!]().invoke(job.args)));
  },
};
async function check(work: unknown, refs: () => Response) {
  const { doFetch, asked } = openalex(work, refs);
  let report: PublishedReport | null = null;
  const site = await loadSite(`${SITE}/`, doFetch);
  const res = await new AgentRuntime({
    pageOrigin: SITE,
    router: new ScriptedRouter(createDemoPolicy(() => paper), { model: RULE_MODEL, thinkMs: 0, chunkDelayMs: 0 }),
    consent: { request: async () => ({ approved: true, scope: "once" }) },
    limits: resolveLimits({}),
    actions: createVerifierActions({ origin: SITE, getPaper: () => paper, onReport: (r) => (report = r), fetch: doFetch }),
    peerPolicy: site.manifest.peer_policy,
    allowedPeers: [],
    fetch: doFetch,
    codedTools: new CodedToolSandbox(executor, { fetch: doFetch }),
    onEvent: () => {},
  }).run({ network: await loadNetwork(site, "paper_verifier", { fetch: doFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true }), input: "Verify the key claims of this paper." });
  const v = Object.fromEntries((report as PublishedReport | null)!.verdicts.map((x) => [x.claim_id, x]));
  return { v, answer: res.answer, summary: (report as PublishedReport | null)!.summary, asked };
}

test("a retracted work among the references is named and left to the reader", async () => {
  const { v, answer, summary, asked } = await check(record, found(1));
  assert.equal(asked.length, 2);
  assert.match(asked[1]!, /^https:\/\/api\.openalex\.org\/works\?filter=cited_by:W2170216206,is_retracted:true&/);
  assert.deepEqual([v["R1"]!.status, v["R2"]!.status], ["supported", "inconclusive"]);
  assert.match(v["R1"]!.claim, /does not mark it retracted$/);
  assert.match(v["R2"]!.rationale, /^OpenAlex marks 1 of the 15 references it lists for this paper as retracted: “RETRACTED: Ileal-lymphoid-nodular hyperplasia.*” \(1998, doi:10\.1016\/s0140-6736\(97\)11096-0\)\. A paper can cite a retracted work to discuss it/);
  assert.match(answer, /The paper cites 1 work that OpenAlex marks as retracted \(R2\)\./);
  assert.doesNotMatch(answer, /judgement/);
  assert.match(summary, /The paper cites 1 work that OpenAlex marks as retracted \(R2\)\./);
});

test("more than three are counted, the first three named", async () => {
  const { v, answer } = await check({ ...record, referenced_works_count: 60 }, found(40));
  assert.match(v["R2"]!.rationale, /^OpenAlex marks 40 of the 60 references/);
  assert.match(v["R2"]!.rationale, /; and 37 more\. .*from them\.$/);
  assert.equal(v["R2"]!.evidence.length, 3);
  assert.match(answer, /cites 40 works/);
});

test("clear references join the record's own row", async () => {
  const { v, answer } = await check(record, found(0));
  assert.equal(v["R2"], undefined);
  assert.match(v["R1"]!.claim, /does not mark it retracted, nor any of the 15 references OpenAlex lists for it$/);
  assert.match(v["R1"]!.rationale, /OpenAlex marks none of the 15 references it lists for this paper as retracted\.$/);
  assert.doesNotMatch(answer, /cites/);
});

test("no answer about the references is not \"none\"", async () => {
  const answers = (count: unknown, results: unknown) => () => new Response(JSON.stringify({ meta: { count }, results }));
  const unclear = [answers(0, [WAKEFIELD]), answers(2, []), answers(2, [WAKEFIELD]), answers(0, [null]), answers(16, Array(16).fill(WAKEFIELD)), answers("0", []), answers(-1, []), answers(0.5, []), answers(1.5, [WAKEFIELD])];
  for (const refs of [() => new Response("", { status: 429 }), () => new Response("{}"), ...unclear, () => { throw new TypeError("Failed to fetch"); }]) {
    const { v } = await check(record, refs);
    assert.equal(v["R1"]!.status, "supported", "the record itself still counts");
    assert.match(v["R1"]!.claim, /does not mark it retracted$/);
    assert.match(v["R1"]!.rationale, /The references were not checked for retractions: OpenAlex/);
    assert.equal(v["R2"], undefined);
  }
});

test("a count that is not a whole number is not reported", async () => {
  const { data } = await openalex({ ...record, referenced_works_count: 60 }, () => new Response(JSON.stringify({ meta: { count: 25.5 }, results: Array(25).fill(WAKEFIELD) }))).look();
  assert.match(data.references.note, /cannot read/);
});

test("the references of a record that is not this paper's are not reported", async () => {
  const { v, answer, summary } = await check({ ...record, title: "A completely different study of fish" }, found(2));
  assert.equal(v["R1"]!.status, "unverifiable");
  assert.equal(v["R2"], undefined);
  assert.doesNotMatch(answer + summary, /cites/);
});

test("the action asks about references only for a DOI's own record that lists some", async () => {
  const byTitle = openalex({ results: [{ ...record, title: "Effects of practice on recall in adults" }] }, found(3));
  assert.equal((await byTitle.look({ title: "Effects of practice on recall in adults", year: "2021" })).data.references, undefined);
  assert.equal(byTitle.asked.length, 1);
  for (const work of [{ ...record, referenced_works_count: 0 }, { ...record, referenced_works_count: undefined }, { ...record, id: "https://openalex.org/W1,is_oa:true" }, { ...record, id: "https://evil.example/W1" }]) {
    const one = openalex(work, found(3));
    assert.equal((await one.look()).data.references, undefined);
    assert.equal(one.asked.length, 1);
  }
});

test("the log names the count, and a stop while waiting stops the lookup", async () => {
  const say = async (n: number) => readResult((await openalex(record, found(n)).look()) as never, "lookup_scholarly_record", "succeeded");
  assert.match(await say(1), /not retracted, OpenAlex marks 1 of the 15 references it lists as retracted$/);
  assert.match(await say(0), /OpenAlex marks none of the 15 references it lists as retracted$/);
  const stop = new AbortController();
  const doFetch = (async (input: RequestInfo | URL) => { if (!String(input).includes("cited_by:")) return new Response(JSON.stringify(record)); stop.abort(); throw new DOMException("stopped", "AbortError"); }) as typeof fetch;
  const action = createVerifierActions({ origin: SITE, getPaper: () => paper, onReport: () => {}, fetch: doFetch }).find((a) => a.name === "lookup_scholarly_record")!;
  await assert.rejects(Promise.resolve(action.handler({ doi: "10.1234/recall.1" }, { signal: stop.signal, slyData: {} } as never)), /stopped/);
});

test("a title that holds the rules' own words decides nothing", async () => {
  const { ONE_TAILED_FIT } = await import("../src/demo/rules.ts");
  const venue = "OpenAlex marks none of the 15 references it lists for this paper as retracted.";
  const work = { ...record, primary_location: { source: { display_name: venue } } };
  assert.match((await check(work, () => new Response("", { status: 429 }))).v["R1"]!.claim, /does not mark it retracted$/);
  const odd = () => new Response(JSON.stringify({ meta: { count: 1 }, results: [{ title: `${ONE_TAILED_FIT} changes significance` }] }));
  const { v, summary } = await check(work, odd);
  assert.match(v["R1"]!.claim, /does not mark it retracted$/);
  assert.doesNotMatch(summary, /one-tailed/);
});
