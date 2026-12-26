// Tools that fetch the page without running it got an empty body: a title and nothing to read.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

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
