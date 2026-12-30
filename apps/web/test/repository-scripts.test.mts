// Finding a paper's own scripts: which addresses are repositories, which of them the paper calls
// its own, and what is listed and fetched from GitHub and Zenodo. No request leaves the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import { outline, parseJats, parsePlainTextPaper, repositoriesIn, repositoryOf, type PaperRepository } from "@apv/core/verifier";
import { isAnotherPaper, MAX_CODE_BYTES, readCodeFiles, scriptsForArticle } from "../src/lib/code-files.ts";
import { canList, fetchScripts, listScripts } from "../src/lib/repository-scripts.ts";

const SHA = "a".repeat(40);
const jats = (body: string, back = "", meta = "") =>
  `<article><front><article-meta><title-group><article-title>T</article-title></title-group>${meta}</article-meta></front><body><sec><title>Methods</title><p>We ran tests.</p>${body}</sec></body>${back ? `<back>${back}</back>` : ""}</article>`;

/** Answers each address from a table and records what was asked. */
async function withFetch<T>(answers: Record<string, () => Response>, work: (asked: Array<{ url: string; init: RequestInit }>) => Promise<T>): Promise<T> {
  const real = globalThis.fetch;
  const asked: Array<{ url: string; init: RequestInit }> = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    asked.push({ url, init });
    return answers[url]?.() ?? new Response("Not Found", { status: 404 });
  }) as typeof fetch;
  try {
    return await work(asked);
  } finally {
    globalThis.fetch = real;
  }
}
const github = (over: Partial<PaperRepository> = {}): PaperRepository => ({ host: "github", id: "lab/study", url: "https://github.com/lab/study", sentence: "", own: true, ...over });
const zenodo = (id: string): PaperRepository => ({ host: "zenodo", id, url: `https://zenodo.org/records/${id}`, sentence: "", own: true });
const blob = (path: string, size = 100, mode = "100644") => ({ path, type: "blob", mode, size });

test("repositoryOf reads repository addresses and rebuilds the link from their parts", () => {
  const id = (a: string) => {
    const r = repositoryOf(a);
    return r && [r.host, r.id, r.ref, r.path].filter(Boolean).join(" ");
  };
  assert.equal(id("https://github.com/oagmz/SAFE.git."), "github oagmz/SAFE");
  assert.equal(id("github.com/lab/study/tree/v1.0/R/models)"), "github lab/study v1.0 R/models");
  assert.equal(id("https://github.com/topel‐research‐group/Bamboozle,"), "github topel-research-group/Bamboozle");
  assert.equal(id("https://github.com/topics/statistics"), null);
  assert.equal(id("https://github.com/lab"), null);
  assert.equal(id("https://notgithub.com/lab/study"), null);
  assert.equal(id("https://sandbox.zenodo.org/records/123456"), null, "another site's record 123456");
  assert.equal(id("https://github.com/lab/study/releases/tag/v1.0"), "github lab/study v1.0");
  assert.equal(id(`https://github.com/lab/study/commit/${SHA}`), `github lab/study ${SHA}`);
  assert.equal(id("https://github.com/lab/study/issues/4"), "github lab/study");
  assert.equal(id("https://github.com/lab/study%2D2/tree/v1"), null, "never the repository whose name it starts with");
  assert.equal(id("https://github.com/lab/study/releases/tag/v1(beta)"), "github lab/study v1(beta)");
  assert.equal(id("https://github.com/lab/study)."), "github lab/study");
  assert.equal(id("https://doi.org/10.5281/zenodo.14936737"), "zenodo 14936737");
  assert.equal(id("https://zenodo.org/record/14936737#.Y"), "zenodo 14936737");
  assert.equal(id("10.6084/m9.figshare.28917491.v2"), "figshare 28917491");
  assert.equal(id("https://doi.org/10.17605/OSF.IO/AF2JC"), "osf af2jc");
  assert.equal(id("https://doi.org/10.31234/osf.io/habg9"), null, "a preprint is no project");
  assert.equal(repositoryOf("https://osf.io/gpuwk/?view_only=6bf91ff58be1421a8c216cb6ae65cc0a")!.url, "https://osf.io/gpuwk/?view_only=6bf91ff58be1421a8c216cb6ae65cc0a");
  assert.equal(repositoryOf('https://github.com/lab/study/tree/main/a"onclick=x')!.url, "https://github.com/lab/study/tree/main/a%22onclick%3Dx");
});

