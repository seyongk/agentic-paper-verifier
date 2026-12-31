// The rows two readers write about a paper and its code: how they are read, held against the files,
// joined and printed, and the three site actions around that. All papers, scripts and rows are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPack,
  checkRow,
  compareTexts,
  LINE_NUMBERS,
  createVerifierActions,
  parsePlainTextPaper,
  parseRows,
  readRows,
  VERIFIER_ACTIONS,
  type Direction,
  type PaperDocument,
  type PublishedReport,
} from "../../../packages/core/src/verifier/index.ts";
import type { JsonObject } from "../../../packages/core/src/index.ts";
import { evidenceQuoteFound, evidenceTarget } from "../src/lib/evidence.ts";
import { headline, statusCounts } from "../src/lib/report-groups.ts";
import { reportText } from "../src/lib/report-text.ts";

const CODE = [
  "# Wilcoxon test for the two towns", // A1
  "d <- read.csv(\"moths.csv\")", // A2
  "d <- d[d$wing > 12, ]", // A3
  "d$mass <- log(d$mass)", // A4
  "t.test(mass ~ town, data = d,", // A5
  "       var.equal = TRUE)", // A6
  "pairwise.t.test(d$mass, d$night, p.adjust.method = \"none\")", // A7
  "m <- lmer(mass ~ town + (1 | trap), data = d)", // A8
  "", // A9
  "keep <- d$night == 1 | d$night == 4", // A10
  "cor.test(d$mass, d$wing)", // A11
  "summary(m) # it worked", // A12
].join("\n");
const TEXT = [
  "Moths in two towns",
  "Introduction",
  "Earlier work compared towns with a Pearson correlation of mass and wing length.",
  "Methods",
  "Moths with wings shorter than 10 mm were left out.", // S1
  "Body mass was transformed with the base 10 logarithm.", // S2
  "The two towns were compared with a Wilcoxon rank-sum test.", // S3
  "Nights were compared in pairs with Holm’s correction.", // S4
  "A mixed model held town as a fixed effect and trap as a random intercept.", // S5
  "Two raters scored each photograph of a moth.", // S6
  "Results",
  "The two towns differed in body mass, p = .03.", // S7
  "Discussion",
  "We think that the traps worked well.",
].join("\n");
const PAPER: PaperDocument = { ...parsePlainTextPaper(TEXT), code: [{ path: "moths.R", language: "r", content: CODE }] };
const PACK = buildPack(PAPER);
const row = (text: string, from: Direction = "code_to_paper") => {
  const { rows, bad } = parseRows(text, from);
  assert.deepEqual([rows.length, bad.length], [1, 0], text);
  return rows[0]!;
};
const checked = (text: string, from?: Direction) => checkRow(row(text, from), PACK);

test("the text is numbered as these tests assume", () => {
  assert.match(PACK.text, /^S1 Moths with wings/m);
  assert.match(PACK.text, /^S7 The two towns differed/m);
  assert.match(PACK.text, /^A7\* pairwise/m);
  assert.doesNotMatch(PACK.text, /Earlier work|traps worked well/);
});

test("both column orders give the same row", () => {
  const a = row("A3 | d$wing > 12 | S1 | shorter than 10 mm were left out | the code keeps wings over 12, the paper says 10 | DIFFERENT");
  const b = row("S1 | shorter than 10 mm were left out | A3 | d$wing > 12 | the code keeps wings over 12, the paper says 10 | DIFFERENT", "paper_to_code");
  assert.deepEqual({ ...b, from: a.from }, a);
  assert.deepEqual([a.lines, a.codeWords, a.sentences, a.paperWords, a.verdict], [["A3"], "d$wing > 12", ["S1"], "shorter than 10 mm were left out", "DIFFERENT"]);
  assert.deepEqual([row("A8 | S5 | SAME").sentences, row("S5 | A8 | SAME", "paper_to_code").lines], [["S5"], ["A8"]]);
});

test("a Markdown table with bold ids, a header and a rule", () => {
  const { rows, bad } = parseRows(["Here is the table.", "", "| lines | words from the code | sentence | words from the sentence | difference | verdict |", "| :-- | --- | --- | --- | --- | --: |", "| **A4** | `log(d$mass)` | **S2** | base 10 logarithm | natural log in the code | **DIFFERENT** |", "| A7* | none | - | - | no correction | `NOT_IN_PAPER` |", "", "I hope this helps | thank you"].join("\n"), "code_to_paper");
  assert.deepEqual(bad, []);
  assert.deepEqual(rows.map((r) => [r.lines, r.sentences, r.verdict]), [[["A4"], ["S2"], "DIFFERENT"], [["A7"], [], "NOT_IN_PAPER"]]);
  assert.equal(checkRow(rows[0]!, PACK)!.doubts.length, 0);
});

test("ranges, lists and labels of ids", () => {
  const lines = (cell: string) => row(`${cell} | S5 | SAME`).lines;
  assert.deepEqual(lines("A3-A5"), ["A3", "A4", "A5"]);
  assert.deepEqual(lines("A3–5"), ["A3", "A4", "A5"]);
  assert.deepEqual(lines("A5-A3"), ["A3", "A4", "A5"]);
  for (const range of ["A3:A5", "A3:5", "A3..A5", "A3…A5"]) assert.deepEqual(lines(range), ["A3", "A4", "A5"], range);
  assert.deepEqual(lines("lines A3 to A4, A8"), ["A3", "A4", "A8"]);
  assert.deepEqual(lines("A3, 4 & B2"), ["A3", "A4", "B2"]);
  assert.deepEqual(lines("A3-B2"), ["A3", "B2"]);
  assert.deepEqual(lines("[A3; A8]"), ["A3", "A8"]);
  assert.deepEqual(lines("a3"), ["A3"]);
  assert.deepEqual(lines("A3 (moths.R)"), ["A3"]);
  assert.deepEqual(lines("moths.R A3-A5, moths.R A8"), ["A3", "A4", "A5", "A8"]);
  assert.deepEqual(row("S5 | moths.R A8 | lmer(mass | SAME", "paper_to_code").lines, ["A8"]);
  assert.deepEqual(lines("A3: the filter"), ["A3"]);
  assert.deepEqual(lines("A1-A900"), ["A1", "A900"], "a range this long is no comparison of every line in it");
  assert.deepEqual(row("A3 | S3 and S4 | SAME").sentences, ["S3", "S4"]);
  assert.deepEqual(row("1. A3 | S3 | SAME").lines, ["A3"]);
  assert.deepEqual(row("- A3 | S3 | SAME").lines, ["A3"]);
  assert.deepEqual(row("2 | A3 | S3 | SAME").lines, ["A3"], "a column of row numbers");
  assert.deepEqual(row("A3|d$wing > 12|S1|shorter than|12, not 10|DIFFERENT").sentences, ["S1"]);
});

test("verdicts in small letters, with a remark, or before another column", () => {
  const verdict = (cell: string) => row(`A3 | d$wing | S1 | shorter than | 12, not 10 | ${cell}`).verdict;
  for (const v of ["different", "Different.", "DIFFERENT (minor)", "DIFFERENT - see above", "**DIFFERENT**", "Verdict: DIFFERENT", "DIFFERENT | high confidence"]) assert.equal(verdict(v), "DIFFERENT", v);
  assert.equal(verdict("not in the paper"), "NOT_IN_PAPER");
  assert.equal(verdict("NOT IN CODE"), "NOT_IN_CODE");
  assert.equal(parseRows("A3 | d$wing | S1 | shorter than | different cut-offs", "code_to_paper").rows.length, 0, "a description that starts with the word is no verdict");
});

test("a bar inside the code does no harm", () => {
  const a = row("A8 | lmer(mass ~ town + (1 | trap) | S5 | trap as a random intercept | slopes are left out | DIFFERENT");
  assert.deepEqual([a.sentences, a.paperWords, a.note], [["S5"], "trap as a random intercept", "slopes are left out"]);
  assert.equal(checkRow(a, PACK)!.doubts.length, 0);
  const b = checked("S7 | towns differed in body mass | A10 | d$night == 1 | d$night == 4 | only two nights are kept | DIFFERENT", "paper_to_code")!;
  assert.deepEqual([b.lines, b.note, b.doubts], [["A10"], "only two nights are kept", []]);
  const c = checked("A10 | d$night == 1 \\| d$night == 4 | - | - | only two nights are kept | NOT_IN_PAPER")!;
  assert.deepEqual([c.codeWords, c.sentences, c.doubts], ["d$night == 1 \\| d$night == 4", [], []]);
});

test("words that look like an id are not taken for one", () => {
  const paper = { ...PAPER, code: [{ path: "a.R", content: "S1 <- 3\nx1 <- S1 + 2" }] };
  const r = checkRow(row("A1 | S1 | S2 | transformed with the base | it is set to 3 | DIFFERENT"), buildPack(paper))!;
  assert.deepEqual([r.lines, r.sentences, r.codeWords, r.doubts], [["A1"], ["S2"], "S1", []]);
});

