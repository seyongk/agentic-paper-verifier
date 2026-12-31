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

type Notices = Record<string, () => Response>;
/** OpenAlex answering the record with `work`, the question about its references with `refs` and a retraction notice by its id. */
function openalex(work: unknown, refs: () => Response, notices: Notices = {}) {
  const asked: string[] = [];
  const doFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === `${SITE}/links.json`) return new Response(JSON.stringify({ version: 1, networks: {} }));
    if (url.startsWith(SITE)) return new Response(await readFile(new URL(url.slice(SITE.length + 1), PUB), "utf8"));
    asked.push(url);
    const notice = /\/works\/(W\d+)\?select=doi,publication_date,publication_date_precision$/.exec(url)?.[1];
    if (notice) return notices[notice]?.() ?? new Response("", { status: 404 });
    if (!url.includes("cited_by:")) return new Response(JSON.stringify(work));
    // Only the fields and the number of works that were asked for come back, as at OpenAlex.
    const answer = refs(), asks = new URL(url).searchParams, fields = asks.get("select")!.split(",");
    const body = answer.ok ? await answer.json() : null;
    if (!Array.isArray(body?.results)) return body === null ? answer : new Response(JSON.stringify(body));
    return new Response(JSON.stringify({ ...body, results: body.results.slice(0, Number(asks.get("per-page"))).map((w: unknown) => (w && typeof w === "object" ? Object.fromEntries(Object.entries(w).filter(([k]) => fields.includes(k))) : w)) }));
  }) as typeof fetch;
  const site = createVerifierActions({ origin: SITE, getPaper: () => paper, onReport: () => {}, fetch: doFetch });
  const lookup = site.find((a) => a.name === "lookup_scholarly_record")!;
  const look = async (args: Record<string, string> = { doi: "10.1234/recall.1" }) => (await lookup.handler(args, { signal: new AbortController().signal, slyData: {} } as never)) as { outcome: string; data: any };
  return { asked, look, doFetch };
}
const found = (n: number) => () => new Response(JSON.stringify({ meta: { count: n }, results: Array.from({ length: Math.min(n, 100) }, () => WAKEFIELD) }));

const executor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new mod[job.className.split(".").pop()!]().invoke(job.args)));
  },
};
async function check(work: unknown, refs: () => Response, notices: Notices = {}) {
  const { doFetch, asked } = openalex(work, refs, notices);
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
  const doFetch = (async (input: RequestInfo | URL) => { if (!String(input).includes("cited_by:")) return new Response(JSON.stringify(record)); stop.abort(new DOMException("stopped", "AbortError")); throw stop.signal.reason; }) as typeof fetch;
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

// The fields OpenAlex documents at help.openalex.org/data/works/pulled (read 2026-12-26).
const notice = (id: string) => [{ id: `https://openalex.org/${id}`, display_name: "Retraction notice", link_type: "retraction" }];
const dated = (publication_date: string, publication_date_precision: string | null, doi: string | null = "https://doi.org/10.1016/s0140-6736(10)60175-4") => () => new Response(JSON.stringify({ publication_date, publication_date_precision, doi }));
const list = (...results: unknown[]) => () => new Response(JSON.stringify({ meta: { count: results.length }, results }));
const published = { ...record, publication_date: "2011-01-05", publication_date_precision: "day" };
const retracted = { ...WAKEFIELD, is_pulled: true, pull_notice_works: notice("W4245876183") };
const cochrane = { title: "Antiviral treatment for a condition", doi: "https://doi.org/10.1002/1.pub5", publication_year: 2015, is_pulled: false, pull_notice_works: [] };

test("the date of the retraction notice is given, with the order of the two only where both dates tell", async () => {
  const { v, answer, summary } = await check(published, list(retracted), { W4245876183: dated("2010-02-01", "month") });
  assert.match(v["R2"]!.rationale, /10\.1016\/s0140-6736\(97\)11096-0\), retracted by a notice dated 2010-02, before this paper came out\. A paper can cite a retracted work to discuss it, so read what it takes from it\.$/);
  assert.match(v["R2"]!.evidence[0]!, /, retracted, notice doi:10\.1016\/s0140-6736\(10\)60175-4 dated 2010-02$/);
  for (const text of [answer, summary]) assert.match(text, /The paper cites 1 work that OpenAlex marks as retracted, by a notice dated before the paper came out \(R2\)\./);

  const later = await check(published, list(retracted), { W4245876183: dated("2020-03-09", "day") });
  assert.match(later.v["R2"]!.rationale, /retracted by a notice dated 2020-03-09, after this paper came out\. By these dates the paper came out first, so read whether its argument holds without it\.$/);
  assert.match(later.answer, /as retracted, by a notice dated after the paper came out \(R2\)/);

  // A year alone (OpenAlex writes 1 January for it) or the same month does not tell which came first.
  for (const [date, precision, shown] of [["2011-01-01", "year", "2011"], ["2011-01-01", null, "2011"], ["2011-01-01", "month", "2011-01"], ["2011-01-05", "day", "2011-01-05"]] as const) {
    const same = await check(published, list(retracted), { W4245876183: dated(date, precision) });
    assert.match(same.v["R2"]!.rationale, new RegExp(`, retracted by a notice dated ${shown}\\. A paper can cite a retracted work to discuss it, or from before the retraction`));
    assert.match(same.answer, /as retracted \(R2\)/);
  }
});