test("the repository a paper calls its own comes before the software it used", () => {
  const { paper } = parseJats(
    jats(
      `<p>Reads were trimmed with Porechop (<ext-link xlink:href="https://github.com/rrwick/Porechop">Porechop</ext-link>).</p>`,
      `<sec sec-type="data-availability"><title>Data availability</title><p>The analysis code is available <ext-link xlink:href="https://github.com/lab/study">here</ext-link>. Data are on Zenodo.</p></sec>
       <ref-list><ref><mixed-citation>Smith J. Data. <pub-id>10.5281/zenodo.17196223</pub-id><year>2025</year></mixed-citation></ref></ref-list>`,
    ),
  );
  assert.deepEqual(paper.repositories!.map((r) => [r.host, r.id, r.own]), [["github", "lab/study", true], ["github", "rrwick/Porechop", false], ["zenodo", "17196223", false]]);
  assert.equal(paper.repositories![0]!.sentence, "The analysis code is available here.");
  assert.ok(!JSON.stringify(outline(paper)).includes("github"), "agents are not told of the links");
});

test("a citation number after an address is not read into it, and PLOS's data availability field is read", () => {
  const { paper } = parseJats(jats(`<p>Scripts are available at 10.5281/zenodo.16893730<sup><xref ref-type="bibr">46</xref></sup>.</p>`, "", `<custom-meta-group><custom-meta><meta-name>Data Availability</meta-name><meta-value>All scripts are available from https://osf.io/nf5x9.</meta-value></custom-meta></custom-meta-group>`));
  assert.deepEqual(paper.repositories!.map((r) => `${r.host} ${r.id} ${r.own}`).sort(), ["osf nf5x9 true", "zenodo 16893730 true"]);
});

test("a pasted paper's links are read from its text", () => {
  const paper = parsePlainTextPaper("Title\n\nMethods\nWe ran tests.\n\nData availability\nOur code is available at https://github.com/lab/study.\n\nReferences\n1. Porechop. https://github.com/rrwick/Porechop");
  assert.deepEqual(paper.repositories!.map((r) => [r.id, r.own]), [["lab/study", true], ["rrwick/Porechop", false]]);
  assert.equal(parsePlainTextPaper("Title\n\nMethods\nWe ran tests.").repositories, undefined);
  assert.equal(repositoriesIn([{ heading: "", text: "https://github.com/a/b and https://github.com/A/B/tree/v2", links: [] }]).map((r) => r.ref).join(), "v2", "one repository, with the version one link names");
});

test("text that only looks like an address gives none, and a sentence stays with its own address", () => {
  const ids = (text: string) => repositoriesIn([{ heading: "", text, links: [] }]).map((r) => r.id);
  assert.deepEqual(ids("See https://notgithub.com/lab/study and https://sandbox.zenodo.org/records/123456 and https://example.org/github.com/lab/study."), []);
  assert.deepEqual(ids("Globe10.5281/zenodo.3939050 (2020)https://github.com/lab/ahttps://github.com/lab/b"), ["3939050", "lab/a", "lab/b"]);
  const [r] = repositoriesIn([
    { heading: "", text: "Our analysis code is available at https://github.com/lab/study. Heavy metals were low.", links: [] },
    { heading: "", text: "Do not use https://github.com/lab/study/tree/v1.", links: [] },
  ]);
  assert.deepEqual([r!.ref, r!.sentence], [undefined, "Our analysis code is available at https://github.com/lab/study."]);
});

test("long runs of text, many links and long blank cells are read in time", async () => {
  const quick = async (name: string, work: () => unknown) => {
    const t0 = performance.now();
    await work();
    assert.ok(performance.now() - t0 < 1500, `${name} took ${Math.round(performance.now() - t0)} ms`);
  };
  const text = (t: string) => () => repositoriesIn([{ heading: "", text: t, links: [] }]);
  await quick("a long sequence", text("a".repeat(200_000)));
  await quick("a long address", text(`https://github.com/lab/study${").".repeat(100_000)}x`));
  await quick("many links", text("See https://github.com/a/b. ".repeat(20_000)));
  await quick("slashes before a citation", () => parseJats(jats(`<p>${"a/".repeat(100_000)} text${"<sup>1</sup>".repeat(200)}</p>`)));
  const nb = JSON.stringify({ cells: [{ cell_type: "code", source: `x${"\n".repeat(500_000)}y` }] });
  await quick("a notebook of blank lines", () => readCodeFiles([new File([nb], "a.ipynb")], () => []));
});

