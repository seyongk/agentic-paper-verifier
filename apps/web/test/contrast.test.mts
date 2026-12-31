// Small grey, amber, green and blue text was below the 4.5:1 that WCAG 2.2 asks for (1.4.3); grey
// on the light theme was 3.1:1, which also reads badly in a compressed video.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, k, v]) => [k!, v!]));
const [light, dark] = [/:root \{([\s\S]*?)\n\}/, /\[data-theme="dark"\] \{([\s\S]*?)\n\}/].map((r) => tokens(r.exec(css)![1]!)) as [Record<string, string>, Record<string, string>];
const luminance = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
    const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
    return sum + w * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

for (const [name, t] of [["light", light], ["dark", dark]] as const)
  test(`text colours of the ${name} theme reach 4.5:1 on every surface they are used on`, () => {
    for (const text of ["fg", "muted", "faint", "accent", "ok", "bad", "warn", "info", "peer", "violet"])
      for (const on of ["bg", "surface", "surface-2", ...(t[`${text}-soft`] ? [`${text}-soft`] : [])]) {
        const ratio = contrast(t[text]!, t[on]!);
        assert.ok(ratio >= 4.5, `--${text} on --${on}: ${ratio.toFixed(2)}`);
      }
    assert.ok(contrast(t["accent-fg"]!, t["accent"]!) >= 4.5, "text on the filled button");
  });

test("what scrolls inside the page can be reached and scrolled with the keyboard", () => {
  assert.match(readFileSync(new URL("../src/components/PaperPanel.tsx", import.meta.url), "utf8"), /<div ref=\{body\} tabIndex=\{0\} role="region" aria-label="Paper text"/);
  assert.match(readFileSync(new URL("../src/components/ui.tsx", import.meta.url), "utf8"), /<pre tabIndex=\{0\}/);
  // Until 2026-12-31 a long answer without a button in it could not be scrolled by keyboard in Safari.
  assert.match(readFileSync(new URL("../src/components/ChatPanel.tsx", import.meta.url), "utf8"), /<div ref=\{scroller\} tabIndex=\{0\} role="log" aria-label="Messages"/);
});