test("a last row that was cut off is counted, not used", () => {
  const { rows, bad } = parseRows("A8 | S5 | SAME\nA7 | p.adjust.method | S4 | Holm’s correction | the code cor", "code_to_paper");
  assert.deepEqual([rows.length, bad.length], [1, 1]);
  assert.match(compareTexts({ code_to_paper: "A8 | S5 | SAME\nA7 | p.adjust.method | S4 | Holm" }, PACK).answer, /1 row of the readings was left out/);
  assert.equal(parseRows("A8 | S5 | SAME\n".repeat(50), "code_to_paper").rows.length, 1, "a reader stuck in a loop");
  assert.equal(parseRows("line three | log( | the logarithm is another | DIFFERENT", "code_to_paper").bad.length, 1, "a finding without an id is counted too");
  assert.equal(parseRows("Code | Paper | Verdict", "code_to_paper").bad.length, 0, "a header is not");
});

test("ids that do not exist are dropped", () => {
  assert.deepEqual(checked("A8, A99 | S5, S70 | SAME")!.lines, ["A8"]);
  assert.equal(checked("A99 | S5 | SAME"), null);
  assert.equal(checked("A9 | S5 | SAME"), null, "a blank line");
  assert.equal(checked("A8 | foo(bar) | S70 | nothing of this | invented | DIFFERENT"), null);
});

test("a wrong id is corrected by words that stand in one other place", () => {
  const line = checked("A8 | log(d$mass) | S2 | base 10 logarithm | natural log at A8 | DIFFERENT")!;
  assert.deepEqual([line.lines, line.fixed, line.doubts, line.note], [["A4"], ["A8 -> A4"], [], "natural log at line 4"]);
  const sentence = checked("A4 | log(d$mass) | S1 | with the base 10 logarithm | natural log | DIFFERENT")!;
  assert.deepEqual([sentence.sentences, sentence.fixed, sentence.doubts], [["S2"], ["S1 -> S2"], []]);
  assert.deepEqual(checked("A99 | log(d$mass) | S2 | base 10 logarithm | natural log | DIFFERENT")!.lines, ["A4"], "also from an id that does not exist");
});

test("words that prove nothing do not move a row", () => {
  // In several places, found nowhere, a common short word, part of a longer name, or part of a number.
  const two = checked("A8 | d$night == 1 | S7 | the two towns | x | DIFFERENT");
  assert.deepEqual(two!.lines, ["A10"], "one place");
  for (const [words, at] of [["d$mass, d$", "A3"], ["wilcox.test(mass", "A5"], ["town", "A3"], ["g(d$mass)", "A3"], ["d$wing > 1", "A3"]] as const) {
    const r = checked(`${at} | ${words} | S3 | compared with a Wilcoxon | x | DIFFERENT`)!;
    assert.deepEqual([r.lines, r.fixed], [[at], []], words);
    assert.match(r.doubts.join(), /not in this line/, words);
  }
  const vague = checked("A5 | t.test(mass | S1 | the two towns | x | DIFFERENT")!;
  assert.deepEqual([vague.sentences, vague.doubts], [["S1"], ["the model quoted words that are not in this sentence"]]);
  assert.equal(checked("A5 | S3 | a t test is run | DIFFERENT")!.doubts[0], "the model quoted no words of the code or the sentence");
});

test("quotes match whatever their case, dashes, quote marks and spaces, and across lines of a statement", () => {
  for (const words of ["WILCOXON rank–sum test", "a Wilcoxon … test", "“Wilcoxon rank-sum”", "Wilcoxon rank-sum test."]) assert.deepEqual(checked(`A5 | t.test( mass~town | S3 | ${words} | x | DIFFERENT`)!.doubts, [], words);
  assert.match(checked("A5 | t.test( mass~town | S3 | not compared with a Wilcoxon | x | DIFFERENT")!.doubts[0]!, /not in this sentence/, "one word more is not the quote");
  assert.deepEqual(checked("A5 | var.equal=TRUE | S3 | Wilcoxon | x | DIFFERENT")!.lines, ["A6", "A5"], "the line that holds the words is shown first");
  assert.deepEqual(checked("A6 | data = d, var.equal = TRUE | S3 | Wilcoxon | x | DIFFERENT")!.doubts, []);
});

test("a comment is no code", () => {
  assert.equal(checked("A1 | Wilcoxon test | S3 | a Wilcoxon rank-sum test | the comment says so | DIFFERENT"), null);
  assert.deepEqual(checked("A1, A5 | t.test(mass | S3 | a Wilcoxon rank-sum test | a t test | DIFFERENT")!.lines, ["A5"]);
  assert.deepEqual(checked("A12 | it worked | S5 | a mixed model | x | DIFFERENT")!.doubts, ["the model quoted a comment, not code that runs"]);
});

test("a SAME that does not hold hides nothing", () => {
  assert.equal(checked("A5 | wilcox.test | S3 | a Wilcoxon rank-sum test | - | SAME"), null);
  const { answer, same } = compareTexts({ code_to_paper: "A5 | wilcox.test | S3 | Wilcoxon | - | SAME\nA8 | S5 | SAME" }, PACK);
  assert.equal(same.length, 1);
  assert.match(answer, /Not compared: moths\.R lines 3-5/);
});

test("a description states no quote or number the files do not hold", () => {
  const note = (n: string) => checked(`A7 | p.adjust.method | S4 | Holm’s correction | ${n} | DIFFERENT`)!;
  assert.equal(note("the code sets \"none\", the paper says “Holm”").note, "the code sets \"none\", the paper says “Holm”");
  assert.equal(note("the code runs \"no correction\" at all").note, "the code runs no correction at all");
  assert.deepEqual(note("the code compares 4 nights at .03").doubts, []);
  assert.deepEqual(note("3% of the moths").doubts, [], "a share as a percentage");
  assert.match(note("the code uses 1200 nights").doubts[0]!, /names a number/, "12 is in the code, 1200 is not");
  assert.match(note("the code uses 17 nights").doubts[0]!, /names a number/);
  assert.match(note("line 312 shows no correction").doubts[0]!, /names a number/);
  assert.equal(note("A7 and S4 disagree").note, "line 7 and the sentence disagree");
  assert.equal(note("the mass set at A4 is compared, as sentence S2 says").note, "the mass set at line 4 is compared, as the sentence “Body mass was transformed with the base 10 logarithm.” says");
  assert.match(note("A7 undoes A312").doubts[0]!, /does not exist/);
  assert.deepEqual([note("vitamin B12 and electrode F3").note, note("vitamin B12 and electrode F3").doubts], ["vitamin B12 and electrode F3", []]);
  assert.deepEqual(note("lines 7 shows no correction").doubts, []);
});

const BOTH = {
  code_to_paper: [
    "A3 | d$wing > 12 | S1 | shorter than 10 mm were left out | the code keeps wings over 12, the paper says 10 | DIFFERENT",
    "A4 | log(d$mass) | S2 | base 10 logarithm | the code takes the natural logarithm | DIFFERENT",
    "A5-A6 | t.test(mass | S3 | a Wilcoxon rank-sum test | the code runs a t test | DIFFERENT",
    "A7 | p.adjust.method = \"none\" | S4 | Holm’s correction | p values are not corrected | DIFFERENT",
    "A8 | S5 | SAME",
    "A11 | cor.test | - | - | a correlation that no sentence states | NOT_IN_PAPER",
  ].join("\n"),
  paper_to_code: [
    "S1 | wings shorter than 10 mm | A3 | > 12 | the cut-off is 12 in the code and 10 in the paper | DIFFERENT",
    "S2 | A4 | SAME",
    "S3 | Wilcoxon rank-sum test | A5 | var.equal = TRUE | equal variances are assumed | DIFFERENT",
    "S5 | A8 | SAME",
    "S6 | Two raters scored each | - | - | no line reads scores | NOT_IN_CODE",
  ].join("\n"),
};

test("both readings are joined without losing or doubling a finding", () => {
  const { findings, same, open, missing } = compareTexts(BOTH, PACK);
  assert.deepEqual(findings.map((f) => [f.verdict, f.lines[0] ?? "", f.by.length]), [["DIFFERENT", "A3", 2], ["DIFFERENT", "A4", 1], ["DIFFERENT", "A5", 2], ["DIFFERENT", "A7", 1], ["NOT_IN_PAPER", "A11", 1], ["NOT_IN_CODE", "", 1]]);
  assert.deepEqual([same.length, missing], [1, []], "S2 and A4, which the other reading calls different, are no match");
  assert.match(findings[2]!.note, /the code runs a t test\. Also: equal variances are assumed/, "a second description that says something else is kept");
  assert.doesNotMatch(findings[0]!.note, /Also/);
  assert.deepEqual(open.map((l) => l.id), ["A10"]);
});