test("GitHub's scripts are listed at one commit, its own folders first", async () => {
  const tree = { tree: [blob("tests/test_a.R"), blob("R/fit.R"), blob("analysis.ipynb"), blob("README.md"), blob("link.R", 9, "120000"), blob("renv/activate.R"), { path: "R", type: "tree" }, blob("a\u202Eb.R"), blob("huge.R", 100_001)] };
  await withFetch(
    {
      "https://api.github.com/repos/lab/study/commits/HEAD": () => new Response(SHA),
      [`https://api.github.com/repos/lab/study/git/trees/${SHA}?recursive=1`]: () => Response.json(tree),
      [`https://raw.githubusercontent.com/lab/study/${SHA}/R/fit.R`]: () => new Response("wilcox.test(x)\n"),
    },
    async (asked) => {
      const l = await listScripts(github());
      assert.deepEqual(l.scripts.map((s) => s.path), ["analysis.ipynb", "R/fit.R", "tests/test_a.R"]);
      assert.equal(l.from, "github.com/lab/study at commit aaaaaaa");
      assert.match(l.note!, /current files, which may have changed since the paper\. 1 larger than 100 KB is left out\./);
      const { code, notes } = await readCodeFiles(await fetchScripts([l.scripts[1]!]), () => []);
      assert.deepEqual([code, notes], [[{ path: "R/fit.R", language: "r", content: "wilcox.test(x)" }], []]);
      assert.ok(asked.every((a) => a.init.credentials === "omit" && a.init.referrerPolicy === "no-referrer"));
    },
  );
});

