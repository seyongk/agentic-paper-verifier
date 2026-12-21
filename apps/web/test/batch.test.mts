// Checking a list of papers: each one goes through the same runtime, network and rules as one paper
// on the page, every consent is declined (so only NCBI is contacted), and the CSV keeps every input.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CodedToolSandbox, loadNetwork, loadSite, type CodedToolExecutor } from "../../../packages/core/src/index.ts";
import { parsePlainTextPaper, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { checkPapers, parseBatchInput, toCsv } from "../src/lib/batch.ts";

const ROOT = fileURLToPath(new URL("../public/", import.meta.url));
const contacted: string[] = [];
const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  contacted.push(new URL(url).host);
  if (url === "http://localhost:5173/links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  const name = url.replace("http://localhost:5173/", "");
  if (["agent-manifest.json", "paper_verifier.network.json", "verifier-tools.js"].includes(name)) return new Response(await readFile(ROOT + name, "utf8"));
  return new Response("not found", { status: 404 });
}) as typeof fetch;
const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new (mod[job.className.split(".").pop()!])().invoke(job.args)));
  },
};

const paperText = (doi: string, results: string) =>
  parsePlainTextPaper(["Practice and memory", `doi:${doi}`, "Results", results].join("\n"));

test("parseBatchInput takes one reference per line and drops repeats of the same reference", () => {
  // A DOI may hold commas and semicolons; a PMC URL and a DOI's case name the same paper.
  assert.deepEqual(
    parseBatchInput("PMC1234567\n10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-P\n https://pmc.ncbi.nlm.nih.gov/articles/PMC1234567/\n\n10.5555/A\ndoi:10.5555/a"),
    ["PMC1234567", "10.1002/(SICI)1097-4679(199901)55:1<1::AID-JCLP1>3.0.CO;2-P", "10.5555/A"],
  );
});

test("each paper is checked by the rules, with no third-party contact, and every input reaches the CSV", async () => {
  const site = await loadSite("http://localhost:5173/", fakeFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const papers: Record<string, ReturnType<typeof paperText>> = {
    PMC1000001: paperText("10.5555/one", "The groups differed, t(149) = 1.301, p = .044. Scores rose, t(58) = 2.10, p = .040."),
    PMC1000002: paperText("10.5555/two", "Scores rose, t(58) = 2.10, p = .040."),
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  contacted.length = 0;
  const seen: number[] = [];
  try {
    const rows = await checkPapers(["PMC1000001", "not a ref", "PMC1000002", "PMC1000003", "10.5555/ONE"], {
      network,
      codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
      pageOrigin: "http://localhost:5173",
      pauseMs: 0,
      onRow: (_r, i) => seen.push(i),
      open: async (ref) => {
        const id = "pmcid" in ref ? ref.pmcid : ref.doi.toLowerCase() === "10.5555/one" ? "PMC1000001" : "";
        if (!papers[id]) throw new Error("No PubMed Central record with this DOI was found");
        return { paper: papers[id]!, pmcid: id };
      },
    });
    assert.deepEqual(seen, [0, 1, 2, 3, 4]);
    const [one, bad, two, missing, again] = rows;
    // The same paper by its DOI is not checked or counted a second time.
    assert.ok(again && !again.ok && /same paper as an earlier line/.test(again.error));
    assert.ok(one?.ok && one.numbers === 2 && one.mismatches.length === 1, JSON.stringify(one));
    assert.ok(one.ok && one.mismatches[0]!.printed.includes("t(149) = 1.301") && one.mismatches[0]!.significance === "changes");
    assert.ok(two?.ok && two.mismatches.length === 0 && two.numbers === 1);
    assert.ok(bad && !bad.ok && /Not a PMCID or DOI/.test(bad.error));
    assert.ok(missing && !missing.ok && /No PubMed Central record/.test(missing.error));
    // Declined consent: no OpenAlex, no MCP server, nothing but this site's own files.
    assert.deepEqual([...new Set(contacted)], ["localhost:5173"]);
    const csv = toCsv(rows);
    assert.equal(csv.trim().split("\r\n").length, 6);
    assert.match(csv, /"PMC1000001","10\.5555\/one","PMC1000001","Practice and memory","2","0","C\d+","t\(149\) = 1\.301, p = \.044","changes"/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a CSV cell that a spreadsheet would run as a formula is neutralised", () => {
  const csv = toCsv([{ input: "=HYPERLINK(\"x\")", ok: false, error: "+1" }]);
  assert.match(csv, /^"input".*\r\n"'=HYPERLINK\(""x""\)",.*,"'\+1"\r\n$/s);
});

test("an F printed with the Wilks' Λ it comes from is marked undecided, not as changing significance", async () => {
  const site = await loadSite("http://localhost:5173/", fakeFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const paper = paperText("10.5555/mv", "A MANOVA revealed a significant Group × Time interaction, Wilks’ Λ = 0.957, F (4, 436) = 2.304, p = 0.049.");
  const [row] = await checkPapers(["PMC1000009"], {
    network,
    codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
    pageOrigin: "http://localhost:5173",
    pauseMs: 0,
    open: async () => ({ paper, pmcid: "PMC1000009" }),
  });
  assert.ok(row?.ok && row.mismatches.length === 1, JSON.stringify(row));
  assert.equal(row.mismatches[0]!.significance, "undecided");
});

test("a paper with no result the rules can check is not reported as clean", async () => {
  const site = await loadSite("http://localhost:5173/", fakeFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  const paper = paperText("10.5555/none", "Participants enjoyed the task and most returned the next week.");
  const [row] = await checkPapers(["PMC1000010"], {
    network,
    codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }),
    pageOrigin: "http://localhost:5173",
    pauseMs: 0,
    open: async () => ({ paper, pmcid: "PMC1000010" }),
  });
  // The dialog's badge reads "no result to check" for this, not the green "no mismatch".
  assert.ok(row?.ok && row.numbers === 0 && row.mismatches.length === 0, JSON.stringify(row));
});