test("a second fact on the same line and sentence is kept, even when it is described alike", () => {
  const note = (a: string, b: string) => {
    const { findings } = compareTexts({ code_to_paper: `A3 | ${a} | DIFFERENT`, paper_to_code: `S1 | ${b} | DIFFERENT` }, PACK);
    assert.equal(findings.length, 1);
    return findings[0]!.note;
  };
  assert.match(note("d$wing | S1 | shorter than | the limit in the code is not the limit in the paper", "10 mm | A3 | > 12 | the limit in the code is not the limit in the paper, by unit"), /Also: /, "other words are quoted");
  assert.match(note("> 12 | S1 | 10 mm | the limit in the code is 12", "10 mm | A3 | > 12 | the limit in the code is 12, not 10"), /Also: .*not 10/, "another number is named");
});

test("a second description that says the same in other words is not printed", () => {
  const { findings } = compareTexts({ code_to_paper: "A5 | t.test(mass | S3 | a Wilcoxon rank-sum test | the code runs a t test on mass, while the paper names a Wilcoxon test | DIFFERENT", paper_to_code: "S3 | two towns were compared | A5 | mass ~ town | paper says a Wilcoxon test; code runs t test on mass | DIFFERENT" }, PACK);
  assert.deepEqual(findings.map((f) => f.note), ["the code runs a t test on mass, while the paper names a Wilcoxon test"]);
});

test("a sentence with several facts that no code does is printed once", () => {
  const { answer, report } = compareTexts({ paper_to_code: "S6 | Two raters | - | - | no raters | NOT_IN_CODE\nS6 | scored each photograph | - | - | no scores | NOT_IN_CODE\nS5 | A8 | SAME" }, PACK);
  assert.equal(answer.split("Two raters scored each photograph").length, 2);
  assert.equal(report.verdicts.length, 2);
});

test("two facts on one line and one sentence stay two findings", () => {
  const rows = (d: Direction) => (d === "code_to_paper" ? "A7 | pairwise.t.test | S4 | compared in pairs | t tests are run | DIFFERENT\nA7 | \"none\" | S4 | Holm’s correction | nothing is corrected | DIFFERENT" : "S4 | Holm’s correction | A7 | p.adjust.method = \"none\" | no Holm step | DIFFERENT\nS4 | compared in pairs | A7 | pairwise.t.test( | pairs by t test | DIFFERENT");
  const { findings } = compareTexts({ code_to_paper: rows("code_to_paper"), paper_to_code: rows("paper_to_code") }, PACK);
  assert.equal(findings.length, 2);
  assert.deepEqual(findings.map((f) => f.by.length), [2, 2]);
  assert.match(findings.find((f) => f.codeWords.includes("none"))!.note, /corrected.*Holm step/);
});

test("SAME against DIFFERENT makes the finding uncertain, unless both readings report it", () => {
  const { findings, answer, report } = compareTexts(BOTH, PACK);
  assert.deepEqual(findings.filter((f) => f.doubts.length).map((f) => f.lines[0]), ["A4"]);
  assert.match(answer.split("Less certain, check these yourself")[1]!, /moths\.R line 4: the code takes the natural logarithm\. Not certain: the other reading finds this line and sentence alike\./);
  assert.equal(report.verdicts.find((v) => v.claim.startsWith("Body mass"))!.status, "inconclusive");
  const agreed = compareTexts({ ...BOTH, paper_to_code: `${BOTH.paper_to_code}\nS2 | base 10 logarithm | A4 | log( | natural log | DIFFERENT` }, PACK);
  assert.deepEqual(agreed.findings.filter((f) => f.doubts.length), []);
});

test("an uncertain row adds no line or sentence to a confirmed one", () => {
  const { findings } = compareTexts({ code_to_paper: "A3, A8 | nothing(like) this | S1 | shorter than 10 mm | the cut-off differs | DIFFERENT", paper_to_code: "S1 | shorter than 10 mm | A3 | > 12 | 12, not 10 | DIFFERENT" }, PACK);
  assert.deepEqual(findings.map((f) => [f.lines, f.doubts.length]), [[["A3", "A8"], 1], [["A3"], 0]]);
});

test("nothing an uncertain row says is added to a confirmed finding", () => {
  const sure = "S1 | shorter than 10 mm | A3 | > 12 | the cut-off is 12, not 10 | DIFFERENT";
  const join = (row: string) => compareTexts({ code_to_paper: row, paper_to_code: sure }, PACK).findings;
  const apart = join("A3 | > 999 | S1 | shorter than 10 mm | the cut-off is 999 | DIFFERENT");
  assert.deepEqual(apart.map((f) => [f.note, f.doubts.length > 0]), [["the cut-off is 999", true], ["the cut-off is 12, not 10", false]]);
  assert.deepEqual(join("A3 | wing over 12 | S1 | shorter than 10 mm | the cut-off is 12 | DIFFERENT").map((f) => [f.note, f.by.length]), [["the cut-off is 12, not 10", 2]], "one that adds nothing is not listed again");
});

test("part of a word, or one side alone, proves no difference", () => {
  const paper = { ...PAPER, ...parsePlainTextPaper("Methods\nWe used unpaired t tests for the two towns.\nTowns were compared by regression1 with all nights."), code: PAPER.code! };
  const doubts = (r: string) => checkRow(row(r), buildPack(paper))!.doubts;
  assert.match(doubts("A5 | t.test(mass | S1 | paired t tests | the code runs unpaired tests | DIFFERENT")[0]!, /not in this sentence/);
  assert.match(doubts("A8 | mer(mass | S2 | compared by regression | another model | DIFFERENT")[0]!, /not in this line/);
  assert.deepEqual(doubts("A8 | lmer(mass | S2 | compared by regression | a mixed model | DIFFERENT"), [], "the number of a footnote is no part of the word");
  assert.deepEqual(doubts("A5 | ... | S1 | unpaired t tests | a t test is run | DIFFERENT"), ["the model quoted no words of the code"]);
  assert.match(doubts("A3 | D2 > 12 | S1 | unpaired t tests | another variable | DIFFERENT")[0]!, /not in this line/, "a variable that looks like an id stays in the quotation");
  assert.deepEqual(checkRow(row("A3 | A3* d$wing > 12 | S1 | unpaired t tests | a filter | DIFFERENT"), buildPack(paper))!.doubts, [], "the line's own number does not");
  assert.deepEqual(doubts("A5 | - | S1 | unpaired t tests | a t test is run | DIFFERENT"), ["the model quoted no words of the code"]);
  assert.deepEqual(doubts("A5 | t.test(mass | S1 | - | a t test is run | DIFFERENT"), ["the model quoted no words of the sentence"]);
});

test("a quotation in several pieces holds when every piece does", () => {
  const sure = (words: string, lines = "A5-A6, A7") => checked(`${lines} | ${words} | S3 | Wilcoxon rank-sum test | another test runs | DIFFERENT`)!;
  for (const words of ["`var.equal = TRUE`; `d$night`", "`var.equal = TRUE` and later `d$night`", "var.equal = TRUE); / pairwise.t.test(d$mass", "data = d; var.equal = TRUE", "t.test(mass; data = d", "var.equal = TRUE) (equal variances assumed)", "d$night, data = d", "p.adjust.method = \"none\" (no correction at all)", "p.adjust.method = \"none\" (i.e., unadjusted)"]) assert.deepEqual(sure(words).doubts, [], words);
  assert.deepEqual(sure("`p.adjust.method`; `var.equal`").lines[0], "A7", "the line of the first piece is shown");
  for (const words of ["`var.equal = FALSE`; `d$night`", "`var.equal = TRUE`; `d$wing`", "pairwise.t.test(d$night, d$mass", "d$night / d$mass", "t.test (town, mass)", "var.equal = FALSE (no correction at all)", "`a`; `d`", "d$mass / d$night", "t.test(mass ~ town / data = d", "data = d, var.equal = FALSE", "mass ~ town (d, d$mass)"]) assert.equal(sure(words).doubts.length, 1, words);
});