test("dates within one year are ordered as far as both are stated", async () => {
  const order = async (paperDate: [string, string | null], noticeDate: [string, string | null]) =>
    /, (before|after) this paper came out/.exec((await check({ ...record, publication_date: paperDate[0], publication_date_precision: paperDate[1] }, list(retracted), { W4245876183: dated(...noticeDate) })).v["R2"]!.rationale)?.[1] ?? null;
  assert.equal(await order(["2011-01-05", "day"], ["2011-01-04", "day"]), "before");
  assert.equal(await order(["2011-01-05", "day"], ["2011-01-06", "day"]), "after");
  assert.equal(await order(["2011-04-01", "month"], ["2011-03-31", "day"]), "before");
  // One notice of 27 in a sample was dated 2023-01, by its volume, for a retraction in October 2023.
  assert.equal(await order(["2011-06-05", "day"], ["2011-01-01", "month"]), null);
  assert.equal(await order(["2012-01-05", "day"], ["2011-12-01", "month"]), "before");
  assert.equal(await order(["2011-01-01", "year"], ["2011-06-01", "day"]), null);
  assert.equal(await order(["2011-01-01", null], ["2010-12-31", "day"]), "before");
  assert.equal(await order(["", "day"], ["2010-12-31", "day"]), null);
});

test("the retraction notice is read, not an earlier notice of another kind", async () => {
  const { v, asked } = await check(published, list({ ...retracted, pull_notice_works: [{ ...notice("W7")[0], link_type: "removal" }, ...notice("W8")] }), { W7: dated("2001-01-01", "day"), W8: dated("2009-05-04", "day") });
  assert.match(v["R2"]!.rationale, /retracted by a notice dated 2009-05-04, before/);
  assert.ok(!asked.some((u) => u.includes("W7")));
});

test("without a notice, or without its answer, no date is claimed", async () => {
  const cases: Array<[unknown, Notices]> = [
    [{ ...retracted, pull_notice_works: [] }, {}],
    [{ ...retracted, pull_notice_works: [{ id: "https://evil.example/W1", link_type: "retraction" }] }, {}],
    [{ ...retracted, pull_notice_works: [{ ...notice("W5")[0], link_type: "removal" }] }, { W5: dated("2010-02-01", "day") }],
    [retracted, {}],
    [retracted, { W4245876183: () => { throw new TypeError("Failed to fetch"); } }],
    [retracted, { W4245876183: () => new Response("null") }],
    [retracted, { W4245876183: dated("soon", "day") }],
  ];
  for (const [work, notices] of cases) {
    const { v, answer, asked } = await check(published, list(work), notices);
    assert.ok(asked.every((u) => u.startsWith("https://api.openalex.org/works")) && !asked.some((u) => /works\/W1\b/.test(u)), asked.join("\n"));
    assert.match(v["R2"]!.rationale, /11096-0\)\. A paper can cite a retracted work to discuss it, or from before the retraction/);
    assert.match(answer, /marks as retracted \(R2\)/);
  }
});

test("one order is stated for all only when it holds for all", async () => {
  const other = { ...retracted, doi: "https://doi.org/10.1/b", pull_notice_works: notice("W2") };
  const { v, answer } = await check(published, list(retracted, other), { W4245876183: dated("2010-02-01", "month"), W2: dated("2015-06-01", "day") });
  assert.match(v["R2"]!.rationale, /before this paper came out; .*after this paper came out\. A paper can cite a retracted work to discuss it, or from before the retraction/);
  assert.match(answer, /cites 2 works that OpenAlex marks as retracted \(R2\)/);
  // Only the first three are dated, so four say nothing about all.
  const four = await check(published, list(...[1, 2, 3, 4].map((i) => ({ ...retracted, doi: `https://doi.org/10.1/${i}`, pull_notice_works: notice(`W${i}`) }))), Object.fromEntries([1, 2, 3, 4].map((i) => [`W${i}`, dated(`200${i}-02-01`, "month")])));
  assert.match(four.answer, /cites 4 works that OpenAlex marks as retracted \(R2\)/);
  assert.match(four.v["R2"]!.rationale, /doi:10\.1\/1\), retracted by a notice dated 2001-02,.*doi:10\.1\/2\), retracted by a notice dated 2002-02,.*doi:10\.1\/3\), retracted by a notice dated 2003-02, before this paper came out; and 1 more\./);
  assert.deepEqual(four.asked.slice(2).map((u) => /W\d/.exec(u)?.[0]), ["W1", "W2", "W3"]);
});

