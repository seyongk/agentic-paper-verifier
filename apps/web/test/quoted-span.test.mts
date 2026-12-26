// A quote cited from a section used to tint the whole section, and the panel went to its middle:
// in a long section the sentence itself could be off the screen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { paragraphsOf, quotedSentences, quotedSpan } from "../src/lib/evidence.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";

const text = "We recruited 40 adults.  They were\npaid (approx. $10).\n\n\nGroups were compared with a Pairwise Wilcox\ntest. Values above 2.5 SD were dropped.\n\nAll tests were two-sided.";
const paper = { ...DEMO_PAPER, sections: [{ id: "m", heading: "2 Methods", text }] };
const cut = (evidence: string) => {
  const span = quotedSpan(evidence, paper);
  return span && text.slice(...span);
};

test("the span holds the quoted sentence as the section has it", () => {
  assert.equal(cut("Methods: “groups were compared with a pairwise Wilcox test”"), "Groups were compared with a Pairwise Wilcox\ntest.");
  assert.equal(cut("2 Methods: \"We recruited 40 adults.\""), "We recruited 40 adults.");
  assert.equal(cut("Methods: “They were paid (approx. $10).”"), "They were\npaid (approx. $10).");
  assert.equal(cut("Methods: “All tests were two-sided.”"), "All tests were two-sided.");
  assert.equal(cut("Methods: “paid (approx. $10). … Values above 2.5 SD were dropped”"), text.slice(text.indexOf("They"), text.indexOf("dropped.") + 8), "over a paragraph's end");
});

test("of two sentences that differ in letter case only, the one quoted as written is meant, also with a full stop after the quote", () => {
  const units = { ...DEMO_PAPER, sections: [{ id: "r", heading: "Results", text: "The control signal was 5 mHz. The test signal was 5 MHz." }] };
  for (const evidence of ["Results: “signal was 5 MHz”.", "Results: “signal was 5 MHz.”", 'Results: "signal was 5 MHz";', "Results: signal was 5 MHz."])
    assert.equal(quotedSentences(evidence, units), "The test signal was 5 MHz.", evidence);
  assert.equal(quotedSentences("Results: “signal was 5 mHz”.", units), "The control signal was 5 mHz.");
});

test("a full stop inside the quotation tells two sentences apart", () => {
  const units = { ...DEMO_PAPER, sections: [{ id: "r", heading: "Results", text: "The control signal was 5 MHz below target. The test signal was 5 MHz." }] };
  for (const evidence of ["Results: signal was 5 MHz.", "Results: “signal was 5 MHz.”", "Results: “signal was 5 MHz.”."])
    assert.equal(quotedSentences(evidence, units), "The test signal was 5 MHz.", evidence);
  assert.equal(quotedSentences("Results: “signal was 5 MHz below target.”", units), "The control signal was 5 MHz below target.");
  const own = { ...DEMO_PAPER, sections: [{ id: "r", heading: "Results", text: "The response was “yes” for controls. The response was “yes”." }] };
  assert.equal(quotedSentences("Results: The response was “yes”.", own), "The response was “yes”.", "the paper's own quotation mark");
});

test("no span for a quote that is not there, or for a code line", () => {
  assert.equal(cut("Methods: “Groups were compared with t tests.”"), null);
  assert.equal(quotedSpan('analysis/main.py line 16: alternative="greater"', DEMO_PAPER), null);
});

test("the span and the quoted sentences are the same words, at every sentence of the sample", () => {
  let seen = 0;
  for (const s of DEMO_PAPER.sections)
    for (const sentence of s.text.split(/(?<=\.)\s+(?=[A-Z])/)) {
      const evidence = `${s.heading}: “${sentence}”`;
      const words = quotedSentences(evidence, DEMO_PAPER);
      const span = quotedSpan(evidence, DEMO_PAPER);
      assert.equal(span && s.text.slice(...span).replace(/\s+/g, " "), words, evidence);
      if (words) seen++;
    }
  assert.ok(seen > 20, String(seen));
});

test("paragraphs keep their place in the text", () => {
  const parts = paragraphsOf(text);
  assert.deepEqual(parts.map((p) => p.text), text.split(/\n{2,}/));
  for (const p of parts) assert.equal(text.slice(p.at, p.at + p.text.length), p.text);
});

// Checked in Chromium on 2026-12-26, light and dark, on the sample and on a paper from PubMed Central.
test("the panel marks the span and goes to it after it is on the page", () => {
  const panel = readFileSync(new URL("../src/components/PaperPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /t\.span && box\?\.querySelector\("mark"\)/);
  assert.match(panel, /<mark className=/);
  assert.match(panel, /<p key=\{p\.at\} className="[^"]*wrap-anywhere/, "a long web address in the text wraps instead of being cut at the panel's edge");
  assert.match(panel, /placeOf\(mark\)\?\.scrollIntoView\(\{ behavior: "smooth", block: "center" \}\);\s+let width/, "the scroll runs in the effect of `mark`");
});