test("a quotation does not lose what makes it wrong", () => {
  const paper: PaperDocument = { ...parsePlainTextPaper("Title\nMethods\nWe added the two sums and set alpha and beta to 1 in every fit."), code: [{ path: "a.R", language: "r", content: "x = sum(a) + sum(b)\ny = mean(a, b)\nz = d[age > 18]\nfit(alpha = 2, beta = 2)\np = adjust(p, method = none)\nw = cases +\n  controls\nr = functions[0](a, b)\nkeep = (age > 18) & (score > 18)\nt = sum(a) +\n  sum(b)\nq = select('right column')\nold = (df[\"age\"] > 18) & (df[\"score\"] > 18)\ndf.drop(columns=[\"age\", \"score\"])\nevent = int(death is not None)\nkeep <- A2 %in% c(1, 2)\ngroup = \"Parkinson's\"\nboth = (df[\"math score\"] > 18) & (df[\"reading score\"] > 18)" }] };
  const pack = buildPack(paper);
  const doubts = (r: string) => checkRow(row(r), pack)!.doubts.length;
  assert.equal(doubts("A1 | x = sum(a) / sum(b) | S1 | added the two sums | the code divides | DIFFERENT"), 1, "a division is no list of two lines");
  assert.equal(doubts("A2 | y = mean (c, d) | S1 | added the two sums | the code takes a mean | DIFFERENT"), 1, "invented arguments are no remark");
  assert.equal(doubts("A3 | S1 > 18 | S1 | added the two sums | the code filters by another variable | DIFFERENT"), 1, "the sentence's number is no label of a line");
  assert.equal(doubts("A6-A7 | cases / controls | S1 | added the two sums | the code divides | DIFFERENT"), 1, "nor when its operands stand in two lines");
  assert.equal(doubts("A8 | r = functions[0] (c, d) | S1 | added the two sums | another call | DIFFERENT"), 1);
  assert.equal(doubts("A3 | A3 > 18 | S1 | added the two sums | the code filters by another variable | DIFFERENT"), 1, "a variable that is spelled like the line's number");
  assert.equal(doubts("A3 | A3  > 18 | S1 | added the two sums | the code filters by another variable | DIFFERENT"), 1, "with two spaces as well");
  assert.equal(doubts("A10-A11 | sum(a) / sum(b) | S1 | added the two sums | the code divides | DIFFERENT"), 1, "\"/\" alone is a division");
  assert.equal(doubts("A12 | q = select ('wrong column') | S1 | added the two sums | another column | DIFFERENT"), 1, "a string in brackets is an argument");
  assert.equal(doubts("A14 | df.drop(columns=[\"age; score\"]) | S1 | added the two sums | one column | DIFFERENT"), 1, "a string is not two statements");
  assert.equal(doubts("A15 | event = int (death is None) | S1 | added the two sums | missing counts | DIFFERENT"), 1, "a condition is an argument");
  assert.equal(doubts("A16 | A16 %in% c(1, 2) | S1 | added the two sums | another item | DIFFERENT"), 1);
  assert.equal(doubts("A14, A17 | group = \"Parkinson's\"; df.drop(columns | S1 | added the two sums | one group | DIFFERENT"), 0, "an apostrophe in a string opens none");
  assert.equal(doubts("A3 | A3 z = d[age | S1 | added the two sums | the code filters | DIFFERENT"), 0);
  assert.equal(doubts("A5 | none | S1 | added the two sums | the p values are not adjusted | DIFFERENT"), 0, "\"none\" is the value of an option here");
  assert.equal(doubts("A5 | method = none | - | none | no sentence says so | NOT_IN_PAPER"), 0, "and stands for nothing where no sentence is named");
  const both = compareTexts({ code_to_paper: "A4 | fit(alpha = 2, beta = 2) | S1 | set alpha and beta to 1 | alpha is 2 instead of 1 | DIFFERENT", paper_to_code: "S1 | set alpha and beta to 1 | A4 | fit(alpha = 2, beta = 2) | beta is 2 instead of 1 | DIFFERENT" }, pack);
  assert.match(both.answer, /alpha is 2 instead of 1\. Also: beta is 2 instead of 1\./);
  const filters = compareTexts({ code_to_paper: "A9 | keep = (age > 18) & (score > 18) | S1 | added the two sums | age cutoff is 18 instead of 1 | DIFFERENT", paper_to_code: "S1 | added the two sums | A9 | keep = (age > 18) & (score > 18) | score cutoff is 18 instead of 1 | DIFFERENT" }, pack);
  assert.match(filters.answer, /Also: score cutoff is 18/);
  const old = 'old = (df["age"] > 18) & (df["score"] > 18)';
  const keyed = compareTexts({ code_to_paper: `A13 | ${old} | S1 | added the two sums | age cutoff is 18 instead of 1 | DIFFERENT`, paper_to_code: `S1 | added the two sums | A13 | ${old} | score cutoff is 18 instead of 1 | DIFFERENT` }, pack);
  assert.match(keyed.answer, /Also: score cutoff is 18/);
  const two = 'both = (df["math score"] > 18) & (df["reading score"] > 18)';
  const named = compareTexts({ code_to_paper: `A18 | ${two} | S1 | added the two sums | math score cutoff is 18 instead of 1 | DIFFERENT`, paper_to_code: `S1 | added the two sums | A18 | ${two} | reading score cutoff is 18 instead of 1 | DIFFERENT` }, pack);
  assert.match(named.answer, /Also: reading score cutoff is 18/);
});

test("of two alike rows of one reader the confirmed one stays, whichever comes first", () => {
  const rows = ["-", "d$wing > 12"].map((words) => `A3 | ${words} | S1 | shorter than 10 mm | the cut-off differs | DIFFERENT`);
  for (const text of [rows, rows.toReversed()]) {
    const { findings } = compareTexts({ code_to_paper: text.join("\n") }, PACK);
    assert.deepEqual(findings.map((f) => f.doubts), [[]]);
  }
});

test("what a shortened quotation may not do", () => {
  const paper: PaperDocument = { ...parsePlainTextPaper("Title\nMethods\nThe weight alpha was 1 and the weight beta was 2 in every fit. The exclusion threshold was .5 units in both of the towns."), code: [{ path: "a.R", language: "r", content: "fit(2, 2)\nt.test(x, paired = TRUE)\nthreshold = .5\ntotal = sum(x) + sum(y)" }] };
  const pack = buildPack(paper);
  const doubts = (r: string) => checkRow(row(r), pack)!.doubts.length;
  assert.equal(doubts("A1 | fit(2, 2) | S1 | the weight alpha was 2 in every fit | the weights differ | DIFFERENT"), 1, "a number of something else");
  assert.equal(doubts("A3 | threshold = .5 | S2 | exclusion threshold was 5 units in both | the thresholds differ | DIFFERENT"), 1, "\".5\" is not 5");
  assert.equal(doubts("A2 | `t.test(x` paired = FALSE | S1 | weight alpha was 1 | the test is unpaired | DIFFERENT"), 1, "code after a span in backticks is no remark");
  assert.equal(doubts("A2 | `t.test(x` for the towns | S1 | weight alpha was 1 | a t test is run | DIFFERENT"), 0);
});

test("an ellipsis and a sign do not change a number", () => {
  const paper: PaperDocument = { ...parsePlainTextPaper("Title\nMethods\nThe weight alpha was 1 and the weight beta was 2 in every fit. The lower cutoff was -2 standard deviations of the mean."), code: [{ path: "a.R", language: "r", content: "fit(2, 2)\ntotal = sum(x) + sum(y)" }] };
  const pack = buildPack(paper);
  const doubts = (r: string) => checkRow(row(r), pack)!.doubts.length;
  assert.equal(doubts("A1 | fit(2, 2) | S1 | the weight alpha was … 2 in every fit | the weights differ | DIFFERENT"), 1);
  assert.equal(doubts("A1 | fit(2, 2) | S1 | the weight alpha … in every fit | the weights differ | DIFFERENT"), 0);
  for (const said of ["the lower cutoff was 2 standard deviations", "2 standard deviations of the mean", "the lower cutoff was … 2 standard deviations"]) assert.equal(doubts(`A1 | fit(2, 2) | S2 | ${said} | the cutoffs differ | DIFFERENT`), 1, said);
  assert.equal(doubts("A1 | fit(2, 2) | S2 | cutoff was −2 standard deviations | the cutoffs differ | DIFFERENT"), 0);
  assert.equal(doubts("A2 | `sum(x)` / `sum(y)` | S1 | the weight alpha was 1 | the code divides | DIFFERENT"), 1, "an operator between two spans");
});

test("a quotation over several lines shows all of these lines", () => {
  const { findings, report } = compareTexts({ code_to_paper: "A5 | mass ~ town, data = d, var.equal = TRUE | S3 | a Wilcoxon rank-sum test | the code runs a t test with equal variances | DIFFERENT" }, PACK);
  assert.deepEqual([findings[0]!.lines, findings[0]!.doubts], [["A5", "A6"], []]);
  assert.ok(report.verdicts[0]!.evidence.some((e) => e.includes("var.equal")));
});

test("a finding written without columns is counted as left out", () => {
  assert.equal(parseRows("A8 | S5 | SAME\nA4: log(d$mass) vs S2: base 10 logarithm - DIFFERENT\nThat is all for A4.", "code_to_paper").bad.length, 1);
});

test("two facts are told apart by what the sentence names, when the code names nothing", () => {
  const paper: PaperDocument = { ...parsePlainTextPaper("Title\nMethods\nAlpha and beta were both set to 1 in every fit."), code: [{ path: "a.R", language: "r", content: "fit(2, 2)" }] };
  const { answer } = compareTexts({ code_to_paper: "A1 | fit(2, 2) | S1 | Alpha and beta were both set to 1 | alpha is 2 instead of 1 | DIFFERENT", paper_to_code: "S1 | Alpha and beta were both set to 1 | A1 | fit(2, 2) | beta is 2 instead of 1 | DIFFERENT" }, buildPack(paper));
  assert.match(answer, /alpha is 2 instead of 1\. Also: beta is 2 instead of 1\./);
});