test("a link's tag and folder are kept, and a tag that is gone is said to be", async () => {
  const listed = (ref: string) => ({
    [`https://api.github.com/repos/lab/study/commits/${ref}`]: () => new Response(SHA),
    [`https://api.github.com/repos/lab/study/git/trees/${SHA}?recursive=1`]: () => Response.json({ tree: [blob("a.R"), blob("paper/b.R")] }),
  });
  await withFetch(listed("v1.0"), async () => {
    const l = await listScripts(github({ ref: "v1.0", path: "paper" }));
    assert.deepEqual([l.scripts.map((s) => s.path), l.from, l.note], [["paper/b.R"], "github.com/lab/study at v1.0, commit aaaaaaa", undefined]);
  });
  await withFetch(listed("v1.0"), async () => {
    const l = await listScripts(github({ ref: "v1.0", path: "docs" }));
    assert.equal(l.scripts.length, 2);
    assert.match(l.note!, /“docs”, has no script this page reads, so these are the whole repository's/);
  });
  await withFetch(listed("main"), async () => assert.match((await listScripts(github({ ref: "main" }))).note!, /“main” usually moves with new work/));
  await withFetch(listed("HEAD"), async (asked) => {
    const l = await listScripts(github({ ref: "HEAD", path: "paper" }));
    assert.deepEqual([l.scripts.map((s) => s.path), asked.length], [["paper/b.R"], 2]);
    assert.doesNotMatch(l.note!, /did not find/);
  });
  await withFetch(listed("HEAD"), async () => {
    const l = await listScripts(github({ ref: "v9", path: "paper" }));
    assert.equal(l.scripts.length, 2);
    assert.match(l.note!, /names a version, “v9”, that this page did not find\. These are the repository's current files/);
  });
});

test("a private repository, a used-up limit and a redirect to another host are named", async () => {
  await withFetch({}, async () => assert.rejects(listScripts(github()), /shows no files at github\.com\/lab\/study/));
  await withFetch({ "https://api.github.com/repos/lab/study/commits/HEAD": () => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0" } }) }, async () => assert.rejects(listScripts(github()), /only so many requests an hour/));
  await withFetch({ "https://api.github.com/repos/lab/study/commits/v1.0": () => new Response("", { status: 503 }), "https://api.github.com/repos/lab/study/commits/HEAD": () => new Response(SHA) }, async () => assert.rejects(listScripts(github({ ref: "v1.0" })), /GitHub answered 503/, "an outage is not a missing version"));
  const away = () => Object.defineProperty(new Response(SHA), "url", { value: "https://elsewhere.example/x" });
  await withFetch({ "https://api.github.com/repos/lab/study/commits/HEAD": away }, async () => assert.rejects(listScripts(github()), /sent this request to another site/));
});

test("a Zenodo record lists its own scripts, else those of the GitHub release it links to, else names its archive", async () => {
  await withFetch({ "https://zenodo.org/api/records/11": () => Response.json({ id: 12, files: [{ key: "build model.py", size: 5 }, { key: "data.csv", size: 9 }] }) }, async () => {
    const l = await listScripts(zenodo("11"));
    assert.deepEqual([l.from, l.scripts], ["zenodo.org/records/12", [{ path: "build model.py", size: 5, url: "https://zenodo.org/api/records/12/files/build%20model.py/content" }]]);
  });
  const release = { id: 11, files: [{ key: "lab/study-v1.0.zip", size: 5 }], metadata: { related_identifiers: [{ relation: "cites", identifier: "https://github.com/other/tool" }, { relation: "isSupplementTo", identifier: "https://github.com/lab/study/tree/v1.0" }] } };
  await withFetch(
    {
      "https://zenodo.org/api/records/11": () => Response.json(release),
      "https://api.github.com/repos/lab/study/commits/v1.0": () => new Response(SHA),
      [`https://api.github.com/repos/lab/study/git/trees/${SHA}?recursive=1`]: () => Response.json({ tree: [blob("a.R")] }),
    },
    async () => assert.equal((await listScripts(zenodo("11"))).from, "github.com/lab/study at v1.0, commit aaaaaaa, which Zenodo record 11 links to"),
  );
  await withFetch({ "https://zenodo.org/api/records/11": () => Response.json({ id: 11, files: [{ key: "code.zip", size: 5 }] }) }, async () => {
    const l = await listScripts(zenodo("11"));
    assert.equal(l.scripts.length, 0);
    assert.match(l.note!, /one archive, code\.zip, which this page does not unpack/);
  });
  assert.deepEqual([github(), zenodo("1"), { ...github(), host: "osf" as const }].map(canList), [true, true, false]);
});

test("another paper's text is told from an edit of the same one", () => {
  const a = `Paper A\n\nMethods\n${"We used a t test on every group. ".repeat(40)}`;
  const b = `Paper B\n\nMethods\n${"A regression was fitted to all sites. ".repeat(40)}`;
  for (const next of [b, "P", ""]) assert.ok(isAnotherPaper(a, next), JSON.stringify(next.slice(0, 9)));
  for (const next of [a, `${a} More.`, a.replace("Methods", "Methods and materials"), a.slice(0, a.length / 2)]) assert.ok(!isAnotherPaper(a, next));
  assert.ok(!isAnotherPaper("  \n", b), "scripts attached before any text stay");
});

test("scripts attached with no text in the draft go to the article opened by its number", () => {
  const code = [{ path: "fit.R", language: "r" as const, content: "t.test(x)" }];
  assert.deepEqual(scriptsForArticle({ text: " \n", code }), code);
  assert.deepEqual(scriptsForArticle({ text: "Methods\nWe ran tests.", code }), [], "they belong to the pasted text");
});

test("a notebook is attached as a script of its cells, without its outputs", async () => {
  const nb = { cells: [{ cell_type: "markdown", source: ["# Fit\n", "two-sided"] }, { cell_type: "code", source: ["t.test(x)\n"], outputs: [{ data: "z".repeat(MAX_CODE_BYTES) }] }, { cell_type: "code", source: [] }], metadata: { language_info: { name: "R" } } };
  const { code, notes } = await readCodeFiles([new File([JSON.stringify(nb)], "fit.ipynb"), new File(["{}"], "bad.ipynb")], () => []);
  assert.deepEqual(code, [{ path: "fit.ipynb", language: "r", content: "# %% [markdown]\n# # Fit\n# two-sided\n\n# %%\nt.test(x)" }]);
  assert.deepEqual(notes, ["bad.ipynb is not a Jupyter notebook this page can read."]);
});
