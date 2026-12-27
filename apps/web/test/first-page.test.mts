// Tools that fetch the page without running it got an empty body: a title and nothing to read.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { REAL_FINDING } from "../src/demo/real-finding.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const root = /<div id="root">([\s\S]*)<\/div>\s*<script type="module"/.exec(html)?.[1] ?? "";
const text = root.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the HTML says what the site is, what it found and how to try it, without running a script", () => {
  for (const part of ["open agentic website", "What it found", "Try it without a key", "/agent-manifest.json"]) {
    assert.ok(root.includes(part), part);
  }
  assert.doesNotMatch(root, /\sstyle=|<script/, "the site's Content-Security-Policy refuses inline styles and scripts");
});

test("its figures are the ones on the real papers page", () => {
  const page = read("../public/real-papers.html").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /36 contradictions were planted\. The agents, on a free model, found 23 and marked 3 more as uncertain, with 6 false alarms on 36 steps/);
  assert.match(page, /26 of 36 \(72%\)/);
  assert.match(page, /23 of 36/);
  assert.match(page, /6 of 36 \(17%\)/);
  assert.match(text, /In 40 papers .* 75 in all, of which 11, in 4 papers,/);
  assert.match(page, /recomputed 75 test results in 11 of them and found these 11 in 4 papers/);
  assert.match(text, /In 300 newer papers .* recomputed 1,922 test results and ratios: 15, in 7 papers, do not fit/);
  assert.match(page, /They do not fit, in 7 papers 7 8 15 /);
});