test("an uncertain row of a reader does not take back its own SAME", () => {
  const sure = "A5 | t.test(mass | S3 | a Wilcoxon rank-sum test | the code runs a t test | DIFFERENT";
  const { findings } = compareTexts({ code_to_paper: sure, paper_to_code: "S3 | A5 | SAME\nS3 | a Wilcoxon rank-sum test | A5 | wilcox.exact(mass | the code runs a t test | DIFFERENT" }, PACK);
  assert.deepEqual(findings.map((f) => f.doubts), [["the other reading finds this line and sentence alike"]]);
});

test("two facts of one line and sentence", () => {
  const paper: PaperDocument = { ...parsePlainTextPaper("Title\nMethods\nModels were adjusted for age, sex and education in all of the towns."), code: [{ path: "a.R", language: "r", content: "m <- lm(y ~ age,\n  data = d)" }] };
  const pack = buildPack(paper);
  const rows = { code_to_paper: "A1 | lm(y ~ age | S1 | adjusted for age, sex and education | the model omits sex | DIFFERENT", paper_to_code: "S1 | adjusted for age, sex and education | A1 | lm(y ~ age | the model omits education | DIFFERENT" };
  const { findings } = compareTexts(rows, pack);
  assert.deepEqual(findings.map((f) => [f.note, f.doubts.length]), [["the model omits sex. Also: the model omits education", 0]]);
  const disputed = compareTexts({ ...rows, paper_to_code: `S1 | A1 | SAME\n${rows.paper_to_code}` }, pack);
  assert.equal(disputed.findings[0]!.doubts.length, 1, "each reader reports only one of the two, so a SAME still counts");
  assert.deepEqual(checkRow(row("A1 | `lm(y ~ age`; `data = d` | S1 | adjusted for age, sex | x | DIFFERENT"), pack)!.lines, ["A1", "A2"], "the line of each piece is shown");
});

test("a line number past the end of the files makes a row uncertain, also when the paper has that number", () => {
  const paper: PaperDocument = { ...PAPER, ...parsePlainTextPaper("Methods\nWe caught 312 moths and compared the towns with a Wilcoxon test."), code: PAPER.code! };
  const doubts = (note: string) => checkRow(row(`A5 | t.test(mass | S1 | a Wilcoxon test | ${note} | DIFFERENT`), buildPack(paper))!.doubts;
  assert.match(doubts("line 312 runs a t test")[0]!, /does not exist/);
  assert.deepEqual(doubts("a t test is run on 312 moths"), []);
});

test("the zeros of a thousand are no numbers of their own", () => {
  const pack = buildPack({ ...PAPER, ...parsePlainTextPaper("Methods\nWe drew 3,000 samples of the moths and compared the towns with a Wilcoxon test."), code: [{ path: "a.R", content: "t.test(mass ~ town)" }] });
  const doubts = (note: string) => checkRow(row(`A1 | t.test(mass | S1 | a Wilcoxon test | ${note} | DIFFERENT`), pack)!.doubts;
  assert.match(doubts("the threshold is 0 in the code")[0]!, /names a number/);
  assert.match(doubts("the code draws 2,000 samples")[0]!, /names a number/);
  assert.deepEqual([doubts("the paper draws 3,000 samples"), doubts("the paper draws 3000 samples")], [[], []]);
});

test("the report names the sentence that may cover a step, as the answer does", () => {
  const { answer, report } = compareTexts(BOTH, PACK);
  const near = "A sentence that may cover it, Introduction: “Earlier work compared towns with a Pearson correlation of mass and wing length.”";
  assert.ok(answer.includes(near));
  const card = report.verdicts.find((v) => v.claim.startsWith("Step in the code: cor.test"))!;
  assert.equal(card.rationale, `a correlation that no sentence states. ${near}`);
  assert.ok(card.evidence.every((e) => !e.includes("Pearson")), "it is a pointer, not evidence");
});

test("the report leaves out nothing that the answer's list says, since the page folds that list", () => {
  const { answer, report } = compareTexts({ code_to_paper: "A3, A4, A5, A7, A11 | pairwise.t.test | S4 | Holm’s correction | the code corrects nothing | DIFFERENT", paper_to_code: "S6 | Two raters scored each photograph | - | - | no line reads two scores | NOT_IN_CODE" }, PACK);
  assert.match(answer, /moths\.R lines 3-5, 7, 11: /);
  assert.match(answer, /it may have been done elsewhere/);
  const [differs, gone] = report.verdicts;
  assert.deepEqual(differs!.evidence.slice(0, 3).map((e) => e.split(":")[0]), ["moths.R line 7", "moths.R line 3", "moths.R line 4"], "the quoted line first");
  assert.equal(differs!.rationale, "the code corrects nothing. Other lines cited: moths.R lines 5, 11.");
  assert.equal(gone!.rationale, "no line reads two scores. It may have been done elsewhere.");
  // Words from three sentences, none of which the code does.
  const quote = "Body mass was transformed with ... A mixed model held town as ... Two raters scored each photograph";
  const [three] = compareTexts({ paper_to_code: `S2, S5, S6 | ${quote} | - | - | no line does these | NOT_IN_CODE` }, PACK).report.verdicts;
  assert.deepEqual(three!.evidence.map((e) => e.slice(0, 24)).sort(), ["Methods: “A mixed model ", "Methods: “Body mass was ", "Methods: “Two raters sco"]);
  const [unsure] = compareTexts({ code_to_paper: "A3 | d$wing > 12 | - | - | - | SMALL UNCLEAR" }, PACK).report.verdicts;
  assert.match(unsure!.rationale, /Not certain: check this one yourself\.$/, "a point the answer lists as less certain is not called small");
  const [doubted] = compareTexts({ paper_to_code: "S6 | - | - | - | - | NOT_IN_CODE" }, PACK).report.verdicts;
  assert.match(doubted!.rationale, /^No line of the attached code does this\. It may have been done elsewhere\. Not certain: /);
});

test("a file extension that every object has as a key is no language", () => {
  for (const path of ["analysis.constructor", "analysis.valueOf"]) assert.match(buildPack({ ...PAPER, code: [{ path, content: "x = 1" }] }).text, /A1 x = 1/);
});

test("a truncated number is no quotation", () => {
  const paper = { ...PAPER, ...parsePlainTextPaper("Methods\nWe caught 1,000 moths in two towns with traps."), code: PAPER.code! };
  assert.match(checkRow(row("A3 | > 12 | S1 | caught 1 | other counts | DIFFERENT"), buildPack(paper))!.doubts[0]!, /not in this sentence/);
  assert.deepEqual(checkRow(row("A3 | > 12 | S1 | caught 1,000 moths | other counts | DIFFERENT"), buildPack(paper))!.doubts, []);
  assert.equal(checkRow(row("A3 | > 12 | S1 | We caught 1 | other counts | DIFFERENT"), buildPack(paper))!.doubts.length, 1);
});

test("an uncertain fact beside a confirmed one is not lost", () => {
  const { findings } = compareTexts({ code_to_paper: "A5 | t.test(mass | S3 | Wilcoxon | a t test is used | DIFFERENT", paper_to_code: "S3 | - | A5 | - | equal variances are assumed | DIFFERENT" }, PACK);
  assert.deepEqual(findings.map((f) => [f.note, f.doubts.length]), [["a t test is used", 0], ["equal variances are assumed", 1]]);
});

test("the sentence that holds the words is the one shown", () => {
  const { findings, report } = compareTexts({ code_to_paper: "A5 | t.test(mass | S1, S3 | Wilcoxon rank-sum test | a t test is run | DIFFERENT" }, PACK);
  assert.deepEqual(findings[0]!.sentences, ["S3", "S1"]);
  assert.match(report.verdicts[0]!.claim, /Wilcoxon/);
});

test("a step one reading misses and the other finds is shown with what the other found", () => {
  const { findings, answer } = compareTexts({ code_to_paper: "A8 | S6 | SAME\nA5 | var.equal = TRUE | - | - | equal variances are assumed | NOT_IN_PAPER", paper_to_code: "S6 | Two raters | - | - | no scores | NOT_IN_CODE\nS3 | A5 | SAME" }, PACK);
  const gone = findings.find((f) => f.verdict === "NOT_IN_CODE")!;
  assert.deepEqual([gone.lines, gone.doubts.length], [["A8"], 1]);
  assert.doesNotMatch(answer, /not in the attached code/);
  assert.match(answer, /A sentence that may cover it, Methods: “The two towns were compared with a Wilcoxon rank-sum test\.”/);
});

test("\"the code does something else\" and \"no code does this\" about one sentence are one finding", () => {
  const { findings } = compareTexts({ code_to_paper: "A5 | t.test(mass | S3 | a Wilcoxon rank-sum test | the code runs a t test | DIFFERENT", paper_to_code: "S3 | Wilcoxon rank-sum test | - | - | no Wilcoxon call anywhere | NOT_IN_CODE" }, PACK);
  assert.deepEqual(findings.map((f) => [f.verdict, f.doubts]), [["DIFFERENT", []]]);
  assert.equal(findings[0]!.note, "the code runs a t test. Also: no Wilcoxon call anywhere");
});

