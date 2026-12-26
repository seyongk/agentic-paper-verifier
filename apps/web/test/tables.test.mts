// Tables of an article from PubMed Central: read row by row, with a statistic, its df and its p put
// together only where the table's columns show that they belong together, then checked like the text.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CodedToolSandbox, loadNetwork, loadSite, type CodedToolExecutor } from "../../../packages/core/src/index.ts";
import { findReportedNumbers, outline, parseJats, selectSentences, VERIFIER_ACTIONS } from "../../../packages/core/src/verifier/index.ts";
import { ruleExtractor, ruleLead } from "../src/demo/rules.ts";
import { checkOne } from "../src/lib/batch.ts";
import { quotedSentences } from "../src/lib/evidence.ts";
import { authorQuestion } from "../src/lib/plain.ts";
import { foldsToOneLine, groupVerdicts, problemsFirst } from "../src/lib/report-groups.ts";
import { reportText } from "../src/lib/report-text.ts";

const tr = (cells: string[], tag = "td") => `<tr>${cells.map((c) => (c.startsWith("<") ? c : `<${tag}>${c}</${tag}>`)).join("")}</tr>`;
const wrap = (head: string[][], rows: string[][], label = "Table 1", caption = "Main results.", foot = "") =>
  `<table-wrap><label>${label}</label><caption><p>${caption}</p></caption><table><thead>${head.map((r) => tr(r, "th")).join("")}</thead><tbody>${rows.map((r) => tr(r)).join("")}</tbody></table>${foot && `<table-wrap-foot><p>${foot}</p></table-wrap-foot>`}</table-wrap>`;
const article = (inner: string, floats = "") =>
  parseJats(`<article><front><article-meta><title-group><article-title>Made-up trial</article-title></title-group></article-meta></front><body><sec><title>Results</title><p>Scores rose.</p>${inner}</sec><sec><title>Discussion</title><p>We are pleased.</p></sec></body>${floats && `<floats-group>${floats}</floats-group>`}</article>`).paper;
const rowsOf = (head: string[][], rows: string[][]) => article(wrap(head, rows)).sections.find((s) => s.kind === "table")!.text.split("\n\n").slice(1);
const numbersOf = (head: string[][], rows: string[][]) => rowsOf(head, rows).flatMap((r) => findReportedNumbers(r).map((x) => x.text));

test("a table is a section of its own after the section it stands in, with its caption, rows and notes", () => {
  const paper = article(wrap([["Scale", "M", "t", "df", "p"]], [["Recall<break/>(words)", "20.4", "2.10", "58", ".040"]], "Table 2.", "Recall by group.", "Two-tailed tests."), wrap([["x", "y"]], [["a", "1"]], "Table 3"));
  assert.deepEqual(paper.sections.map((s) => [s.heading, s.kind]), [["Results", undefined], ["Table 2", "table"], ["Discussion", undefined], ["Table 3", "table"]]);
  assert.equal(paper.sections[1]!.text, "Recall by group.\n\nRecall (words) | M = 20.4 | t = 2.10, df = 58, p = .040\n\nTwo-tailed tests.");
  assert.deepEqual(outline(paper).sections.map((s) => s.table), [undefined, true, undefined, true]);
});

test("a statistic, its df and its p are read from the forms tables print them in", () => {
  assert.deepEqual(numbersOf([["Scale", "t (58)", "p"]], [["A", "2.10*", "0.040*"]]), ["t = 2.10, df = 58, p = 0.040"]);
  assert.deepEqual(numbersOf([["Scale", "t (df)", "p-value"]], [["A", "−2.10 (58)", "&lt; .05"]]), ["t = −2.10, df = 58, p < .05"]);
  assert.deepEqual(numbersOf([["Effect", "df1", "df2", "F", "Sig."]], [["A", "2", "57", "3.10", ".053"]]), ["F = 3.10, df = 2, 57, p = .053"]);
  assert.deepEqual(numbersOf([["Sex", "χ<sup>2</sup>", "df", "P"]], [["A", "6.28", "8", "0.616"]]), ["χ2 = 6.28, df = 8, p = 0.616"]);
  assert.deepEqual(numbersOf([["Test", "Statistic", "p"]], [["A", "t(58) = 2.10", ".040"], ["B", "χ2(1) = 4.2", ".040"], ["C", "H = 3.1", ".21"]]), ["t = 2.10, df = 58, p = .040", "χ2 = 4.2, df = 1, p = .040"]);
  assert.deepEqual(numbersOf([["Factor", "OR (95% CI)", "p"]], [["A", "1.90 (1.14–3.16)", ".014"]]), ["OR (95% CI) = 1.90 (1.14–3.16), p = .014"]);
  assert.deepEqual(numbersOf([["Factor", "HR", "95% CI", "p"]], [["A", "1.90", "1.14–3.16", ".014"]]), ["HR = 1.90, 95% CI 1.14–3.16, p = .014"]);
  const limits = [["<th rowspan=\"2\">Factor</th>", "<th rowspan=\"2\">OR</th>", "<th colspan=\"2\">95% CI</th>", "<th rowspan=\"2\">p</th>"], ["Lower", "Upper"]];
  assert.deepEqual(numbersOf(limits, [["A", "1.90", "1.14", "3.16", ".014"]]), ["OR = 1.90, 95% CI 1.14–3.16, p = .014"]);
  assert.deepEqual(numbersOf([["Factor", "B", "Wald", "df", "Sig."]], [["A", "0.64", "6.00", "1", ".014"]]), ["χ2 = 6.00, df = 1, p = .014"]);
});