test("a replaced work is not counted as retracted", async () => {
  // OpenAlex sets is_retracted, but not is_pulled, on a Cochrane review withdrawn as out of date and on a paper that was retracted and replaced.
  const only = await check(published, list(cochrane));
  assert.equal(only.v["R2"], undefined);
  assert.equal(only.v["R1"]!.status, "supported");
  assert.match(only.v["R1"]!.claim, /does not mark it retracted$/);
  assert.match(only.v["R1"]!.rationale, /marks none of the 15 references it lists for this paper as retracted, apart from 1 it does not count as pulled from the record \(it does so for a paper that a corrected version replaced and for a Cochrane review that went out of date\): “Antiviral treatment for a condition” \(2015, doi:10\.1002\/1\.pub5\)\.$/);
  assert.doesNotMatch(only.answer, /cites/);
  const both = await check(published, list(cochrane, retracted));
  assert.match(both.v["R2"]!.rationale, /^OpenAlex marks 1 of the 15 references .* It marks 1 more but does not count it as pulled from the record \(it does so for .*\): “Antiviral/);
  assert.match(both.answer, /cites 1 work that OpenAlex marks as retracted and pulled from the record \(R2\)/);
  const said = await openalex(published, list(cochrane, retracted)).look();
  assert.match(readResult(said as never, "lookup_scholarly_record", "succeeded"), /marks 1 of the 15 references it lists as retracted and pulled, and 1 as retracted but not pulled from the record$/);
});