test("a step no code does is not hidden by another difference on its sentence", () => {
  const { findings } = compareTexts({ code_to_paper: "A3 | > 12 | S1 | 10 mm | the code keeps wings over 12 | DIFFERENT", paper_to_code: "S1 | were left out | - | - | no line leaves them out | NOT_IN_CODE" }, PACK);
  assert.deepEqual(findings.map((f) => f.verdict), ["DIFFERENT", "NOT_IN_CODE"]);
});

test("\"not in the paper\" from one reading and \"differs\" from the other about the same code are one finding", () => {
  const joined = (code: string) => compareTexts({ code_to_paper: `A5 | ${code} | - | - | a t test no sentence names | NOT_IN_PAPER`, paper_to_code: "S3 | Wilcoxon rank-sum test | A5 | t.test(mass | the code runs a t test | DIFFERENT" }, PACK).findings;
  assert.deepEqual(joined("t.test(mass ~ town").map((f) => [f.verdict, f.note]), [["DIFFERENT", "the code runs a t test"]]);
  assert.deepEqual(joined("var.equal = TRUE").map((f) => f.verdict).sort(), ["DIFFERENT", "NOT_IN_PAPER"]);
});

test("\"not in the paper\" is looked up in the parts the readers did not get", () => {
  const { answer } = compareTexts(BOTH, PACK);
  assert.match(answer, /moths\.R line 11: a correlation that no sentence states\.\n {3}Code: `cor\.test\(d\$mass, d\$wing\)`\n {3}A sentence that may cover it, Introduction: “Earlier work compared towns with a Pearson correlation/);
});

test("the answer, in order", () => {
  const { answer } = compareTexts(BOTH, PACK);
  const parts = ["3 differences found between the code and the paper, 1 step in the code that the paper does not describe, 1 described step not found in the code, 1 point to check yourself.", "**The code differs from the paper**", "1. moths.R line 3:", "2. moths.R lines 5-6:", "3. moths.R line 7:", "**In the code, not described in the paper**", "**Less certain, check these yourself**", "**Described, but not in the attached code** (it may have been done elsewhere): “Two raters scored each photograph of a moth.”", "1 step was read as the same in both. Not compared: moths.R line 10."];
  parts.reduce((from, p) => {
    const at = answer.indexOf(p, from);
    assert.ok(at >= 0, p);
    return at;
  }, 0);
  assert.ok(answer.endsWith("A step not listed here is not a confirmed match."));
  assert.doesNotMatch(answer, /\b[AS]\d+\b/, "ids of the numbered text mean nothing to the visitor");
});

test("what a reader marks as small is listed apart, and only when no reader disagrees", () => {
  for (const v of ["SMALL DIFFERENT", "**SMALL** DIFFERENT", "DIFFERENT (small)", "DIFFERENT, SMALL", "small different"]) {
    const r = row(`A4 | log(d$mass) | S2 | base 10 logarithm | the code uses the natural logarithm | ${v}`);
    assert.deepEqual([r.verdict, r.small], ["DIFFERENT", true], v);
  }
  assert.equal(row("A4 | log(d$mass) | S2 | base 10 logarithm | small sample is logged | DIFFERENT").small, false);
  const code = "A4 | log(d$mass) | S2 | base 10 logarithm | the code uses the natural logarithm |";
  const paper = "S2 | base 10 logarithm | A4 | log(d$mass) | the code uses the natural logarithm |";
  const both = (a: string, b: string) => compareTexts({ code_to_paper: `${code} ${a}`, paper_to_code: `${paper} ${b}` }, PACK);
  const small = both("SMALL DIFFERENT", "SMALL DIFFERENT");
  assert.match(small.answer, /^0 differences .*, 1 small point\./);
  assert.match(small.answer, /\*\*Small: [^*]*\*\*\n\n1\. moths\.R line 4: the code uses the natural logarithm\./);
  assert.match(small.report.verdicts[0]!.rationale, /Small: no reported result should change by it\.$/);
  assert.equal(small.report.verdicts[0]!.status, "contradicted");
  // Until 2026-12-31 the report counted a small difference like any other, and called a step the paper does not describe "inconclusive".
  const all = compareTexts({ code_to_paper: `${code} SMALL DIFFERENT\nA10 | keep <- d$night == 1 | - | - | keeps two nights | NOT_IN_PAPER` }, PACK);
  assert.match(all.answer, /^0 differences [^,]*, 1 step [^,]*, 1 small point\./);
  assert.deepEqual(statusCounts(all.report.verdicts).map((x) => [x.n, x.label]), [[1, "not described in the paper"], [1, "small point"]]);
  assert.equal(headline(all.report.verdicts), "Paper and code differ in 1 of 2 items, a small difference");
  for (const mixed of [both("SMALL DIFFERENT", "DIFFERENT"), both("DIFFERENT", "SMALL DIFFERENT")]) assert.match(mixed.answer, /^1 difference found [^,]*, 0 steps [^,]*\./);
});

test("a reading that is missing or empty is said, not taken for agreement", () => {
  const one = compareTexts({ code_to_paper: BOTH.code_to_paper, paper_to_code: "I found no differences." }, PACK);
  assert.deepEqual(one.missing, ["paper_to_code"]);
  assert.match(one.answer, /The reading from the paper to the code gave no result that could be used/);
  assert.match(one.report.summary, /gave no result that could be used/);
  assert.match(compareTexts({ paper_to_code: BOTH.paper_to_code }, PACK).answer, /The reading from the code to the paper gave no result that could be used/);
  const unread = compareTexts({ ...BOTH, paper_to_code: "S99 | A99 | DIFFERENT\nS98 | A98 | DIFFERENT" }, PACK).answer;
  assert.match(unread, /paper to the code gave no result that could be used/);
  assert.match(unread, /2 rows of the readings were left out/);
  // Until 2026-12-31 the copied report left that out, and read "Results: ." when nothing was found.
  const quiet = compareTexts({ code_to_paper: "A8 | S5 | SAME" }, PACK).report;
  assert.equal(quiet.verdicts.length, 0);
  for (const r of [one.report, quiet]) assert.match(reportText(r, PAPER, { mode: "live", site: "site.example" }), /^Results: \d differences? found .*from the paper to the code gave no result that could be used/m);
});

/** A paper whose lines and sentences are hard to quote: long, with backticks, dots, superscripts, no spaces, or few letters. */
const HARD: PaperDocument = {
  ...PAPER,
  sections: [
    { id: "m", heading: "2.1 Methods", text: `Mass was scaled by 10^(3) and χ² tests were run—twice—on 1,200 moths with “odd” wings… and so on.\nEach night ${"we opened the traps and counted, weighed and measured every moth, ".repeat(8)}by hand.\n体重は対数変換した${"値を用いて比較した".repeat(50)}。` },
    { id: "r", heading: "Results: Mass (n = 1,200)", text: "Consent¹ was given.² The ratio was 2.15 [−0.3, 1.2]." },
  ],
  code: [
    { path: "Study 2 (final).R", content: `d$\`my mass\` <- scale(d$\`my mass\`)\nx <- c(${Array.from({ length: 200 }, (_, i) => `0.${i}`).join(",")})\nf <- function(...) paste(..., sep = "")\ny <- "${"Q".repeat(400)}"\n    z<-1` },
    { path: "b/분석.py", content: "df = df.query('rt > 200')  # 200 ms\n\ndf['a'] = df['b']" },
  ],
};