test("two groups of columns under headings of their own keep their numbers apart", () => {
  const head = [["<th rowspan=\"2\">Factor</th>", "<th colspan=\"2\">Univariate</th>", "<th colspan=\"2\">Multivariate</th>"], ["HR (95% CI)", "p", "HR (95% CI)", "p"]];
  assert.deepEqual(rowsOf(head, [["Age", "1.44 (1.03–2.01)", "0.033", "1.48 (1.06–2.08)", "0.022"], ["Sex", "0.74 (0.51–1.06)", "0.099", "", ""]]), [
    "Age | Univariate: HR (95% CI) = 1.44 (1.03–2.01), p = 0.033 | Multivariate: HR (95% CI) = 1.48 (1.06–2.08), p = 0.022",
    "Sex | Univariate: HR (95% CI) = 0.74 (0.51–1.06), p = 0.099",
  ]);
});

test("a result printed in a heading is read once, not in every row under it", () => {
  const head = [["<th rowspan=\"2\">Term</th>", "<th colspan=\"3\">Model 2 (n = 100), F(3, 96) = 4.10, p = .009</th>"], ["b", "t (96)", "p"]];
  assert.deepEqual(rowsOf(head, [["Age", "0.35", "2.10", ".038"], ["<td colspan=\"4\">Women, F(1, 40) = 4.41, p = .042</td>"], ["Sex", "0.12", "1.00", ".320"], ["Size", "0.12", "1.00", ".320"]]), [
    "Columns: Model 2 (n = 100), F(3, 96) = 4.10, p = .009",
    "Age | Model 2 (n = 100) b = 0.35 | Model 2 (n = 100): t = 2.10, df = 96, p = .038",
    "Women, F(1, 40) = 4.41, p = .042",
    "Women: Sex | Model 2 (n = 100) b = 0.12 | Model 2 (n = 100): t = 1.00, df = 96, p = .320",
    "Women: Size | Model 2 (n = 100) b = 0.12 | Model 2 (n = 100): t = 1.00, df = 96, p = .320",
  ]);
});

test("nothing is put together that the columns leave open", () => {
  // No df, a p of an interaction after another p, two statistics with one df, and a p that spans rows of several tests.
  assert.deepEqual(numbersOf([["Scale", "t", "p"]], [["A", "2.10", ".040"]]), []);
  assert.deepEqual(numbersOf([["Scale", "t", "df", "p", "p for trend"]], [["A", "2.10", "58", ".040", ".50"]]), ["t = 2.10, df = 58, p = .040"]);
  assert.deepEqual(numbersOf([["Scale", "df", "t", "F", "p"]], [["A", "58", "2.10", "4.41", ".040"]]), []);
  assert.deepEqual(numbersOf([["Scale", "t", "df", "p"]], [["A", "2.10", "58", "<td rowspan=\"2\">.040</td>"], ["B", "3.10", "58"]]), []);
  // One p for a factor, printed beside the first of its levels.
  assert.deepEqual(numbersOf([["Stage", "OR (95% CI)", "p"]], [["Male", "1.90 (1.14–3.16)", ".014"], ["I", "1", ""], ["II", "1.90 (1.14–3.16)", ".200"], ["III", "2.10 (1.20–3.68)", ""]]), ["OR (95% CI) = 1.90 (1.14–3.16), p = .014", "OR (95% CI) = 1.90 (1.14–3.16)", "OR (95% CI) = 2.10 (1.20–3.68)"]);
  assert.deepEqual(numbersOf([["Scale", "t", "df", "Adjusted p"]], [["A", "2.10", "58", ".400"]]), []);
  assert.deepEqual(numbersOf([["Scale", "t", "df", "p"]], [["A", "2.10", "58", "ns"], ["B", "2.10", "58", "4 × 10<sup>−2</sup>"], ["C", "–", "58", ".04"]]), []);
});

