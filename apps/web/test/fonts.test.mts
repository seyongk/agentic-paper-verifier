// The sites' typeface is served from the sites themselves: a missing file or a policy without
// font-src falls back to the system's font without a word, which is how the first releases looked.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const web = new URL("../", import.meta.url);
const partner = new URL("../../peer-methods-critic/", import.meta.url);
const read = (base: URL, path: string) => readFileSync(new URL(path, base), "utf8");

test("every page's font files are on its own site, preloaded, and allowed by its policy", () => {
  for (const [site, page, css, policyOf] of [
    [web, "index.html", "src/index.css", "/*"],
    [web, "public/real-papers.html", "public/real-papers.css", "/*"],
    [partner, "index.html", "src/page.css", "/"],
    [partner, "public/caller/index.html", "public/caller/caller.css", "/caller/"],
  ] as const) {
    const files = [...read(site, css).matchAll(/url\("(\/fonts\/[^"]+)"\)/g)].map((m) => m[1]!);
    assert.equal(files.length, 2, css);
    for (const f of files) assert.ok(existsSync(new URL(`public${f}`, site)), f);
    assert.match(read(site, css), /font(-family)?: [^;]*"Inter"/);
    assert.ok(read(site, page).includes(`rel="preload" href="${files[0]}" as="font"`), page);
    const lines = read(site, "public/_headers").split("\n");
    assert.match(lines[lines.indexOf(policyOf) + 1]!, /font-src 'self'/, page);
  }
  for (const site of [web, partner]) assert.match(read(site, "public/fonts/OFL.txt"), /SIL OPEN FONT LICENSE Version 1\.1/);
});