test("every printed line and sentence is copied from the files, and every citation holds on the page", () => {
  for (const paper of [PAPER, HARD]) {
    const pack = buildPack(paper);
    const code = pack.lines.filter((l) => l.text.trim() && !l.comment);
    // One finding per line and per sentence, whatever it says.
    const rows = [...code.map((l, i) => `${l.id} | ${pack.sentences[i % pack.sentences.length]!.id} | they differ | DIFFERENT`), ...pack.sentences.map((s) => `${code[0]!.id} | ${s.id} | too vague | UNCLEAR`), ...code.map((l) => `${l.id} | - | not stated | NOT_IN_PAPER`)].join("\n");
    const { answer, report } = compareTexts({ code_to_paper: rows, paper_to_code: pack.sentences.map((s) => `${s.id} | - | no line | NOT_IN_CODE`).join("\n") }, pack);
    const files = [...paper.code!.map((f) => f.content), ...paper.sections.map((s) => s.text)].join("\n").replace(/\s+/g, " ");
    const shown = [...answer.matchAll(/^ {3}(?:Code[^:]*: (`+) ?(?<code>.*?) ?\1|(?:Paper|A sentence)[^“]*“(?<said>.*)”)$/gm)].map((m) => m.groups!["code"] ?? m.groups!["said"]!);
    assert.ok(shown.length >= code.length + pack.sentences.length);
    for (const s of shown) assert.ok(files.includes(s.replace(/ ?…$/, "").replace(/\s+/g, " ").trim()), s);
    for (const [, path, n] of answer.matchAll(/^\d+\. (.+?) lines? (\d+)/gm)) assert.ok(paper.code!.find((f) => f.path === path)!.content.split("\n")[Number(n) - 1]!.trim(), `${path} ${n}`);
    let exact = 0;
    for (const v of report.verdicts) {
      assert.ok(v.evidence.length > 0);
      for (const e of v.evidence) {
        assert.ok(evidenceTarget(e, paper), e);
        assert.notEqual(evidenceQuoteFound(e, paper), false, e);
        if (evidenceQuoteFound(e, paper)) exact++;
      }
    }
    assert.ok(exact > report.verdicts.length / 2, "most are long enough to be checked");
  }
});

test("the report's statuses", () => {
  const { report } = compareTexts(BOTH, PACK);
  assert.deepEqual(report.verdicts.map((v) => [v.claim_id, v.status]), [["C1", "contradicted"], ["C2", "contradicted"], ["C3", "contradicted"], ["C4", "inconclusive"], ["C5", "inconclusive"], ["C6", "unverifiable"]]);
  assert.deepEqual(report.verdicts[0]!.evidence, ["moths.R line 3: d <- d[d$wing > 12, ]", "Methods: “Moths with wings shorter than 10 mm were left out.”"]);
  assert.equal(report.verdicts[3]!.claim, "Step in the code: cor.test(d$mass, d$wing)");
});

test("hostile rows cost no time", () => {
  const began = performance.now();
  for (const unit of ["| ", "A1, ", "A1 | ", "\"", "(", "SAME ", "1,", "… ", "NOT IN "]) for (const start of ["", "A3 | ", "A3 | d$wing | S1 | "]) readRows(`${start}${unit.repeat(100_000 / unit.length)} | DIFFERENT`, "code_to_paper", PACK);
  assert.ok(performance.now() - began < 20_000);
  const again = { ...PAPER, ...parsePlainTextPaper(`Methods\n${"alpha beta gamma ".repeat(500)}ends here.`), code: PAPER.code! };
  const pack = buildPack(again);
  const start = performance.now();
  assert.equal(checkRow(row(`A3 | > 12 | S1 | ${"alpha beta gamma ".repeat(4)}missing | x | DIFFERENT`), pack)!.doubts.length, 1);
  assert.ok(performance.now() - start < 2000, "a sentence that repeats itself");
});

// ── The site actions ──

function page(paper: PaperDocument | null) {
  const reports: PublishedReport[] = [];
  const sly: JsonObject = {};
  const actions = createVerifierActions({ origin: "https://page.example", getPaper: () => paper, onReport: (r) => reports.push(r) });
  const run = async (name: string, args: JsonObject = {}) => {
    const action = actions.find((a) => a.name === name)!;
    // Private values as the engine passes them: only the keys the action declares.
    const seen = Object.fromEntries((action.slyData?.reads ?? []).filter((k) => k in sly).map((k) => [k, sly[k]!]));
    const res = await action.handler(args, { signal: new AbortController().signal, requestId: "r", slyData: seen });
    for (const [k, v] of Object.entries(res.sly_data ?? {})) if (action.slyData?.writes?.includes(k)) sly[k] = JSON.parse(JSON.stringify(v));
    return res;
  };
  return { reports, run, actions };
}

test("the three actions give the text, keep the rows and end with the answer", async () => {
  const { reports, run, actions } = page(PAPER);
  assert.deepEqual(actions.map((a) => a.name).sort(), [...VERIFIER_ACTIONS].sort());
  assert.equal((await run("get_code_comparison_text")).data, PACK.text);
  const a = await run("check_code_rows", { direction: "code_to_paper", rows: `${BOTH.code_to_paper}\nA99 | S1 | SAME` });
  assert.deepEqual([a.outcome, a.data], ["succeeded", "6 rows kept, 1 left out because the files do not confirm them or they could not be read."]);
  await run("check_code_rows", { direction: "paper_to_code", rows: BOTH.paper_to_code });
  const done = await run("report_code_comparison");
  assert.equal(done.final, true);
  assert.equal(done.data, compareTexts({ ...BOTH, code_to_paper: `${BOTH.code_to_paper}\nA99 | S1 | SAME` }, PACK).answer);
  assert.equal(reports.length, 1);
  assert.equal(reports[0]!.verdicts.length, 6);
});

test("a question that asks for the checks and the comparison shows both reports", async () => {
  const checks = { title: "Checks", summary: "One number is off.", verdicts: [{ claim_id: "C1", claim: "p = .03", status: "contradicted", rationale: "It is .04.", evidence: ["Results: p = .03"] }] };
  for (const last of ["publish_report", "report_code_comparison"]) {
    const { reports, run } = page(PAPER);
    await run("check_code_rows", { direction: "code_to_paper", rows: BOTH.code_to_paper });
    await run("check_code_rows", { direction: "paper_to_code", rows: BOTH.paper_to_code });
    for (const name of last === "publish_report" ? ["report_code_comparison", last] : ["publish_report", last]) await run(name, name === "publish_report" ? checks : {});
    assert.deepEqual([reports.length, reports[1]!.title, reports[1]!.verdicts.length, reports[1]!.verdicts[0]!.claim], [2, "Checks", 7, "p = .03"], last);
    assert.equal(new Set(reports[1]!.verdicts.map((v) => v.claim_id)).size, 7);
    assert.match(reports[1]!.summary, /^One number is off\. 3 differences found/);
  }
});

test("one reading is reported as one, none as no result", async () => {
  const one = page(PAPER);
  const empty = await one.run("check_code_rows", { direction: "paper_to_code", rows: "NO TEXT" });
  assert.equal(empty.outcome, "failed");
  const none = await one.run("report_code_comparison");
  assert.deepEqual([none.outcome, none.final, one.reports.length], ["failed", undefined, 0]);
  await one.run("check_code_rows", { direction: "code_to_paper", rows: BOTH.code_to_paper });
  assert.match(String((await one.run("report_code_comparison")).data), /The reading from the paper to the code gave no result that could be used/);
});

test("without a paper or without code there is nothing to compare", async () => {
  const { code: _, ...bare } = PAPER;
  for (const paper of [null, bare, { ...PAPER, code: [{ path: "a.R", content: " \n" }] }]) {
    const { run, reports } = page(paper);
    for (const [name, args] of [["get_code_comparison_text", {}], ["check_code_rows", { direction: "code_to_paper", rows: "A1 | S1 | SAME" }], ["report_code_comparison", {}]] as const) {
      const res = await run(name, args);
      assert.equal(res.outcome, "failed");
      assert.match(String(res.data), paper ? /No analysis code is attached/ : /No paper is loaded/);
    }
    assert.equal(reports.length, 0);
  }
});

test("a number after a line's number is told from a list of lines", () => {
  const rest = (note: string) => note.replace(LINE_NUMBERS, "#");
  assert.equal(rest("On line 4, 5 rows are kept"), "On #, 5 rows are kept");
  assert.equal(rest("Lines 4 – 5 use the mean"), "# use the mean");
  assert.equal(rest("Line 4 and 5 use the mean"), "# use the mean");
  assert.equal(rest("Line 4-line 5, lines 4, 5 and 6"), "#, #");
});

test("a quotation of a sentence may leave words out, but none that turns it round", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nParticipants older than 65 years (n = 12, see Table 1) were excluded from all later analyses. The remaining answers were not log transformed before the mixed model was fitted."),
    code: [{ path: "a.R", language: "r", content: "d <- d[d$age < 70, ]\nfit <- lmer(log(rt) ~ group + (1 | id), data = d)" }],
  };
  const pack = buildPack(paper);
  const doubts = (said: string, ids = "S1-S2", code = "d[d$age < 70") => checkRow(parseRows(`A1-A2 | ${code} | ${ids} | ${said} | the two differ | DIFFERENT`, "code_to_paper").rows[0]!, pack)!.doubts;
  assert.deepEqual(doubts("Participants older than 65 years were excluded from all later analyses"), [], "words in the middle are left out");
  assert.deepEqual(doubts("older than 65 years ... before the mixed model was fitted"), [], "parts of two cited sentences");
  assert.deepEqual(doubts("before the mixed model was fitted, older than 65 years"), []);
  assert.deepEqual(doubts("Participants older were excluded from analyses"), [], "one sentence, shortened in several places");
  for (const said of [
    "remaining answers were log transformed before", // "not" is left out
    "older than 70 years were excluded from all later analyses", // another number
    "Participants older were excluded", // too few words
    "remaining answers were ... log transformed before", // "…" stands for "not"
    "older than 65 years were removed from all later analyses", // another word
    "Participants older than 65 years (n > 12, see Table 1) were excluded", // another sign
    "excluded from all later analyses, participants older than 65 years", // another order
  ])
    assert.equal(doubts(said).length, 1, said);
  assert.equal(doubts("older than 65 years ... before the mixed model was fitted", "S1").length, 1, "a sentence that is not cited");
  assert.deepEqual(doubts("older than 65 years", "S1", "d[d$age ... lmer(log(rt)"), [], "parts of two cited lines");
  assert.equal(doubts("older than 65 years", "S1", "d[d$age ... glm(log(rt)").length, 1);
  assert.equal(doubts("older than 65 years", "S1", "lmer( ... log(rt) ... d[d$age").length, 1, "parts in another order");
  const gone = compareTexts({ paper_to_code: "S1-S2 | older than 65 years ... answers were not log transformed | - | - | neither is done | NOT_IN_CODE" }, pack).answer;
  assert.match(gone, /“Participants older than 65[^“]*”; “The remaining answers/, "each sentence with a part is listed");
  const moved = checkRow(parseRows("A1 | d$age < 70 | S1 | answers were not log transformed | the two differ | DIFFERENT", "code_to_paper").rows[0]!, pack)!;
  assert.deepEqual([moved.sentences, moved.doubts], [["S2"], []], "the one sentence that holds all of the words is preferred");
  const shown = checkRow(parseRows("A1 | d$age < 70 | S1-S2 | answers were not log transformed ... the mixed model was fitted | the two differ | DIFFERENT", "code_to_paper").rows[0]!, pack)!;
  assert.equal(shown.sentences[0], "S2", "the sentence that holds the words comes first");
});

test("a quotation does not take a number from another part of its sentence, or a part of a longer number or name", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nWe set alpha at 0.05 and beta to 0.20 before the study. We retained 1,200 participants for the later analysis. Groups were compared with pairwise t tests. The two raters excluded trials shorter than two seconds and longer than five seconds from all 40 sessions."),
    code: [
      { path: "a.R", language: "r", content: "alpha <- 0.05\nd <- d[1:1200, ]\npairwise.t.test(x, group)" },
      { path: "b.py", language: "python", content: "stats.ttest_ind(x, y)" },
    ],
  };
  const pack = buildPack(paper);
  const doubts = (r: string) => checkRow(parseRows(`${r} | the two differ | DIFFERENT`, "code_to_paper").rows[0]!, pack)!.doubts.length;
  assert.equal(doubts("A1 | alpha <- 0.05 | S1 | We set alpha to 0.20"), 1, "0.20 is beta's");
  assert.equal(doubts("A1 | alpha <- 0.05 | S1 | We set alpha ... to 0.20"), 1);
  assert.equal(doubts("A1 | alpha <- 0.05 | S1 | We set alpha at 0.05 before the study"), 1, "a number left out next to a number is not told apart, so the reader is asked to look");
  assert.equal(doubts("A2 | d[1:1200, ] | S2 | 200 participants for the later analysis"), 1, "200 is not in 1,200");
  assert.equal(doubts("A2 | d[1:1200, ] | S2 | 1,200 participants for the later analysis"), 0);
  assert.equal(doubts("A2 | d[1:1200, ] | S4 | excluded trials shorter than five seconds"), 1, "a number word is a number");
  assert.equal(doubts("A2 | d[1:1200, ] | S4 | The raters excluded trials from all 40 sessions"), 0, "but no reading of a number in digits");
  assert.equal(doubts("A3 | t.test(x, group) | S3 | Groups were compared with pairwise t tests"), 1, "a dot is part of a name in R");
  assert.equal(doubts("A3 | pairwise.t.test(x, group) | S3 | Groups were compared with pairwise t tests"), 0);
  assert.equal(doubts("B1 | ttest_ind(x, y) | S3 | Groups were compared with pairwise t tests"), 0, "and stands before one in Python");
});

test("a step at two places stays listed for the place the other reading does not name", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nModels were trained on the raw values of age. Accuracy was measured on held-out people."),
    code: [{ path: "a.R", language: "r", content: "train$age <- scale(train$age)\ntest$age <- scale(test$age)\nfit <- lm(y ~ age, data = train)" }],
  };
  const pack = buildPack(paper);
  const answer = (lines: string) =>
    compareTexts({ code_to_paper: `${lines} | scale( | - | - | age is standardized | NOT_IN_PAPER`, paper_to_code: "S1 | raw values of age | A1 | scale( | age is standardized, not raw | DIFFERENT" }, pack).answer;
  assert.match(answer("A1, A2"), /1 difference found between the code and the paper, 1 step in the code that the paper does not describe/);
  assert.match(answer("A1, A2"), /a\.R line 2/);
  assert.match(answer("A1, A3"), /1 difference found between the code and the paper, 0 steps/, "a line named for context is no place of its own");
  assert.match(answer("A1, A3"), /Not compared: a\.R line/, "but it is not called compared either");
});

test("a finding written as prose is counted as left out, whichever comes first, and code keeps its signs", () => {
  for (const l of ["- DIFFERENT: A4 uses log(d$mass), whereas S2 specifies base 10 logarithm.", "A4 uses log(d$mass), whereas S2 specifies base 10 logarithm: DIFFERENT"]) assert.equal(parseRows(l, "code_to_paper").bad.length, 1, l);
  assert.equal(parseRows("The verdicts are SAME, DIFFERENT, NOT_IN_PAPER or UNCLEAR.", "code_to_paper").bad.length, 0);
  const note = (n: string) => row(`A4 | log(d$mass) | S2 | base 10 logarithm | ${n} | DIFFERENT`).note;
  assert.equal(note("the code computes sd**2 and n**2, the paper sd"), "the code computes sd**2 and n**2, the paper sd");
  assert.equal(note("the code takes the **natural** logarithm"), "the code takes the natural logarithm");
});

test("signs of a formula and of an assignment are part of a quotation", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nWe fitted the model y ~ age + treatment to all of the data. Missing values were imputed using the median. Continuous variables were standardized before fitting."),
    code: [{ path: "a.R", language: "r", content: "z <- 2\nx[is.na(x)] <- mean(x)\nfit <- lm(y ~ age + treatment)" }],
  };
  const pack = buildPack(paper);
  const doubts = (r: string) => checkRow(parseRows(`${r} | the two differ | DIFFERENT`, "code_to_paper").rows[0]!, pack)!.doubts.length;
  assert.equal(doubts("A1 | z < -2 | S1 | We fitted the model y ~ age + treatment"), 1, "an assignment is no comparison");
  assert.equal(doubts("A1 | z<-2 | S1 | We fitted the **model** y ~ age + treatment"), 0);
  assert.equal(doubts("A3 | lm(y ~ age + treatment) | S1 | We fitted the model y ~ age * treatment"), 1);
  assert.equal(doubts("A3 | lm(y ~ age + treatment) | S1 | We fitted the model y ~ age to all of the data"), 1, "a term is left out");

  const { answer, report } = compareTexts(
    {
      code_to_paper: "A2 | mean(x) | S2 | imputed using the median | the mean is used | DIFFERENT\nDIFFERENT: A3 has no weights",
      paper_to_code: "S2-S3 | imputed using the median ... Continuous variables were standardized | - | - | neither is done as described | NOT_IN_CODE",
    },
    pack,
  );
  assert.match(answer, /1 described step not found in the code[\s\S]*not in the attached code[^“]*“Continuous variables were standardized before fitting\.”/, "the sentence that only one finding quotes stays listed");
  for (const text of [answer, report.summary]) assert.match(text, /1 row of the readings was left out/);
});

test("two steps of one pipeline, and two sentences with alike words, are not mixed up", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nModels used raw values of age. We used a two-sided paired t test for the primary analysis. We used a paired t test for the sensitivity analysis."),
    code: [{ path: "a.R", language: "r", content: "d <- d |>\n  mutate(age = scale(age)) |>\n  mutate(income = scale(income))\nprimary <- t.test(x, y, paired = FALSE)\nsensitivity <- t.test(x, y, paired = TRUE)" }],
  };
  const pack = buildPack(paper);
  const { answer } = compareTexts({ code_to_paper: "A2, A3 | scale( | - | - | age and income are standardized | NOT_IN_PAPER", paper_to_code: "S1 | raw values of age | A2 | scale(age) | age is standardized, not raw | DIFFERENT" }, pack);
  assert.match(answer, /1 difference found between the code and the paper, 1 step in the code/);
  assert.match(answer, /a\.R line 3: age and income/);
  const r = checkRow(parseRows("A4 | paired = FALSE | S2 | We used a paired t test | the primary analysis is unpaired | DIFFERENT", "code_to_paper").rows[0]!, pack)!;
  assert.deepEqual([r.sentences, r.fixed, r.doubts], [["S2"], [], []], "the cited sentence, shortened, comes before another one that holds the words");
});

test("the line a reader names is shown, not an earlier one of its statement with the same words", () => {
  const paper: PaperDocument = {
    ...parsePlainTextPaper("Title\nMethods\nWe ran an unpaired primary test and a paired secondary test."),
    code: [{ path: "a.R", language: "r", content: "results <- list(\n  primary = t.test(x, y, paired = FALSE),\n  secondary = t.test(a, b, paired = FALSE)\n)" }],
  };
  const { answer } = compareTexts({ code_to_paper: "A3 | paired = FALSE | S1 | a paired secondary test | the secondary test is unpaired | DIFFERENT" }, buildPack(paper));
  assert.match(answer, /1\. a\.R line 3: the secondary test is unpaired\.\n   Code: `secondary = /);
});