test("a p is left alone where another column, cell or row could be its test", () => {
  // Coordinates in the brain, with the test in a column this does not know.
  assert.deepEqual(numbersOf([["Region", "x", "y", "z", "Peak T", "p"]], [["Amygdala", "22", "−6", "0", "4.80", "&lt;.001"]]), []);
  assert.deepEqual(numbersOf([["Region", "x", "y", "z", "p"]], [["Amygdala", "22", "−6", "0", "&lt;.001"]]), []);
  // Names of a row that would read as one result.
  assert.deepEqual(numbersOf([["Model fit", "Treatment effect", "N"]], [["χ2(1) = 0.10", "p &lt; .001", "200"]]), []);
  // One cell over the statistic and the p.
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "<td colspan=\"2\">.040</td>"]]), []);
  // New names in the middle of the table, and a row that is half names, half values.
  assert.deepEqual(numbersOf([["Outcome", "t", "df", "p"]], [["Recall", "2.10", "58", ".040"], ["Model 2", "χ2", "df", "p"], ["Treatment", "3.84", "1", ".050"]]), ["t = 2.10, df = 58, p = .040", "χ2 = 3.84, df = 1, p = .050"]);
  assert.deepEqual(numbersOf([["Outcome", "t", "df", "p"]], [["Model 2", "t", "58", "Adjusted p"], ["Treatment", "2.10", "58", ".400"]]), []);
  // A thousands separator is not a second df.
  assert.deepEqual(numbersOf([["Source", "df", "MS", "F", "p"]], [["Sites", "1,200", "2.00", "2.00", "&lt;.001"], ["Error", "12000", "1.00", "", ""]]), []);
  // Two error rows: the names say which effect each belongs to.
  assert.deepEqual(numbersOf([["Source", "df", "MS", "F", "p"]], [["Treatment", "1", "9.00", "9.00", ".003"], ["Error (block)", "4", "1.00", "", ""], ["Error (treatment)", "196", "1.00", "", ""]]), []);
  // An interval that names another ratio, and one that follows two ratios.
  assert.deepEqual(numbersOf([["Factor", "Crude OR", "Adjusted OR", "95% CI for crude OR", "p"]], [["Age", "2.00", "1.05", "1.80–2.22", ".620"]]), []);
  assert.deepEqual(numbersOf([["Factor", "OR", "aOR", "95% CI", "p"]], [["Age", "2.00", "1.05", "1.80–2.22", ".620"]]), []);
  // One p for the factor beside its last level, the others blank or with a dash.
  for (const none of ["", "–"]) assert.deepEqual(numbersOf([["Stage", "OR (95% CI)", "p"]], [["I", "1 (reference)", none], ["II", "4.00 (3.20–5.00)", none], ["III", "1.01 (0.81–1.26)", "&lt;.001"]]), ["OR (95% CI) = 4.00 (3.20–5.00)", "OR (95% CI) = 1.01 (0.81–1.26)"]);
});

