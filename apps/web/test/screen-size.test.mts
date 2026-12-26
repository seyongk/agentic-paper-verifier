// The page grows with a large screen through the root font size, so a size written in px stays
// small there while everything around it grows. Only the graph's nodes keep px: the graph is
// scaled as a whole to its panel, and its layout counts on their sizes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const src = new URL("../src/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, src), "utf8");
const PX = /(?<![a-z])(?:text|leading|size|[pm][trblxy]?|space-[xy]|gap(?:-[xy])?|min|max|[wh])-\[[^\]]*\dpx[^\]]*\]/g;

test("sizes are in rem, so the whole page grows with a large screen", () => {
  const [, vw, vh, most] = /html \{\s*font-size: clamp\(100%, min\(([\d.]+)vw, ([\d.]+)vh\), ([\d.]+)%\);/.exec(read("index.css")) ?? [];
  const root = (width: number, height: number) => Math.max(16, Math.min((width * Number(vw)) / 100, (height * Number(vh)) / 100, (16 * Number(most)) / 100));
  assert.deepEqual([root(1440, 900), root(1536, 864), root(1920, 1080), root(2560, 1440)], [16, 16, 18.432, 22]);
  assert.match(read("index.css"), /\.react-flow \{[^}]*--spacing: 4px;\s*--radius-xl: 12px;\s*--radius-md: 6px;/);
  const files = ["App.tsx", ...readdirSync(new URL("components/", src)).map((f) => `components/${f}`)];
  for (const f of files) {
    const text = read(f), nodes = f.endsWith("AgentGraph.tsx") ? [text.indexOf("const ApvNode"), text.indexOf("const nodeTypes")] : [0, 0];
    assert.ok(nodes[0]! >= 0 && nodes[1]! >= nodes[0]!, f);
    assert.deepEqual((text.slice(0, nodes[0]) + text.slice(nodes[1])).match(PX) ?? [], [], f);
  }
});

// Hidden text in a closed report row once made the page 400px taller than the window: "Show in the paper" then scrolled the header away.
test("scroll areas hold their absolutely placed text, so the page itself does not scroll", () => {
  assert.match(read("index.css"), /@layer components \{\s*\.overflow-auto,\s*\.overflow-x-auto,\s*\.overflow-y-auto \{\s*position: relative;/);
  const files = ["App.tsx", ...readdirSync(new URL("components/", src)).map((f) => `components/${f}`)];
  for (const f of files) assert.deepEqual(read(f).match(/overflow-(?:[xy]-)?scroll/g) ?? [], [], `${f}: add this class to the rule in index.css`);
});

// Checked in WebKit on 2026-12-27 at 390x844: every field was 11 to 13px, and an iPhone zooms into those.
test("on a touch screen a field's text is 16px or more, so that an iPhone does not zoom into it", () => {
  assert.match(read("index.css"), /@media \(pointer: coarse\) \{\s*input, textarea, select \{ font-size: 1rem; \}\s*\}/);
});