test("the cards on the real papers page say what its tables and sections say", () => {
  const page = read("../public/real-papers.html");
  const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const cards = [.../<ul class="cards">([\s\S]*?)<\/ul>/.exec(page)![1]!.matchAll(/<a href="#([\w-]+)">([\s\S]*?)<\/a>/g)].map(([, id, card]) => [id!, plain(card!)]);
  const section = (id: string) => plain(page.slice(page.indexOf(`<h2 id="${id}">`)).split(/<h2[^>]*>/)[1]!);
  assert.deepEqual(cards, [
    ["code", "Code against Methods Line 64 runs t tests where a published paper says Wilcoxon. The script is the one its authors share."],
    ["code-test", "Differences we planted 23 of 36 found in the scripts of 12 papers, and 3 more marked uncertain. False alarms: 6 on 36 steps that agree."],
    ["p-values", "Printed p values 11 of 75 recomputed test results do not fit their printed p value. Of 40 papers drawn at random, 11 had results we could recompute and 4 of them a mismatch."],
    ["tables", "Text and tables of newer papers 15 of 1,922 test results and ratios do not fit their own numbers, one of them through our own mistake. We found some to recompute in 116 of 300 papers."],
    ["retracted", "Retracted references 24 of 26 papers whose references match a retraction in the Retraction Watch data are flagged by our check. The 26 come from 3,000 new papers."],
  ]);
  // The numbered list starts at 61, so its fourth line is 64.
  const lines = /<ol class="lines" start="61">([\s\S]*?)<\/ol>/.exec(page)![1]!.match(/<li>.*<\/li>/g)!;
  assert.match(plain(lines[3]!), /^pairwise\.t\.test/);
  assert.match(section("code"), /A Pairwise Wilcox test within the/);
  assert.match(section("retracted"), /cite a work listed as retracted 15 \(0\.8%\) 11 \(1\.1%\) .* for which our check names one 14 of 15 10 of 11 /);
  assert.match(section("code-test"), /each of 12 new papers, 36 in all\..* 26 of 36 \(72%\).* the other 3 as uncertain 23 of 36 .* 6 of 36 \(17%\)/);
  const rows = page.slice(page.indexOf('<h2 id="p-values">')).split("<h2")[1]!.split("<tr>").slice(2);
  assert.equal(rows.length, 11);
  assert.equal(new Set(rows.map((row) => /doi\.org\/([^"]+)"/.exec(row)![1])).size, 4);
  assert.match(section("p-values"), /drew 40 open-access papers .* recomputed 75 test results in 11 of them and found these 11 in 4 papers/);
  // The counts are those of docs/eval/printed-results.md, and add up.
  const measured = read("../../../docs/eval/printed-results.md");
  const counts = [["Recomputed", "Recomputed (the rest is over the limit of one run)"], ["They agree", "They agree"], ["They do not fit, in 7 papers", "They do not fit"], ["Left to the reader", "Left to the reader"]].map(([label, there]) => {
    const row = measured.split("\n").find((line) => line.startsWith(`| ${there} |`))!.split("|").slice(2, 5).map((cell) => cell.trim());
    assert.ok(section("tables").includes(`${label} ${row.join(" ")} `), label);
    return row.map((cell) => Number(cell.replace(",", "")));
  });
  for (const i of [0, 1, 2]) assert.equal(counts[0]![i], counts[1]![i]! + counts[2]![i]! + counts[3]![i]!);
  for (const [text, tables, together] of counts) assert.equal(together, text! + tables!);
  assert.match(measured, /\| Papers with a result that does not fit \| 4 \| 4 \| 7 \|\n\n116 of the 300 papers have a result to recompute/);
  assert.match(section("tables"), /In 116 of them/);
  assert.match(section("ratios"), /468 ratios in 44 of the 60 papers: 448 fit their interval, 3 lie outside it, and 17/);
});

test("the finding shown before the first run quotes the paper and the script as the real papers page does", () => {
  const page = read("../public/real-papers.html");
  const plain = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").trim();
  const { doi, page: link, methods, script } = REAL_FINDING;
  assert.equal(methods.before + methods.marked + methods.after, plain(/<blockquote>([\s\S]*?)<\/blockquote>/.exec(page)![1]!));
  const lines = /<ol class="lines" start="61">([\s\S]*?)<\/ol>/.exec(page)![1]!.match(/<li>.*<\/li>/g)!.map(plain);
  assert.deepEqual(script.map((l) => [l.line, l.marked + l.after]), [61, 64].map((n) => [n, lines[n - 61]]));
  const section = page.split('<h2 id="code">')[1]!.split("<h2")[0]!;
  assert.ok(section.includes(`href="https://doi.org/${doi}"`) && link === "/real-papers#code");
  // It gives way to the log as soon as a run starts, and never sits beside a real paper it is not about.
  assert.match(read("../src/components/ActivityLog.tsx"), /if \(rows\.length === 0 && !running && session\.paper\?\.id === DEMO_PAPER\.id\) return <RealFinding /);
});

test("its links on this site lead somewhere", () => {
  const page = read("../public/real-papers.html");
  for (const [, href] of root.matchAll(/href="(\/[^"]*)"/g)) {
    const [path, id] = href!.split("#") as [string, string?];
    if (path.startsWith("/?")) continue;
    assert.ok(existsSync(new URL(`../public${path === "/real-papers" ? "/real-papers.html" : path}`, import.meta.url)), href);
    if (id) assert.ok(page.includes(`id="${id}"`), href);
  }
});

// Checked in Chromium on 2026-12-26: the link opens the tab, runs every check once and leaves the address bar on close.
test("?spec-checks opens the inspector on the specification's checks and runs them", () => {
  assert.ok(root.includes('href="/?spec-checks"'));
  const app = read("../src/App.tsx");
  assert.match(app, /has\("spec-checks"\)/);
  assert.match(app, /searchParams\.delete\("spec-checks"\)/);
  assert.match(read("../src/components/Inspector.tsx"), /specChecks \? "interop"/);
});

// Checked in Chromium on 2026-12-26: with a window 1024 to 1535 px wide the Paper column is 260 to 292 px, and
// "Paste" began at 285 px, past the edge the panel cuts at. The buttons now go to a second row there,
// without their icons.
test("a panel's buttons wrap to a second row instead of being cut off", () => {
  const header = /<header className="([^"]+)"/.exec(read("../src/components/ui.tsx"))![1]!.split(" ");
  assert.ok(header.includes("@container") && header.includes("flex-wrap") && header.includes("min-h-10") && !header.includes("h-10"), header.join(" "));
  assert.equal(read("../src/components/PaperPanel.tsx").match(/@max-\[21\.625rem\]:hidden/g)?.length, 3);
});

test("a shared link shows a picture that exists, in the size its tags say", () => {
  for (const file of ["../index.html", "../public/real-papers.html"]) {
    const meta = (name: string) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]+)"`).exec(read(file))?.[1];
    const url = meta("og:image");
    assert.ok(url?.startsWith("https://agentic-paper-verifier.pages.dev/"), `${file}: ${url}`);
    const png = readFileSync(new URL(`../public${new URL(url).pathname}`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(meta("og:image:width")), Number(meta("og:image:height"))]);
    assert.equal(meta("twitter:card"), "summary_large_image");
  }
});