test("a second table's names, a reference category and other tests' columns do not lend a number", () => {
  // Names the reader does not know end the columns above them; words for a missing value do not.
  assert.deepEqual(numbersOf([["Outcome", "z", "p"]], [["Recall", "2.10", ".036"], ["Model 2", "β", "P (Wald)"], ["Treatment", "0.35", ".001"]]), ["z = 2.10, p = .036"]);
  assert.deepEqual(numbersOf([["Outcome", "z", "p"]], [["Recall", "Reference", "–"], ["Speed", "NA", "n.s."], ["Size", "2.10", ".036"]]), ["z = 2.10, p = .036"]);
  assert.deepEqual(numbersOf([["Outcome", "z", "p"]], [["Recall", "2.10", ".036"], ["Group", "1 year", "5 years"], ["Treatment", "0.90", "0.60"]]), ["z = 2.10, p = .036"]);
  assert.deepEqual(numbersOf([["Outcome", "z", "p"]], [["Survival", "1 year (n = 120)", "5 years (n = 95)"], ["Treatment", "0.90", "0.60"]]), []);
  // A thousands separator with a footnote mark, with and without mean squares.
  assert.deepEqual(numbersOf([["Source", "df", "SS", "F", "p"]], [["Hospital", "1,200", "2400.0", "2.00", "&lt;.001"]]), []);
  assert.deepEqual(numbersOf([["Source", "df", "MS", "F", "p"]], [["Sites", "1,200<sup>a</sup>", "2.00", "2.00", "&lt;.001"], ["Error", "12000", "1.00", "", ""]]), []);
  // Subjects(Group) is the error term of Group, whatever the last error row's mean square is.
  for (const none of ["", "N/A", "–"]) assert.deepEqual(numbersOf([["Source", "df", "MS", "F", "p"]], [["Group", "1", "6.00", "6.00", ".070"], ["Subjects(Group)", "4", "1.00", none, none], ["Time", "4", "2.50", "2.50", ".084"], ["Error", "16", "1.00", "", ""]]), []);
  // The interval of the ratio before, with its name, without it and as two limits; the df of the test before.
  const age = ["Age", "2.00", "&lt;.001", "1.80–2.22", "1.01", ".920", "0.83–1.23"];
  assert.deepEqual(numbersOf([["Factor", "Crude OR", "p", "95% CI for crude OR", "Adjusted OR", "p", "95% CI for adjusted OR"]], [age]), []);
  assert.deepEqual(numbersOf([["Factor", "Crude OR", "p", "95% CI", "Adjusted OR", "p", "95% CI"]], [age]), []);
  assert.deepEqual(numbersOf([["Factor", "Overall OR", "p", "95% CI", "Male OR", "p", "95% CI", "Female OR", "p", "95% CI"]], [["Age", "1.40", ".001", "1.15–1.70", ...age.slice(1)]]), []);
  assert.deepEqual(numbersOf([["Scale", "t", "p", "df", "t", "p", "df"]], [["A", "2.10", ".040", "58", "2.10", ".050", "18"]]), []);
  assert.deepEqual(numbersOf([["Scale", "df", "t", "p", "df", "t", "p"]], [["A", "58", "2.10", ".040", "18", "2.10", ".050"]]), ["t = 2.10, df = 58, p = .040", "t = 2.10, df = 18, p = .050"]);
  // One p for the factor, with the reference category between its levels.
  for (const [ref, none] of [["Reference", ""], ["1.00", "Ref."], ["1.00", "Reference"], ["1", "N/A"]]) assert.deepEqual(numbersOf([["BMI category", "OR (95% CI)", "p"]], [["Underweight", "1.01 (0.81–1.26)", "&lt;.001"], ["Normal weight", ref!, none!], ["Overweight", "4.00 (3.20–5.00)", ""]]), ["OR (95% CI) = 1.01 (0.81–1.26)", "OR (95% CI) = 4.00 (3.20–5.00)"]);
  assert.deepEqual(numbersOf([["Stage", "OR", "95% CI", "p"]], [["I", "1", "–", "Ref."], ["II", "1.01", "0.81–1.26", "&lt;.001"], ["III", "4", "3.20–5.00", "–"]]).filter((x) => x.includes("p")), []);
  // The blank cells of the other levels hold a character of no width.
  assert.deepEqual(numbersOf([["Disease", "OR (95% CI)", "p"]], [["ILD", "1.01 (0.81–1.26)", "&lt;.001"], ["CF", "4.00 (3.20–5.00)", "\u200B"], ["Other", "#", "\u200B"]]).filter((x) => x.includes("p")), []);
  // The interval of the coefficient, printed before the ratio.
  assert.deepEqual(numbersOf([["Variable", "β", "SE", "95% CI", "OR", "p"]], [["Speed", "0.611", "0.200", "0.219–1.003", "1.842", ".002"]]), []);
  // The p of the heterogeneity beside a pooled ratio, and a p that a note explains.
  assert.deepEqual(numbersOf([["Comparison", "OR (95% CI)", "P*", "I<sup>2</sup> (%)"]], [["Overall", "2.00 (1.80–2.22)", ".840", "0"]]), ["OR (95% CI) = 2.00 (1.80–2.22)"]);
  assert.deepEqual(numbersOf([["Comparison", "OR (95% CI)", "P", "I<sup>2</sup> (%)", "P for heterogeneity"]], [["Overall", "1.90 (1.14–3.16)", ".014", "0", ".840"]]), ["OR (95% CI) = 1.90 (1.14–3.16), p = .014"]);
  const noted = (note: string) => findReportedNumbers(article(wrap([["Age group", "HR (95% CI)", "P<sup>a</sup>"]], [["Under 60", "1.90 (1.14–3.16)", ".840"]], "Table 1", "Subgroups.", note)).sections[1]!.text).map((x) => x.text);
  assert.deepEqual(noted("a P for interaction."), ["HR (95% CI) = 1.90 (1.14–3.16)"]);
  assert.deepEqual(rowsOf([["Factor", "OR<sup>a</sup> (95% CI)", "b<xref ref-type=\"table-fn\" rid=\"f1\">1</xref>"]], [["Age", "1.90 (1.14–3.16)", "0.64"]]), ["Age | OR (95% CI) = 1.90 (1.14–3.16) | b = 0.64"]);
  // The mark can be a link, and one p can compare two ratios.
  const linked = article(wrap([["Age group", "HR (95% CI)", "P<xref ref-type=\"table-fn\" rid=\"fn1\">a</xref>"]], [["Under 60", "1.90 (1.14–3.16)", ".840"]], "Table 1", "Subgroups.", "a P for interaction."));
  assert.deepEqual(findReportedNumbers(linked.sections[1]!.text).map((x) => x.text), ["HR (95% CI) = 1.90 (1.14–3.16)"]);
  for (const mark of ["∗", "*", "1", "†"]) assert.deepEqual(findReportedNumbers(article(wrap([["Age group", "HR (95% CI)", `P<xref ref-type="table-fn" rid="f">${mark}</xref>`]], [["Under 60", "2.00 (1.80–2.22)", ".840"]], "Table 1", "Subgroups.", `${mark} P for interaction.`)).sections[1]!.text).filter((x) => x.kind === "ratio" && x.reportedP), [], mark);
  assert.deepEqual(numbersOf([["Factor", "Men OR", "95% CI", "Women OR", "95% CI", "P"]], [["Age", "1.97", "1.77–2.19", "2.00", "1.80–2.22", ".840"]]), []);
  assert.deepEqual(noted("a Two-sided."), ["HR (95% CI) = 1.90 (1.14–3.16), p = .840"]);
  // Every p before its test.
  assert.deepEqual(numbersOf([["Factor", "Univariate p", "Crude OR (95% CI)", "p", "Adjusted OR (95% CI)"]], [["Age", "&lt;.001", "2.00 (1.80–2.22)", ".920", "1.01 (0.83–1.23)"]]).filter((x) => x.includes("p")), []);
  assert.deepEqual(numbersOf([["Factor", "p", "Unadjusted OR (95% CI)", "p", "Adjusted OR (95% CI)"]], [["Age", "&lt;.001", "2.00 (1.80–2.22)", ".920", "1.01 (0.83–1.23)"]]), ["OR (95% CI) = 2.00 (1.80–2.22)", "OR (95% CI) = 1.01 (0.83–1.23)"]);
  assert.deepEqual(numbersOf([["Factor", "p", "Unadjusted OR (95% CI)", "p", "Fully adjusted OR (95% CI)"]], [["Age", ".920", "1.01 (0.83–1.23)", "&lt;.001", "2.00 (1.80–2.22)"]]), ["OR (95% CI) = 1.01 (0.83–1.23)", "OR (95% CI) = 2.00 (1.80–2.22)"]);
  assert.deepEqual(numbersOf([["Factor", "Cases", "Controls", "p", "OR (95% CI)", "p"]], [["Age", "20", "30", ".300", "1.90 (1.14–3.16)", ".014"]]), ["OR (95% CI) = 1.90 (1.14–3.16), p = .014"]);
  assert.deepEqual(numbersOf([["Factor", "χ2 (1)", "p", "OR (95% CI)"]], [["Age", "6.00", ".014", "1.90 (1.14–3.16)"]]), ["χ2 = 6.00, df = 1, p = .014", "OR (95% CI) = 1.90 (1.14–3.16)"]);
});

