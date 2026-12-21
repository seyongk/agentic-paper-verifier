import { findReportedNumbers, findDoi, findPaperDoi, sentenceAround, ONE_TAILED, TWO_TAILED, CORRECTION_EVIDENCE, SPHERICITY_EVIDENCE } from "../../../packages/core/src/verifier/extract.ts";
let fail = 0;
const eq = (got: unknown, want: unknown, label: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
  if (!ok) fail++;
};
const kinds = (t: string) => findReportedNumbers(t).map((x) => (x.kind === "test" ? `${x.test}${x.df1 ?? ""}${x.df2 !== undefined ? "," + x.df2 : ""}=${x.value}${x.comparator}${x.reportedP}` : x.kind === "percentage" ? `${x.count}/${x.total}=${x.percent}%` : `M${x.mean}n${x.n}`));
eq(kinds("t(58) = 2.10, p = .02"), ["t58=2.10=.02"], "basic t");
eq(kinds("t (58)=−2.10 , p<.001"), ["t58=-2.10<.001"], "spaces, unicode minus");
eq(kinds("F(1.65, 95.7) = 4.2, p = .03"), ["F1.65,95.7=4.2=.03"], "decimal df (Greenhouse-Geisser)");
eq(kinds("χ²(2, N = 1,204) = 7.1, p = .029"), ["chi22=7.1=.029"], "chi2 with N and thousands");
eq(kinds("Z = -2.33, p = .02 and z = 1.2, p > .05"), ["z=-2.33=.02", "z=1.2>.05"], "z both cases");
eq(kinds("r(48) = 1.20, p = .01"), [], "r above 1 dropped");
eq(kinds("t(58) = 2.10 p = .02"), [], "no comma before p: not matched (statcheck)");
eq(kinds("T(58) = 2.10, p = .02"), [], "case-sensitive test letter");
eq(kinds("t(58) = 2.10, ns"), [], "ns not matched");
eq(kinds("Wait(58) = 2.10, p = .02"), [], "t inside a word");
eq(kinds("p = 1.5 t(5) = 1, p = 1.5"), [], "p above 1 dropped");
eq(kinds("Of the 60 participants, 41 (68.3%) were women"), ["41/60=68.3%"], "of-the pattern");
eq(kinds("41 of 60 participants (68.3%)"), ["41/60=68.3%"], "count of total");
eq(kinds("41/60 (68.3 %)"), ["41/60=68.3%"], "slash");
eq(kinds("61 of 60 participants (101%)"), [], "count above total dropped");
eq(kinds("in 3 of 4 conditions (45% of trials)"), [], "percent of something else");
eq(kinds("M = 3.45, SD = 1.2, n = 30"), ["M3.45n30"], "APA mean");
eq(kinds("M = 3.45, SD = 1.2, n = 300"), [], "GRIM not applicable (n >= 100)");
eq(kinds("mean age was 20.45 years (SD = 1.71, n = 30)"), ["M20.45n30"], "worded mean");
const etas = (t: string) => findReportedNumbers(t).flatMap((x) => (x.kind === "eta_squared" ? [`F${x.df1},${x.df2}=${x.f}:${x.value}`] : []));
eq(etas("F(1, 58) = 4.41, p = .04, η²p = .07."), ["F1,58=4.41:.07"], "eta squared after F, sentence end");
eq(etas("F(2, 116) = 2.91, p < .05, ηp² = .048"), ["F2,116=2.91:.048"], "ηp²");
eq(etas("F(1, 58) = 4.41, p = .04; η² = .30 for B"), [], "after a semicolon it may be another effect's");
eq(etas("F(1.67, 48.43) = 4.41, p = .03, partial eta squared = .13"), ["F1.67,48.43=4.41:.13"], "worded, fractional df");
eq(etas("F(1, 58) = 4.41, p = .04, η2 = .07, and t(5) = 2.1, p = .09"), ["F1,58=4.41:.07"], "plain η2");
eq(etas("F(1, 58) = 4.41, p = .04, ηG² = .02"), [], "generalized eta squared is another measure");
eq(etas("F(1, 58) = 4.41, p = .04, d = 0.50"), [], "d is not eta squared");
eq(etas("F(1, 58) = 4.41, p = .04, which gave η²p = .07"), [], "words between: needs reading");
eq(etas("t(58) = 2.10, p = .04, η² = .07"), [], "only after an F test");
eq(findReportedNumbers("F(1, 58) = 4.41, p = .04, η²p = .07").map((x) => x.kind), ["test", "eta_squared"], "the F test stays first, the eta squared after it");
eq(findDoi("see https://doi.org/10.1037/a0012345)."), "10.1037/a0012345", "doi trailing ).");
eq(findDoi("doi:10.1016/S0140-6736(20)30183-5."), "10.1016/S0140-6736(20)30183-5", "doi with balanced parens");
eq(findDoi("no doi here 10.12/abc"), null, "short prefix not a DOI");
eq([ONE_TAILED.test("non-directional"), ONE_TAILED.test("bidirectional"), ONE_TAILED.test("one-sided"), ONE_TAILED.test("directional hypotheses"), TWO_TAILED.test("two tailed")], [false, false, true, false, true], "direction words; directional is not one-tailed");
eq([ONE_TAILED.test("one-\ntailed"), ONE_TAILED.test("1-tailed"), ONE_TAILED.test("one\u2010sided"), ONE_TAILED.test("single-sided"), TWO_TAILED.test("2-tailed"), TWO_TAILED.test("two\u00adtailed"), ONE_TAILED.test("someone tailed"), ONE_TAILED.test("p = .1-tailed")], [true, true, true, true, true, true, false, false], "direction spellings: line-break hyphen, digits, PDF hyphens");
eq([ONE_TAILED.test("one-tail"), TWO_TAILED.test("two-tail"), ONE_TAILED.test("one-tails"), ONE_TAILED.test("one-tailor")], [true, true, false, false], "one-tail spelling");
eq(kinds("12 of 2019 participants (0.6%)"), [], "a year is not a total");
eq(kinds("Of the 1,204 participants, 602 (50.0%) were women"), ["602/1204=50.0%"], "thousands total");
eq(kinds("M = 3.47, SD = 1.10, N = 1,204"), [], "GRIM not applicable for n = 1,204 at 2 decimals");
eq(kinds("M = 3.4751, SD = 1.10, N = 1,204"), ["M3.4751n1204"], "n with comma read");
eq(kinds("t(30) = 2.50, p = 2.0e-3"), ["t30=2.50=2.0e-3"], "p in e-notation read");
eq(kinds("t(30) = 2.50, p = 1.8 × 10^-2"), [], "p as a power of ten skipped");
eq(kinds("t(30) = 5.20, p = .000"), ["t30=5.20=.000"], "p = .000 read (flagged later)");
eq(findPaperDoi("Commentary on https://doi.org/10.1111/other.1\nhttps://doi.org/10.2222/mine.2"), "10.2222/mine.2", "commentary DOI skipped");
eq(findPaperDoi("Data available at https://doi.org/10.5281/zenodo.1\nDOI 10.3333/own.3"), "10.3333/own.3", "repository DOI skipped");
eq(findPaperDoi("Preregistered at https://doi.org/10.4444/x.1"), null, "only another work's DOI");
eq(findDoi("https://doi.org/10.1234/abc.0123Received 3 May 2020"), "10.1234/abc.0123", "glued word cut from DOI");
const st = "First one. The test gave t(5) = 2.0, p = .1. Next.";
eq(sentenceAround(st, st.indexOf("t(5)"), "t(5) = 2.0, p = .1".length), "The test gave t(5) = 2.0, p = .1.", "sentence around");
const long = "Intro. " + "word ".repeat(200) + "t(5) = 2.0, p = .1 " + "word ".repeat(200) + "end. Next.";
const cut = sentenceAround(long, long.indexOf("t(5)"), 18);
eq([cut.length <= 322, cut.includes("t(5) = 2.0, p = .1"), cut.startsWith("…"), cut.endsWith("…")], [true, true, true, true], "long sentence windowed around the match");
// Speed on hostile input: every pattern must stay linear.
const hostile = [
  "t(" + "1".repeat(200000),
  "Of the 1" + " aa".repeat(100000),
  "1 of 2" + " a".repeat(100000),
  "mean" + " a".repeat(100000),
  ("M = 1.1, SD = 1." + "1".repeat(50)).repeat(5000),
  "10.1234/" + "a".repeat(300000),
  "χ2(" + "1".repeat(100000) + ", N = " + "1,".repeat(50000),
  ". A".repeat(100000),
];
for (const h of hostile) {
  const t0 = performance.now();
  findReportedNumbers(h);
  findDoi(h);
  sentenceAround(h, Math.floor(h.length / 2), 5);
  const ms = performance.now() - t0;
  eq(ms < 1500, true, `hostile input ${h.slice(0, 12)}… ${h.length} chars in ${ms.toFixed(0)} ms`);
}
const cs = (t: string) => CORRECTION_EVIDENCE.test(t);
eq(["All p values were Bonferroni-corrected.", "p values were corrected", "pvalues were adjusted", "using the Benjamini–Hochberg procedure", "corrected for multiple comparisons", "FDR-adjusted p values", "a Holm correction was applied", "Holm and Larsen (2018) reported", "Tukey's HSD was used", "uncorrected for multiple comparisons", "adjusted for age"].map(cs), [true, true, true, true, true, true, true, false, true, false, false], "paper-level correction wording (Tukey's HSD adjusts p values)");
eq(cs("Because the contrasts were planned, no Bonferroni correction was applied."), true, "a negated mention is still a mention (the verdict only quotes it)");
// The paper's own DOI: the first line is its title; comment wording counts only right before a DOI.
eq(findPaperDoi("Reply to Smith et al.: Memory and sleep\nhttps://doi.org/10.1111/own.1"), "10.1111/own.1", "a reply's title on the first line keeps its DOI");
eq(findPaperDoi("Amygdala response to fearful faces https://doi.org/10.1111/own.2"), "10.1111/own.2", "'response to' inside a one-line title keeps the DOI");
eq(findPaperDoi("Corrigendum: Memory and sleep doi:10.1111/own.3"), "10.1111/own.3", "a corrigendum's own one-line title keeps its DOI");
eq(findPaperDoi("Corrigendum to: https://doi.org/10.1111/other.4\nDOI 10.1111/own.4"), "10.1111/own.4", "'Corrigendum to:' right before a DOI skips it");
eq(findPaperDoi("A title\nComment on “Another work”\nCarney et al. (2010)\nhttps://doi.org/10.1177/other.5"), null, "a comment block below the title skips its DOI");
eq(findPaperDoi("Comment on “Another work”\nhttps://doi.org/10.1177/other.6"), "10.1177/other.6", "a comment title on the first line does not skip (the record check guards it)");
eq(["Outliers were down-weighted with Tukey's biweight method.", "Greenhouse–Geisser corrected p values are reported.", "Odds ratios and p values were adjusted for age and sex.", "We report covariate-adjusted p values from ANCOVA.", "Benjamini's approach to replicability motivates our design.", "Familywise error inflation is a known problem.", "Age-adjusted p values are shown."].map(cs), [false, false, false, false, false, true, false], "not multiple-comparison wording (Familywise still can describe one)");
eq(["The familywise error rate was controlled at .05.", "controlling the familywise error rate", "Benjamini–Hochberg", "Tukey-adjusted p values", "p values were adjusted for multiple comparisons", "Holm's sequential procedure"].map(cs), [true, true, true, true, true, true], "multiple-comparison wording kept");
eq(["Greenhouse–Geisser corrected", "Huynh-Feldt", "GG-corrected p values", "sphericity-corrected", "greenhouses"].map((t) => SPHERICITY_EVIDENCE.test(t)), [true, true, true, true, false], "sphericity wording");
eq(findPaperDoi("Saccadic adaptation and error correction https://doi.org/10.1167/jov.21.5.1"), "10.1167/jov.21.5.1", "a title ending in 'correction' keeps its DOI");
eq(findPaperDoi("A title\nRetraction of: https://doi.org/10.1111/other.7\nhttps://doi.org/10.1111/own.7"), "10.1111/own.7", "'Retraction of:' right before a DOI skips it");
eq(["Holm's method was applied.", "P values were corrected for the number of tests performed.", "P values were adjusted for multiplicity.", "Tukey's HSD", "honestly significant difference", "Dunnett's test", "Scheffé's method", "Games–Howell", "Tukey–Kramer"].map(cs), [true, true, true, true, true, true, true, true, true], "named post hoc procedures and multiplicity wording");
eq(["Tukey's biweight", "Hochberg and Tamhane (1987) describe", "We adjusted for the number of siblings."].map(cs), [false, false, false], "procedure names without a procedure");
eq(["Dunnett and Kiefer (2015) found", "We controlled for the number of comparisons participants made per day.", "Holm (2015) adjusted scores for age", "P values were adjusted for number of children and age.", "controlled for multiplicity of infection"].map(cs), [false, false, false, false, false], "surnames, covariates and infection multiplicity are not correction wording");
eq(["Alpha was adjusted for the number of tests.", "Holm-adjusted p values", "Dunnett's procedure", "Scheffé-corrected", "Holm's step-down procedure"].map(cs), [true, true, true, true, true], "correction wording kept after narrowing");
// A match is quoted as words that can describe a correction, so it must be whole: never cut before words that make it something else.
const whole = (t: string) => CORRECTION_EVIDENCE.exec(t)?.[0] ?? null;
eq(["Models were adjusted for multiple confounders.", "Analyses controlled for multiple sclerosis subtype.", "P values were adjusted for age and sex.", "We report BMI-adjusted p values.", "For 2 x 2 tables we report continuity-corrected p values.", "Models accounted for multiple tests per participant."].map(whole), [null, null, null, null, null, null], "no quote cut before covariate words");
eq(["All p values were Bonferroni-corrected for multiple comparisons (Holm 1979).", "P values were corrected for the number of tests performed.", "Holm-adjusted p values are reported.", "We report FDR-adjusted p values."].map(whole), ["p values were Bonferroni-corrected for multiple comparisons", "P values were corrected for the number of tests", "Holm-adjusted p values", "FDR-adjusted p values"], "whole quotes");
eq(["We report FWE-corrected p values.", "pFWE < .05", "whole-brain corrected", "small volume corrected", "cluster-level corrected", "TFCE-corrected", "FWER"].map(cs), [true, true, true, true, true, true, true], "neuroimaging correction wording");
// Round 22, measured on real open-access papers.
eq(kinds("identified [F(1, 11) = 21.637, P = 0.001]. No effect (t(30) = 1.2, P < .05)"), ["F1,11=21.637=0.001", "t30=1.2<.05"], "capital P (PLOS, medical style)");
{
  const { parsePlainTextPaper } = await import("../../../packages/core/src/verifier/paper.ts");
  const at = (doc: any, needle: string) => doc.sections.find((s: any) => s.text.includes(needle))?.heading ?? null;
  const a = parsePlainTextPaper(["2.5 Million children and screen time", "doi:10.1234/abc.1", "", "Methods", "We tested 40 people.", "", "7. fMRI task-based data analysis", "Images were corrected for multiple comparisons.", "Outliers beyond the", "2.5 SD above the mean were dropped.", "Results", "Table 1 Means by group.", "A\t1.2", "The groups differed, t(38) = 2.1, p = .04.", "References", "1. Smith J. A paper. J Psy. 2020;1:1-9.", "2. Lee K, Park S, Kim H", "Another title. 2021."].join("\n"));
  eq([a.doi, at(a, "Million"), at(a, "Images were"), at(a, "2.5 SD"), at(a, "groups differed"), at(a, "A\t1.2"), at(a, "Another title")], ["10.1234/abc.1", "Front matter", "Methods", "Methods", "Results", "Results", "References"], "a numbered line is not a heading; a table caption in the body is not a heading");
  const b = parsePlainTextPaper(["T", "Results", "Fine.", "2.2 Measures of food preferences", "References", "1. Smith J. A paper. 2020.", "Table 1", "Pairwise comparisons", "x\t1", "Table 2 Means", "y\t2"].join("\n"));
  eq(b.sections.map((s: any) => s.heading), ["Front matter", "Results", "References", "Table 1", "Table 2 Means"], "table captions after the references start sections");
  // The text before the first heading was shown as a section called "Text" holding only the title and DOI.
  eq([a.sections[0].id, parsePlainTextPaper("A title\nt(29) = 2.10, p = .045.").sections.map((s: any) => s.heading)], ["front-matter", ["Text"]], "the text before the first heading is the front matter; a paste with no heading stays one Text section");
  const pre = "A title\nAn author\n" + "x ".repeat(983);
  const straddle = parsePlainTextPaper(pre + "doi:10.1234/abcd.5678 more prose\nt(29) = 2.10, p = .045.");
  eq([pre.length + "doi:".length < 2000 && pre.length + "doi:10.1234/abcd.5678".length > 2000, straddle.doi], [true, "10.1234/abcd.5678"], "a DOI cut by the 2,000-character header limit is read whole");
  const glued = parsePlainTextPaper(pre + "seehttps://example.org/" + "a".repeat(40) + "/10.9999/cited.2 more\nt(29) = 2.10, p = .045.");
  eq(glued.doi ?? null, null, "a DOI that starts after the 2,000-character cut is not read, even glued to a word that crosses it");
}
{
  // "P < 0.000 01" groups decimals in threes; reading 0.000 made a false p = .000 error. It is now not read.
  const ps = (t: string) => findReportedNumbers(t).filter((n: any) => n.kind === "test").map((n: any) => n.reportedP);
  eq([ps("Z = 6.12, P < 0.000 01."), ps("Z = 6.12, P < 0.000\u200901."), ps("z = 2.1, p = .036 (two-tailed)."), ps("z = 2.1, p = .04 1 year on.")], [[], [], [".036"], [".04"]], "a p with its decimals grouped by a space is not read as its first group");
}
console.log(fail ? `FAILURES: ${fail}` : "ALL PASS");
process.exit(fail ? 1 : 0);