test("the paper's own record: replaced is left to the reader, withdrawn counts like retracted", async () => {
  const replaced = await check({ ...published, is_retracted: true, is_pulled: false }, found(0));
  assert.equal(replaced.v["R1"]!.status, "inconclusive");
  assert.match(replaced.v["R1"]!.rationale, /retracted but not pulled from the record, as for a paper that a corrected version replaced or a Cochrane review that went out of date; its title is this paper's first line\. Check whether there is a newer one\./);
  assert.match(replaced.v["R1"]!.claim, /^This version of the paper \(doi:10\.1234\/recall\.1\) is the one that stands$/);
  assert.match(replaced.summary, /^OpenAlex marks this paper's DOI as retracted but not as pulled from the record \(R1\)\./);
  const withdrawn = await check({ ...published, is_retracted: false, is_pulled: true }, found(0));
  assert.equal(withdrawn.v["R1"]!.status, "contradicted");
  assert.match(withdrawn.v["R1"]!.claim, /does not mark it retracted or withdrawn$/);
  assert.match(withdrawn.summary, /^OpenAlex marks this paper's DOI as withdrawn or removed\./);
  const plain = await check({ ...published, is_retracted: true, is_pulled: true }, found(0));
  assert.equal(plain.v["R1"]!.status, "contradicted");
  assert.match(plain.summary, /^OpenAlex marks this paper's DOI as retracted\./);
});

test("the searches ask for what OpenAlex leaves out of a list by default", async () => {
  // A list has no retracted works, unless a filter names them (documentation read on 2026-12-26), and never those of the expansion corpus.
  const byTitle = openalex({ results: [] }, found(0));
  await byTitle.look({ title: "Effects of practice on recall in adults" });
  assert.match(byTitle.asked[0]!, /[?&]include_pulled=true(&|$)/);
  const byDoi = openalex(published, found(0));
  await byDoi.look();
  assert.match(byDoi.asked[1]!, /[?&]corpus=all(&|$)/);
});

test("replaced works are counted apart also past the 25 that are named, and more marks than are read are not a count", async () => {
  // Until the review of 2026-12-26 a replaced work after the 25th was counted as retracted.
  const many = await openalex({ ...published, referenced_works_count: 300 }, list(...Array(25).fill(retracted), cochrane), {}).look();
  assert.deepEqual([many.data.references.retracted_count, many.data.references.retracted.length, many.data.references.not_pulled.length], [25, 25, 1]);
  const over = await check({ ...published, referenced_works_count: 300 }, () => new Response(JSON.stringify({ meta: { count: 140 }, results: Array(100).fill(retracted) })));
  assert.match(over.v["R1"]!.rationale, /The references were not checked for retractions: OpenAlex marks 140 of them, more than this page reads\.$/);
  assert.equal(over.v["R2"], undefined);
});

test("by title: withdrawn and replaced are not called retracted", async () => {
  const title = "Effects of practice on recall in adults with little sleep";
  const say = async (work: object) => (await openalex({ results: [{ ...published, type: "article", ...work }] }, found(0)).look({ title })).data;
  const withdrawn = await say({ title: `WITHDRAWN: ${title}`, is_retracted: false, is_pulled: true });
  assert.deepEqual([withdrawn.is_retracted, withdrawn.withdrawn], [null, true]);
  assert.match(withdrawn.note, /a work with this title is withdrawn or removed, and every other research work with it among/);
  for (const flags of [[false, true], [true, false]]) {
    const both = await openalex({ results: flags.map((is_retracted) => ({ ...published, type: "article", title, is_retracted, is_pulled: true })) }, found(0)).look({ title });
    assert.deepEqual([both.data.is_retracted, both.data.withdrawn], [true, undefined]);
    assert.match(both.data.note, /a work with this title is retracted, and every other research work with it among OpenAlex's top 10 results is retracted or withdrawn too\./);
  }
  const study = "Citation patterns in medicine (a study of retracted articles)";
  const prefixed = await openalex({ results: [{ ...published, type: "article", title: `WITHDRAWN: ${study}`, is_retracted: false, is_pulled: true }] }, found(0)).look({ title: study });
  assert.deepEqual([prefixed.data.is_retracted, prefixed.data.withdrawn], [null, true]);
  // A title typed with its mark is the same work.
  for (const mark of ["WITHDRAWN: ", "RETRACTED: "]) {
    const typed = (await openalex({ results: [{ ...published, type: "article", title: mark + title, is_retracted: mark[0] === "R", is_pulled: true }] }, found(0)).look({ title: mark + title })).data;
    assert.deepEqual([typed.is_retracted, typed.withdrawn], mark[0] === "R" ? [true, undefined] : [null, true]);
  }
  for (const word of ["Withdrawn-depressed", "Withdrawn–depressed"]) {
    const compound = `${word} symptoms in children and adolescents`;
    const plain = (await openalex({ results: [{ ...published, type: "article", title: compound, is_retracted: false, is_pulled: false }] }, found(0)).look({ title: compound })).data;
    assert.deepEqual([plain.is_retracted, plain.withdrawn], [null, undefined]);
  }
  const onlyNotice = await openalex({ results: [{ ...published, type: "retraction", title: `Retraction: ${title}` }, { ...published, type: "article", title, publication_year: 2015 }] }, found(0)).look({ title, year: "2021" });
  assert.match(onlyNotice.data.note, /no unretracted research work with it from within a year of 2021 is among/);
  const inYear = await openalex({ results: [{ ...published, type: "article", title, is_retracted: false, is_pulled: true }, { ...published, type: "article", title, publication_year: 2015 }] }, found(0)).look({ title, year: "2021" });
  assert.match(inYear.data.note, /every other research work with it from within a year of 2021 among/);
  const children = "Withdrawn children and their relationships with peers";
  const suffix = await openalex({ results: [{ ...published, type: "article", title: `${children} (Retracted article)`, is_retracted: false, is_pulled: false }] }, found(0)).look({ title: children });
  assert.deepEqual([suffix.data.is_retracted, suffix.data.withdrawn], [true, undefined]);
  const about = await openalex({ results: [{ ...published, type: "article", title: "A review of retracted articles in medicine and their readers", is_retracted: false, is_pulled: true }] }, found(0)).look({ title: "A review of retracted articles in medicine and their readers" });
  assert.deepEqual([about.data.is_retracted, about.data.withdrawn], [null, true]);
  const byMark = await say({ title: `WITHDRAWN: ${title}`, is_retracted: false, is_pulled: false });
  assert.deepEqual([byMark.is_retracted, byMark.withdrawn], [null, true]);
  const retractedMark = await say({ title: `${title} (Retracted article)`, is_retracted: false, is_pulled: true });
  assert.deepEqual([retractedMark.is_retracted, retractedMark.withdrawn], [true, undefined]);
  const unmarked = await say({ title, is_retracted: false, is_pulled: true });
  assert.deepEqual([unmarked.is_retracted, unmarked.withdrawn], [null, true]);
  const replaced = await say({ title, is_retracted: true, is_pulled: false });
  assert.deepEqual([replaced.is_retracted, replaced.not_pulled], [true, true]);
  assert.match(replaced.note, /is marked as retracted but not as pulled from the record, and/);
  const retractedOne = await say({ title, is_retracted: true, is_pulled: true });
  assert.deepEqual([retractedOne.is_retracted, retractedOne.withdrawn, retractedOne.not_pulled], [true, undefined, undefined]);
  assert.match(retractedOne.note, /a work with this title is retracted, and/);
});

test("a cited title cannot say that the paper's own record was not looked up", async () => {
  const { summary } = await check(published, list({ ...cochrane, title: "Files that were not looked up" }));
  assert.match(summary, /, and looked up the DOI on OpenAlex\./);
  assert.doesNotMatch(summary, /did not complete/);
});