test("one letter that is also a statistic's name does not rename the columns", () => {
  assert.deepEqual(rowsOf([["Case", "Sex", "Relapse"]], [["1a", "F", "Yes"], ["2a", "M", "No"]]), ["1a, F, Yes", "2a, M, No"]);
});

test("a p in the note under a table is not the last row's", () => {
  const paper = article(wrap([["Stage", "OR (95% CI)"]], [["II", "4.00 (3.20–5.00)"], ["III", "1.01 (0.81–1.26)"]], "Table 1", "Stage.", "P &lt; .001 across all stages."));
  assert.deepEqual(findReportedNumbers(paper.sections[1]!.text).map((x) => x.text), ["OR (95% CI) = 4.00 (3.20–5.00)", "OR (95% CI) = 1.01 (0.81–1.26)"]);
});

test("footnote marks and signs in a cell do not change its number", () => {
  assert.deepEqual(numbersOf([["Variable", "χ2", "df", "p"]], [["Age", "3.84", "1<xref ref-type=\"table-fn\" rid=\"fn2\">2</xref>", ".050"]]), ["χ2 = 3.84, df = 1, p = .050"]);
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "5.00", "<td><inline-formula><tex-math>\\leq 0.001</tex-math></inline-formula></td>"]]), []);
  for (const sign of ["\\ll 0.001", "\\lesssim 0.001", "{\\lesssim}0.001", "\\lesssim\\,0.001", "\\preceq\\mathrm{0.001}"]) assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "6.00", `<td><inline-formula><tex-math>${sign}</tex-math></inline-formula></td>`]]), [], sign);
  for (const sign of ["<inline-graphic xlink:href=\"le.gif\"/>", "<inline-formula><inline-graphic xlink:href=\"le.gif\"/></inline-formula>"]) assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "6.00", `<td>${sign}0.001</td>`]]), []);
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "5.00", "<td><inline-formula><tex-math>\\textless{}0.001</tex-math></inline-formula></td>"]]), ["z = 5.00, p < 0.001"]);
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "5.00", "<td><inline-formula><tex-math>\\lt \\displaystyle 0.001</tex-math></inline-formula></td>"]]), ["z = 5.00, p < 0.001"]);
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "5.00", "<td><inline-formula><tex-math>\\lt 0.001</tex-math></inline-formula></td>"]]), ["z = 5.00, p < 0.001"]);
  assert.deepEqual(numbersOf([["Variable", "z", "p"]], [["Age", "10<sup>2</sup>", ".040"], ["Sex", "2.10<sup>2</sup>", ".036"]]), ["z = 2.10, p = .036"]);
});

test("a table made to be slow or huge is read in bounded time and size", () => {
  const quick = (name: string, make: () => void) => {
    const from = performance.now();
    make();
    assert.ok(performance.now() - from < 2_000, name);
  };
  quick("footnote marks", () => numbersOf([["V", "z", "p"]], [["A", "2.10", `.040${"*".repeat(5_000)}X`], ["B", `${"*".repeat(100_000)}X`, "1"]]));
  quick("a long heading over many columns", () => {
    const head = [[`<th colspan="60">${"long words ".repeat(4_000)}</th>`], Array.from({ length: 60 }, (_, i) => `c${i}`)];
    const text = article(wrap(head, Array.from({ length: 300 }, () => Array<string>(60).fill("1.5")))).sections[1]!.text;
    assert.ok(text.length < 1_000_000, String(text.length));
    assert.match(text, /The rest of this table is not read here/);
  });
  quick("header rows without end", () => article(`<table-wrap><label>Table 1</label><table><thead>${"<tr/>".repeat(200_000)}</thead><tbody><tr><td>A</td><td>1</td></tr></tbody></table></table-wrap>`));
  quick("commas without end", () => numbersOf([["Variable", "Description"]], [["Age", `${",".repeat(200_000)}X`]]));
  quick("superscripts without end in a cell and in a heading", () => {
    const cell = `A${"<sup> </sup>".repeat(100_000)}`;
    article(wrap([...Array.from({ length: 20 }, () => ["a", "b"]), [cell]], [[cell, "1"]]));
  });
  quick("one long cell, heading, caption or note", () => {
    const long = "A".repeat(3_000_000);
    const words = "word ".repeat(600_000);
    for (const x of [long, words]) for (const paper of [article(wrap([["a", "b"]], [["1", x]])), article(wrap([["a", x]], [["1", "2"]])), article(wrap([["a", "b"]], [["1", "2"]], "Table 1", x, x)), article(wrap([["a", "b"]], [["1", "2"]], x))]) assert.ok(paper.sections[1]!.text.length + paper.sections[1]!.heading.length < 50_000);
    // The cut never leaves a part of a number.
    assert.match(article(wrap([["a", "b"]], [["1", `${"word ".repeat(998)}p = 1.00e-5 and more`]])).sections[1]!.text, /word p…$/);
    assert.match(article(wrap([["a", "b"]], [["1", `${"word ".repeat(997)}p = 1.00e-5 and more`]])).sections[1]!.text, /word p…$|and…$/);
  });
  quick("tables without end", () => {
    const row = Array<string>(60).fill("1.5");
    const one = wrap([Array.from({ length: 60 }, (_, i) => `${"name ".repeat(30)}${i}`)], Array.from({ length: 40 }, () => row));
    assert.ok(article(one.repeat(15)).sections.reduce((n, s) => n + s.text.length, 0) < 1_300_000);
  });
  quick("captions of one long word", () => article(wrap([["a", "b"]], [["1", "2"]], "Table 1", `${"A".repeat(19_999)}1 ${"word ".repeat(5)}`).repeat(200)));
  quick("one long attribute", () => article(`<p content-type="${"a".repeat(200_000)}>">x</p><p ${"b".repeat(200_000)}>y</p>`));
  quick("dates without end", () => parseJats(`<article><front><article-meta>${"<pub-date><year>2020</year></pub-date>".repeat(150_000)}</article-meta></front><body><p>x</p></body></article>`));
  quick("citations without end in a paragraph", () => article(`<p>${'word <xref ref-type="bibr">1</xref>'.repeat(60_000)}</p>`));
  quick("one long title over many sections", () => parseJats(`<article><body><sec><title>${"long ".repeat(20_000)}</title>${"<sec><title>a</title><p>b</p></sec>".repeat(5_000)}</sec></body></article>`));
  assert.throws(() => article(wrap([["a", "b"]], [["1", `${"<b>".repeat(30_000)}x${"</b>".repeat(30_000)}`]])), /nested too deep/);
  quick("tables without a label", () => article("<table-wrap><table><tr/><tr><td>A</td><td>1</td></tr></table></table-wrap>".repeat(50_000)));
  quick("ratios without end", () => findReportedNumbers("OR (95% CI) = 1.90 (1.14–3.16) | ".repeat(6_000)));
});

