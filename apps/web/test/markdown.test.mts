// Chat answers draw the Markdown that models write instead of showing its symbols (gallery 11
// showed "**Passed (5):**" and "- **C2:**" as typed). The parser returns data, never HTML.
import assert from "node:assert/strict";
import test from "node:test";
import { inline, parseMarkdown } from "../src/lib/markdown.ts";

// The live model's answer on 2026-12-21, shortened.
const LIVE = `I checked 10 central claims. Here are the results:

**Passed (5):** C1 (random assignment, n = 60), C4 (2-back accuracy means/SDs).

**Failed (5):**
- **C2:** Paper says 41/60 women = 73.2%, but 41/60 = 68.33%.
- **C5:** t(58) = 2.10 recomputes to p = 0.0401, not .02.

The full claim-by-claim report is published on the page.`;

test("the live answer becomes paragraphs and a list with bold labels, no symbols left", () => {
  const blocks = parseMarkdown(LIVE);
  assert.deepEqual(blocks.map((b) => b.kind), ["p", "p", "p", "ul", "p"]);
  const list = blocks[3] as { items: { kind: string; text: string }[][] };
  assert.deepEqual(list.items[0]![0], { kind: "bold", text: "C2:" });
  const shown = JSON.stringify(blocks.map((b) => ("lines" in b ? b.lines : "items" in b ? b.items : b.text)));
  assert.doesNotMatch(shown, /\*\*|"- /);
});

test("fenced code, headings and numbered lists", () => {
  assert.deepEqual(parseMarkdown("```json\n[ {\"a\": 1} ]\n```"), [{ kind: "pre", text: '[ {"a": 1} ]' }]);
  assert.deepEqual(parseMarkdown("## Results\n1. one\n2) two"), [
    { kind: "h", text: [{ kind: "text", text: "Results" }] },
    { kind: "ol", items: [[{ kind: "text", text: "one" }], [{ kind: "text", text: "two" }]], numbers: [1, 2] },
  ]);
  // An unclosed fence keeps the rest as code rather than dropping it.
  assert.deepEqual(parseMarkdown("```\nx\ny"), [{ kind: "pre", text: "x\ny" }]);
});

test("text that is not this Markdown shows as written", () => {
  assert.deepEqual(inline("2 * 3 * 4 and a_b_c, <b>x</b>"), [{ kind: "text", text: "2 * 3 * 4 and a_b_c, <b>x</b>" }]);
  assert.deepEqual(inline("p < .05 and `t(58)`"), [{ kind: "text", text: "p < .05 and " }, { kind: "code", text: "t(58)" }]);
  assert.deepEqual(parseMarkdown("line one\nline two"), [{ kind: "p", lines: [[{ kind: "text", text: "line one" }], [{ kind: "text", text: "line two" }]] }]);
});

test("a long run of stars is parsed in linear time", () => {
  const t = Date.now();
  inline("**".repeat(20000) + "x");
  inline("`".repeat(20000) + "x");
  inline("` ".repeat(20000));
  parseMarkdown("- a\n" + "\n".repeat(80000) + "x");
  parseMarkdown("- ".repeat(20000));
  assert.ok(Date.now() - t < 200);
});

// Cases from review (2026-12-21): each lost or changed visible text before the fix.
const shown = (t: string) => parseMarkdown(t).map((b) => (b.kind === "pre" ? `[pre ${b.text}]` : b.kind === "p" ? b.lines.map((l) => l.map((x) => x.text).join("")).join("/") : b.kind === "h" ? `[h ${b.text.map((x) => x.text).join("")}]` : `[${b.kind} ${b.items.map((it, j) => `${b.kind === "ol" ? `${b.numbers[j]}:` : ""}${it.map((x) => x.text).join("")}`).join("|")}]`)).join(" ");

test("numbered lists keep their numbers, across blank lines and code between items", () => {
  assert.equal(shown("3. third\n5. fifth"), "[ol 3:third|5:fifth]");
  assert.equal(shown("1. a\n\n2. b\n\n3. c"), "[ol 1:a|2:b|3:c]");
  assert.equal(shown("1. a\n   ```\n   x\n   ```\n2. b"), "[ol 1:a] [pre    x] [ol 2:b]");
  assert.equal(shown("- a\n\n- b\n\nafter"), "[ul a|b] after");
});

test("fences: one-line code, closing lines with words, nested language fences", () => {
  assert.equal(shown("```x = 1``` then\nmore text"), "x = 1 then/more text");
  assert.deepEqual(inline("``a`b`` c"), [{ kind: "code", text: "a`b" }, { kind: "text", text: " c" }]);
  assert.equal(shown("```\ncode\n``` trailing words\nafter"), "[pre code\n``` trailing words\nafter]");
  assert.equal(shown("````\nouter\n```python\ninner\n```\n````\nrest prose"), "[pre outer\n```python\ninner\n```] rest prose");
  assert.equal(shown("~~~\na\n~~~~\nb"), "[pre a] b");
});

test("headings keep a # that is part of the text, and bold needs CommonMark flanking", () => {
  assert.equal(shown("# C#"), "[h C#]");
  assert.equal(shown("## Issue #  "), "[h Issue]"); // CommonMark drops a closing # after a space
  assert.equal(shown("## Done ##"), "[h Done]");
  assert.deepEqual(inline("__init__.py and 2**10 or 3**2"), [{ kind: "text", text: "__init__.py and 2**10 or 3**2" }]);
  assert.deepEqual(inline("(**C2:** x)"), [{ kind: "text", text: "(" }, { kind: "bold", text: "C2:" }, { kind: "text", text: " x)" }]);
  assert.deepEqual(inline("** not bold **"), [{ kind: "text", text: "** not bold **" }]);
});

test("paragraph lines keep their spaces for whitespace-pre-wrap", () => {
  assert.equal(shown("line  with   spaces\n    indented"), "line  with   spaces/    indented");
});

test("a fence with an info string, and bold before a Korean particle", () => {
  assert.equal(shown('```python title="x"\ncode\n```\nAfter text'), "[pre code] After text");
  assert.deepEqual(inline("**C2**는 틀렸다"), [{ kind: "bold", text: "C2" }, { kind: "text", text: "는 틀렸다" }]);
});
