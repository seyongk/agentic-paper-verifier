// Opening an open-access paper by PMCID or DOI: the JATS parser and the two fetches, with a made-up
// article (no real paper's text is kept in the repository) and a stubbed fetch.
import assert from "node:assert/strict";
import test from "node:test";
import { parseJats } from "../../../packages/core/src/verifier/jats.ts";
import { CORRECTION_EVIDENCE, findPercentages, findReportedTests } from "../../../packages/core/src/verifier/extract.ts";
import { openArticle, parseArticleRef } from "../src/lib/pmc.ts";

const JATS = `<?xml version="1.0"?>
<!DOCTYPE pmc-articleset PUBLIC "-//NLM//DTD ARTICLE SET 2.0//EN" "x.dtd">
<pmc-articleset><article article-type="research-article" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:mml="http://www.w3.org/1998/Math/MathML">
<front><journal-meta><journal-title-group><journal-title>Journal of Made-up Results</journal-title></journal-title-group></journal-meta>
<article-meta>
<article-id pub-id-type="pmcid">PMC1234567</article-id><article-id pub-id-type="doi">10.5555/made.up.1</article-id>
<title-group><article-title>Practice &amp; <italic>memory</italic>: a test</article-title></title-group>
<pub-date pub-type="epub"><year>2025</year></pub-date><pub-date pub-type="collection"><year>2026</year></pub-date>
<permissions><license license-type="open-access" xlink:href="https://creativecommons.org/licenses/by/4.0/"><license-p>CC BY</license-p></license></permissions>
<abstract><p>Practice helped, t(58) = 2.10, p = .02.</p></abstract>
<abstract abstract-type="graphical"><p>Not this one.</p></abstract>
</article-meta></front>
<body>
<sec><title>Methods</title><p>Sixty adults took part.</p>
  <sec><title>Analysis</title><p>Tests were two-tailed.<!-- note --> <fig><caption><p>Figure text t(9) = 9.9, p = .9</p></caption></fig></p></sec>
</sec>
<sec><title>Results</title><p>Gender did not differ, &#x03C7;<sup>2</sup>(1, N = 75) = 2.47, p = 0.125.</p>
<table-wrap><table><tr><td>t(1) = 1, p = .5</td></tr></table></table-wrap>
<p>The interaction was F(2, 116) = 2.91, p &lt; .05.</p></sec>
</body>
<back><ref-list><ref><mixed-citation>Someone (2020) t(3) = 1, p = .4</mixed-citation></ref></ref-list></back>
</article></pmc-articleset>`;

test("parseJats reads metadata, the abstract and nested sections, and leaves figures and references out", () => {
  const { paper, license, pmcid } = parseJats(JATS);
  assert.equal(paper.title, "Practice & memory: a test");
  assert.equal(paper.venue, "Journal of Made-up Results");
  assert.equal(paper.year, 2025);
  assert.equal(paper.doi, "10.5555/made.up.1");
  assert.equal(pmcid, "PMC1234567");
  assert.equal(license, "https://creativecommons.org/licenses/by/4.0/");
  assert.equal(paper.source.kind, "fetched");
  assert.deepEqual(paper.sections.map((s) => s.heading), ["Abstract", "Methods", "Methods: Analysis", "Results", "Table"]);
  assert.equal(paper.sections[0]!.text, "Practice helped, t(58) = 2.10, p = .02.");
  assert.equal(paper.sections[2]!.text, "Tests were two-tailed.");
  const all = paper.sections.map((s) => s.text).join("\n");
  assert.doesNotMatch(all, /t\(9\)|t\(3\)|Not this one/);
  // χ<sup>2</sup> reads as χ2, which the extractor finds.
  assert.deepEqual(findReportedTests(paper.sections[3]!.text).map((t) => t.test), ["chi2", "F"]);
});

test("parseJats refuses an article without body text and malformed XML", () => {
  assert.throws(() => parseJats(JATS.replace(/<body>[\s\S]*<\/body>/, "")), /no body text/);
  const plain = parseJats(JATS.replace(/<license [^>]*>.*?<\/license>/, "<license><license-p>Free to read.</license-p></license>"));
  assert.match(plain.paper.source.note!, /License: Free to read\.$/);
  assert.throws(() => parseJats("<article><front></article>"), /does not close/);
  assert.throws(() => parseJats("<article><body><sec><p>x</p></sec></body>"), /not closed/);
});

const bodyOf = (inner: string) => {
  const { paper } = parseJats(`<article><front><article-meta><title-group><article-title>T</article-title></title-group></article-meta></front><body><sec><title>R</title>${inner}</sec></body></article>`);
  return paper.sections.map((s) => s.text).join("\n");
};