test("an analysis of variance table gives an F the df of its error row only when the mean squares give that F", () => {
  const head = [["Source", "SS", "df", "MS", "F", "p"]];
  const table = (f: string) => [["Group", "12.40", "2", "6.20", f, ".053"], ["Error", "114.00", "57", "2.00", "", ""], ["Total", "126.40", "59", "", "", ""]];
  assert.deepEqual(numbersOf(head, table("3.10")), ["F = 3.10, df = 2, 57, p = .053"]);
  assert.deepEqual(numbersOf(head, table("4.10")), []);
});

test("a title row names the rows under it, and a row of names in the middle names the columns below it", () => {
  assert.deepEqual(rowsOf([["Scale", "t", "df", "p"]], [["<td colspan=\"4\">Women</td>"], ["A", "2.10", "58", ".040"], ["<td colspan=\"4\">Men</td>"], ["", "t", "p", "df"], ["A", "1.00", ".32", "58"]]), ["Women: A | t = 2.10, df = 58, p = .040", "Men: A | t = 1.00 | p = .32 | df = 58"]);
});

test("the comparison of code with the paper keeps reading the text alone, as it was measured", () => {
  const paper = article(wrap([["Scale", "t", "df", "p"]], [["A", "2.10", "58", ".040"]], "Table 1", "Outliers beyond 3 SD were removed before this test."));
  const { kept, left } = selectSentences(paper);
  assert.doesNotMatch([...kept, ...left].map((s) => s.text).join(" "), /Outliers|2\.10/);
});