test("parseJats keeps numbers as printed around superscripts, formulas, lists and boxes", () => {
  // A citation in a superscript is not part of the p value.
  const cited = bodyOf(`<p>z = 1.96, p = .05<sup><xref ref-type="bibr" rid="R9">9</xref></sup>.</p><p>t(20) = 2.1, p = .048<xref ref-type="bibr" rid="R2"><sup>2</sup></xref>.</p>`);
  assert.deepEqual(findReportedTests(cited).map((t) => t.reportedP), [".05", ".048"]);
  // A citation range in a plain superscript is set apart from the p value.
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = 1.96, p = .05<sup>9–11</sup>.</p>`)).map((t) => t.reportedP), [".05"]);
  // A power is not joined to the digit before it, nor read as a count.
  const power = bodyOf(`<p>Of the 10<sup>3</sup> cells, 1,000 of 2,000 (50%) responded. 10<sup>3</sup> of 2,000 cells (50%) moved.</p>`);
  assert.match(power, /10\^\(3\) cells/);
  assert.deepEqual(findPercentages(power).map((x) => [x.count, x.total]), [[1000, 2000]]);
  // A fraction is not read as its digits joined.
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = <inline-formula><mml:math><mml:mfrac><mml:mn>1</mml:mn><mml:mn>2</mml:mn></mml:mfrac></mml:math></inline-formula>, p = .617.</p>`)), []);
  // TeX spacing and a formula with no MathML or TeX keep the power of ten.
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = 3.89, p = <inline-formula><tex-math>$1.0\\,\\times\\,10^{-4}$</tex-math></inline-formula>.</p>`)), []);
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = 3.89, p = 1.0<inline-formula>× 10<sup>−4</sup></inline-formula>.</p>`)), []);
  const grouped = findReportedTests(bodyOf(`<p>Z = 6.12, P &lt; <inline-formula><tex-math>$0.000\\,01$</tex-math></inline-formula>.</p>`));
  assert.deepEqual(grouped.map((t) => t.reportedP), ["0.00001"]);
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = 3.89, p = <inline-formula><tex-math>$1.0\\hspace{0.17em}\\times 10^{-4}$</tex-math></inline-formula>.</p>`)), []);
  assert.deepEqual(findReportedTests(bodyOf(`<p>z = <inline-formula><tex-math>$\\frac{{1}}{{2}}$</tex-math></inline-formula>, p = .617.</p>`)), []);
  // A p value written with a power of ten in a formula is not read as its mantissa.
  const mml = bodyOf(`<p>z = 3.89, p = 1.0<inline-formula><alternatives><mml:math><mml:mo>×</mml:mo><mml:msup><mml:mn>10</mml:mn><mml:mrow><mml:mo>−</mml:mo><mml:mn>4</mml:mn></mml:mrow></mml:msup></mml:math><inline-graphic xlink:href="x.gif"/></alternatives></inline-formula>.</p>`);
  assert.match(mml, /1\.0 ×10\^\(−4\)/);
  assert.deepEqual(findReportedTests(mml), []);
  const tex = bodyOf(`<p>z = 3.89, p = 1.0<inline-formula><tex-math><![CDATA[\\documentclass[12pt]{minimal}\\begin{document}$\\times 10^{-4}$\\end{document}]]></tex-math></inline-formula>.</p>`);
  assert.match(tex, /1\.0 × 10\^\(-4\)/);
  assert.deepEqual(findReportedTests(tex), []);
  // List items are separate words.
  const list = bodyOf(`<list><list-item><p>Stage 1</p></list-item><list-item><p>2 of 20 (10%) responded.</p></list-item></list>`);
  assert.deepEqual(findPercentages(list).map((x) => [x.count, x.total]), [[2, 20]]);
  // A boxed note is kept, so a correction it states still counts as evidence.
  const boxed = bodyOf(`<boxed-text><p>All p values were Bonferroni adjusted.</p></boxed-text><p>z = 1.96, p = .10.</p>`);
  assert.match(boxed, CORRECTION_EVIDENCE);
});

test("parseArticleRef accepts PMCIDs and DOIs in their usual written forms", () => {
  assert.deepEqual(parseArticleRef(" pmc1234567 "), { pmcid: "PMC1234567" });
  assert.deepEqual(parseArticleRef("https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/"), { pmcid: "PMC1234567" });
  assert.deepEqual(parseArticleRef("https://doi.org/10.3389/fpsyg.2025.1612768"), { doi: "10.3389/fpsyg.2025.1612768" });
  // A doi.org link's query and fragment never reach the search.
  assert.deepEqual(parseArticleRef("https://doi.org/10.5555/paper?token=secret123#access_token=x"), { doi: "10.5555/paper" });
  assert.deepEqual(parseArticleRef("doi:10.5555/paper?token=secret123#access_token=x"), { doi: "10.5555/paper" });
  assert.deepEqual(parseArticleRef("https://doi.org/10.1002/(SICI)1097-0258(19980430)17%3A8%3C857"), { doi: "10.1002/(SICI)1097-0258(19980430)17:8<857" });
  assert.deepEqual(parseArticleRef("doi: 10.3389/fpsyg.2025.1612768."), { doi: "10.3389/fpsyg.2025.1612768" });
  assert.equal(parseArticleRef("a paper about memory"), null);
});

// A fake NCBI: esearch finds two records for the DOI's words, esummary shows only the second has that DOI.
const ncbi = (url: string) => {
  if (url.includes("/esearch.fcgi")) return new Response(JSON.stringify({ esearchresult: { idlist: ["999", "1234567"] } }));
  if (url.includes("/esummary.fcgi"))
    return new Response(JSON.stringify({ result: { uids: ["999", "1234567"], "999": { articleids: [{ idtype: "doi", value: "10.5555/made.up.10" }, { idtype: "pmcid", value: "PMC999" }] }, "1234567": { articleids: [{ idtype: "pmcid", value: "PMC1234567" }, { idtype: "doi", value: "10.5555/made.up.1" }] } } }));
  return new Response(String(url).includes("id=1234567&") ? JATS : "<pmc-articleset/>");
};

test("openArticle finds a DOI's exact PubMed Central record at NCBI, then reads it, without credentials", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), ...(init ? { init } : {}) });
    return ncbi(String(url));
  }) as typeof fetch;
  try {
    const { paper } = await openArticle({ doi: "10.5555/MADE.UP.1" });
    assert.equal(paper.title, "Practice & memory: a test");
    assert.match(calls[0]!.url, /^https:\/\/eutils\.ncbi\.nlm\.nih\.gov\/entrez\/eutils\/esearch\.fcgi\?db=pmc&term=10\.5555%2FMADE\.UP\.1%5Bdoi%5D&/);
    assert.match(calls[1]!.url, /\/esummary\.fcgi\?db=pmc&id=999%2C1234567&/);
    assert.match(calls[2]!.url, /\/efetch\.fcgi\?db=pmc&id=1234567&/);
    assert.equal(calls.length, 3);
    for (const c of calls) assert.equal(c.init?.credentials, "omit");
    // A refused request ("Failed to fetch", or 429) is tried again, four times at most; then the message says which host.
    let n = 0;
    globalThis.fetch = (async (url: string) => {
      n++;
      if (n === 1) throw new TypeError("Failed to fetch");
      if (n === 3) return new Response("", { status: 429 });
      return ncbi(String(url));
    }) as typeof fetch;
    assert.equal((await openArticle({ doi: "10.5555/made.up.1" }, undefined, 1)).paper.title, "Practice & memory: a test");
    assert.equal(n, 5);
    let tries = 0;
    globalThis.fetch = (async (url: string) => {
      if (++tries % 5) throw new TypeError("Failed to fetch");
      return ncbi(String(url));
    }) as typeof fetch;
    assert.equal((await openArticle({ doi: "10.5555/made.up.1" }, undefined, 1)).paper.title, "Practice & memory: a test", "four refusals before each answer");
    tries = 0;
    globalThis.fetch = (async () => {
      tries++;
      throw new TypeError("Failed to fetch");
    }) as typeof fetch;
    await assert.rejects(openArticle({ pmcid: "PMC1" }, undefined, 1), /^Error: eutils\.ncbi\.nlm\.nih\.gov could not be reached\. Try again in a moment\.$/);
    assert.equal(tries, 5);
    globalThis.fetch = (async () => new Response("", { status: 500 })) as typeof fetch;
    await assert.rejects(openArticle({ pmcid: "PMC1" }, undefined, 1), /^Error: PubMed Central answered 500$/);
    // No record, or records whose DOI only shares words with this one, is not a match.
    globalThis.fetch = (async () => new Response(JSON.stringify({ esearchresult: { idlist: [] } }))) as typeof fetch;
    await assert.rejects(openArticle({ doi: "10.5555/none" }), /No PubMed Central record with this DOI was found/);
    globalThis.fetch = (async (url: string) => ncbi(String(url))) as typeof fetch;
    await assert.rejects(openArticle({ doi: "10.5555/made.up" }), /No PubMed Central record with this DOI was found/);
    globalThis.fetch = (async () => new Response(JATS.replace(/<body>[\s\S]*<\/body>/, ""))) as typeof fetch;
    await assert.rejects(openArticle({ pmcid: "PMC1234567" }), /does not offer PMC1234567's full text/);
  } finally {
    globalThis.fetch = real;
  }
});