const ROOT = fileURLToPath(new URL("../public/", import.meta.url));
const fakeFetch = (async (input: RequestInfo | URL) => {
  const name = String(input).replace("http://localhost:5173/", "");
  if (name === "links.json") return new Response(JSON.stringify({ version: 1, networks: {} }));
  if (["agent-manifest.json", "paper_verifier.network.json", "verifier-tools.js"].includes(name)) return new Response(await readFile(ROOT + name, "utf8"));
  return new Response("not found", { status: 404 });
}) as typeof fetch;
const nodeExecutor: CodedToolExecutor = {
  async execute(job) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(job.code).toString("base64")}`);
    return JSON.parse(JSON.stringify(new (mod[job.className.split(".").pop()!])().invoke(job.args)));
  },
};
const check = async (paper: ReturnType<typeof article>) => {
  const site = await loadSite("http://localhost:5173/", fakeFetch);
  const network = await loadNetwork(site, "paper_verifier", { fetch: fakeFetch, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });
  return (await checkOne(paper, { network, codedTools: new CodedToolSandbox(nodeExecutor, { fetch: fakeFetch }), pageOrigin: "http://localhost:5173" }))!;
};

test("the keyless check names the row of a mismatch and lists the numbers that agree on one line", async () => {
  const good = Array.from({ length: 6 }, (_, i) => [`Item ${i + 1}`, "2.10", "58", i ? ".040" : "0.040"]);
  const paper = article(wrap([["Scale", "t", "df", "p"]], [...good, ["Recall", "1.301", "149", ".044"], ["Speed", "12.4", "58", ".000"]]));
  const report = await check(paper);
  const { groups, first } = problemsFirst(groupVerdicts(report.verdicts));
  assert.equal(first?.claim, "Recall, t = 1.301, df = 149, p = .044");
  assert.equal(first?.status, "contradicted");
  assert.deepEqual(first?.evidence[0], "Table 1: “Recall … t = 1.301, df = 149, p = .044”");
  assert.equal(quotedSentences(first!.evidence[0]!, paper), "Recall | t = 1.301, df = 149, p = .044");
  assert.match(authorQuestion(first!, paper)!, / Table 1 \(row “Recall”\) reports t = 1\.301|^Table 1 \(row “Recall”\) reports t = 1\.301/m);
  assert.equal(groups.length, 2);
  assert.equal(groups[1]![0]!.claim, "Results printed in Table 1: Main results.");
  assert.equal(groups[1]!.length, 7);
  assert.ok(foldsToOneLine(groups[1]!) && !foldsToOneLine(groups[0]!));
  // A column of ".000" from a statistics program is a note on the row, not one finding after another.
  assert.match(groups[1]!.find((v) => v.checks!.includes("12.4"))!.rationale, /cannot be exactly 0: APA style writes p < \.001\.$/);
  const text = reportText(report, paper, { site: "http://localhost:5173", mode: "rules" });
  assert.match(text, /## C1 and 6 more: numbers agree\n\nClaim: Results printed in Table 1: Main results\.\n\n- C1 checks `t = 2\.10, df = 58, p = 0\.040`\n- C2 checks/);
});

test("a table with more results than one run checks says how many were left, and leaves the text's own share alone", async () => {
  const rows = Array.from({ length: 90 }, (_, i) => [`Item ${i}`, "2.10", "58", ".040"]);
  const paper = article(wrap([["Scale", "t", "df", "p"]], rows).replace("</table-wrap>", "</table-wrap><p>Age did not differ, t(58) = 1.00, p = .32.</p>"));
  const report = await check(paper);
  assert.equal(report.verdicts.filter((v) => v.checks).length, 81);
  assert.match(report.summary, /It checked 81 of the 91 numbers it found; the other 10, in “Table 1”, were not checked\./);
});

test("a check that could not run is not counted as checked", async () => {
  const rows = Array.from({ length: 20 }, (_, i) => [`Item ${i}`, "F(1, 58) = 4.41, p = .040, η²p = .07"]);
  const report = await check(article(wrap([["Outcome", "Result"]], rows)));
  // The effect-size server is not asked here, so none of the 20 eta squared values is checked.
  assert.match(report.summary, /It checked 20 of the 40 numbers it found; the other 20, in “Table 1”, were not checked because their checks could not run\./);
});

test("a table that could be read only in part is checked up to the last whole result", async () => {
  // The first part ends inside "p = 1.00e-5", and the second one cannot be read.
  const paper = article(wrap([["Variable", "Note", "z", "p"]], [["Age", "x", "2.10", ".036"], ["Size", "x", "4.417", "1.00e-5"]]));
  const text = paper.sections[1]!.text;
  const cut = text.indexOf("1.00e-5") + 4;
  const reply = (id: string, data: unknown) => ({ role: "tool" as const, tool_call_id: id, content: JSON.stringify({ outcome: "succeeded", data }) });
  const messages = [
    { role: "user" as const, content: "Extract." },
    { role: "assistant" as const, content: "", tool_calls: [] },
    reply("call_outline_1", { sections: [{ id: "table-1", heading: "Table 1", table: true }] }),
    { role: "assistant" as const, content: "", tool_calls: [] },
    reply("call_read_1", { section_id: "table-1", heading: "Table 1", text: text.slice(0, cut), offset: 0, total_chars: text.length }),
    { role: "assistant" as const, content: "", tool_calls: [] },
    { role: "tool" as const, tool_call_id: "call_read_2", content: "Error from website_read_paper_section: timed out" },
  ];
  const claims = JSON.parse(ruleExtractor({ messages } as never).text!) as Array<{ numbers: string }>;
  assert.deepEqual(claims.map((c) => c.numbers), ["z = 2.10, p = .036"]);
});

test("the answer in the chat counts only checks that ran, and says when nothing was published", () => {
  const paper = article(wrap([["Scale", "z", "p"]], [["A", "2.10", ".036"], ["B", "2.20", ".028"]]));
  const claims = ["z = 2.10, p = .036", "z = 2.20, p = .028"].map((numbers, i) => ({ id: `C${i + 1}`, text: numbers, kind: "quantitative", location: "table-1", section: "Table 1", numbers }));
  const findings = [{ claim_id: "C1", status: "supported", evidence: [], rationale: "Agrees." }, { claim_id: "C2", status: "inconclusive", evidence: [], rationale: "The check could not run: no answer" }];
  const step = { role: "assistant" as const, content: "", tool_calls: [] };
  const tool = (id: string, content: string) => ({ role: "tool" as const, tool_call_id: id, content });
  const lead = (last: string) =>
    ruleLead({ messages: [{ role: "user", content: "Verify the key claims of this paper." }, step, tool("call_extract_1", JSON.stringify(claims)), step, tool("call_verify_1", JSON.stringify(findings)), step, tool("call_synth_1", last)] } as never, paper).text!;
  assert.match(lead("The report is published on the page."), /and checked 1 item\. I checked 1 of the 2 numbers I found; the other 1, in “Table 1”, was not checked because the check could not run \(C2\)\..*The report with each recomputation is on the page\./);
  const [read, unread] = [findings[0]!, { claim_id: "R1", status: "unverifiable", evidence: [], rationale: "The public record was not looked up: no answer" }];
  assert.match(ruleLead({ messages: [{ role: "user", content: "Verify the key claims of this paper." }, step, tool("call_extract_1", JSON.stringify(claims.slice(0, 1))), step, tool("call_verify_1", JSON.stringify([read, unread])), step, tool("call_synth_1", "Done.")] } as never, paper).text!, /and checked 1 item\..* 1 could not be checked \(R1\)\./);
  // C2's check failed and C1 was never a claim: the two counts differ, so both are said.
  const partly = ruleLead({ messages: [{ role: "user", content: "Verify the key claims of this paper." }, step, tool("call_extract_1", JSON.stringify(claims.slice(1))), step, tool("call_verify_1", JSON.stringify(findings.slice(1))), step, tool("call_synth_1", "Done.")] } as never, paper).text!;
  assert.match(partly, /I checked 0 of the 2 numbers I found; the other 2, in “Table 1”, were not checked\. .*1 check could not run \(C2\)\./);
  const failed = lead("The report could not be published: Error from website_publish_report: refused");
  assert.match(failed, /The report could not be published: Error/);
  assert.doesNotMatch(failed, /on the page\./);
});

test("a paper whose only result could not be read is not said to have none", () => {
  const paper = article(wrap([["Scale", "z", "p"]], [["A", "2.10", ".036"]]));
  const step = { role: "assistant" as const, content: "", tool_calls: [] };
  const answer = ruleLead({ messages: [{ role: "user", content: "Verify the key claims of this paper." }, step, { role: "tool", tool_call_id: "call_extract_1", content: "[]" }] } as never, paper).text!;
  assert.match(answer, /^I could not read the part of the paper that prints its 1 number to check, in “Table 1”, so nothing was checked\./);
});

test("an exact p that is not the p of its z or χ² is left to the reader", async () => {
  const table = (caption: string, p: string) => article(wrap([["Outcome", "Z", "P"]], [["Pain", "−2.023", p]], "Table 1", caption));
  const status = async (paper: ReturnType<typeof article>) => (await check(paper)).verdicts.find((v) => v.checks)!;
  const exact = await status(table("Wilcoxon signed-rank tests.", ".063"));
  assert.equal(exact.status, "inconclusive");
  assert.match(exact.rationale, /The exact p of a rank test differs from the p of the z in a small sample\. The paper has the words “Wilcoxon”/);
  const eleven = article(wrap([["Outcome", "Z", "P"]], [["Pain", "−2.934", ".001"]], "Table 1", "Wilcoxon signed-rank tests."));
  assert.equal((await status(eleven)).status, "inconclusive");
  const fisher = (caption: string) => article(wrap([["Event", "χ<sup>2</sup>", "df", "P"]], [["Any", "5.00", "1", ".087"]], "Table 1", caption));
  assert.match((await status(fisher("Chi-square or Fisher’s exact test."))).rationale, /The p of Fisher's exact test differs from the p of the χ² in a small sample/);
  assert.equal((await status(fisher("Chi-square tests."))).status, "contradicted");
  const one = (row: string[], caption: string, head = ["Event", "χ<sup>2</sup>", "df", "P"]) => article(wrap([head], [row], "Table 1", caption));
  assert.equal((await status(one(["Death", "9.09", "1", ".100"], "Pearson statistics and Fisher’s exact P values."))).status, "inconclusive");
  assert.equal((await status(one(["Pain", "−3.059", ".000"], "Wilcoxon signed-rank tests.", ["Outcome", "Z", "P"]))).status, "inconclusive");
  assert.equal((await status(one(["Pain", "−3.059", ".000"], "Tests of two proportions.", ["Outcome", "Z", "P"]))).status, "contradicted");
  assert.deepEqual(numbersOf([["Variable", "t/χ2", "P<sup>a</sup>"]], [["Event", "χ2(1) = 9.09", ".100"]]), ["χ2 = 9.09, df = 1, p = .100"]);
  assert.deepEqual(findReportedNumbers(article(wrap([["Variable", "t/χ2", "P<sup>a</sup>"]], [["Event", "χ2(1) = 9.09", ".100"]], "Table 1", "Events.", "a Fisher’s exact test.")).sections[1]!.text), []);
  assert.equal((await status(table("Wilcoxon signed-rank tests.", ".630"))).status, "contradicted");
  assert.equal((await status(table("Tests of two proportions.", ".063"))).status, "contradicted");
});

test("a sign in an attribute does not end the tag", () => {
  const paper = parseJats("<article><body><sec sec-type=\"a > b\" id='x\">'><title>Results</title><p>Scores <xref rid=\"b>1\" ref-type=\"fig\">rose</xref>.</p></sec></body></article>").paper;
  assert.deepEqual(paper.sections.map((s) => [s.heading, s.text]), [["Results", "Scores rose."]]);
});

test("a one-tailed p of a result that went the other way is left to the reader", async () => {
  const status = async (row: string[], head: string[]) => (await check(article(wrap([head], [row])))).verdicts.find((v) => v.checks)!;
  const hr = await status(["PFS", "1.43 (1.05–1.95)", "0.99"], ["Outcome", "HR (95% CI)", "p"]);
  assert.equal(hr.status, "inconclusive");
  assert.match(hr.rationale, /fits a one-tailed test whose result went the other way \(0\.98\d\d\)/);
  assert.equal((await status(["PFS", "1.43 (1.05–1.95)", "0.60"], ["Outcome", "HR (95% CI)", "p"])).status, "contradicted");
  assert.equal((await status(["Recall", "−2.10", "0.98"], ["Outcome", "z", "p"])).status, "inconclusive");
  assert.equal((await status(["Recall", "−2.10", "0.60"], ["Outcome", "z", "p"])).status, "contradicted");
});
