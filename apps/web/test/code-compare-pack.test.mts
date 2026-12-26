// The numbered text two readers compare a paper with its code from: which sentences and lines it
// holds, what it leaves out and what it names instead of printing. All papers and scripts are invented.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPack, codeLines, codeText, parseJats, parsePlainTextPaper, selectSentences, type PaperDocument } from "../../../packages/core/src/verifier/index.ts";

const METHODS = "Methods\nSlow answers were removed and the two groups were compared.";
const withCode = (code: Record<string, string>, text = METHODS): PaperDocument => ({ ...parsePlainTextPaper(text), code: Object.entries(code).map(([path, content]) => ({ path, content })) });
const lines = (code: string, path = "a.R") => codeLines(withCode({ [path]: code }));
const printed = (code: string, path = "a.R") => codeText(lines(code, path)).split("\n").slice(1);
const kept = (text: string) => selectSentences(parsePlainTextPaper(text)).kept.map((s) => s.text);
/** Names of the "Marker XX" sentences a text holds. */
const markers = (texts: string[]) => [...new Set(texts.join(" ").match(/(?<=Marker )[A-Z]{2}/g) ?? [])].join(" ");
const says = (k: string) => `Marker ${k} answers slower than 3 SD were removed before the paired t test.`;
/** The statement numbers of the lines, counted from 1. */
const statements = (code: string, path = "a.R") => lines(code, path).map((l) => l.stmt);

const model = (v: string) => [`fit_${v} <- glm(${v} ~ x1 + x2, family = poisson, data = d)`, `summary(fit_${v})`, `irr_${v} <- exp(coef(fit_${v}))`, `ci_${v} <- exp(confint(fit_${v}))`, `print(data.frame(irr_${v}, ci_${v}))`];

test("a copied block with one name left unchanged is printed in full", () => {
  for (const at of [0, 3]) {
    const copy = model("bees").map((l, i) => (i === at ? l.replace(/(glm\(|confint\(fit_)bees/, "$1moths") : l));
    const text = printed([...model("moths"), "other <- 1", ...copy].join("\n"));
    copy.forEach((l, i) => assert.ok(text.some((row) => row === `A${i + 7} ${l}` || row === `A${i + 7}* ${l}`), l));
  }
});

test("an exact copy of four lines is named, a shorter one is printed", () => {
  const text = printed([...model("moths"), "d <- d2", ...model("moths"), "d <- d3", ...model("moths").slice(0, 3)].join("\n"));
  assert.ok(text.includes("A7-A11 exactly the same text as A1-A5"));
  assert.ok(text.some((l) => l.startsWith("A13* fit_moths")));
  // The copy counts as covered with the lines it repeats.
  assert.equal(buildPack(withCode({ "a.R": [...model("moths"), "d <- d2", ...model("moths")].join("\n") })).copyOf.get("A8"), "A2");
});

test("a run of x = f(x) lists every name, and another function ends it", () => {
  assert.deepEqual(printed("d$a = scale(d$a)\nd$b = scale(d$b)\nd$c = scale(d$c)\nd$e = scale(d$f)\nd$g = log(d$g)"), [
    "A1* d$a = scale(d$a)",
    "A2-A3 the same statement, x = scale(x), for d$b, d$c",
    "A4* d$e = scale(d$f)",
    "A5* d$g = log(d$g)",
  ]);
  assert.equal(printed("a <- f(a)\nb <- f(b)").length, 2, "two are printed");
});

test("a changed number, column, outcome or data set stays printed", () => {
  const code = ["d <- read.csv(\"d.csv\")", ...model("moths"), "d$rt <- ifelse(d$rt > 2000, NA, d$rt)", ...model("moths"), "d$rt = scale(d$rt)", "d$age = scale(d$age)", "d$dose = scale(d$dose)", "m <- lm(rt ~ age, data = d)"];
  const changes = [(l: string) => l.replace("2000", "1500"), (l: string) => l.replace("d$rt", "d$zz"), (l: string) => l.replace(/~ (\w+)/, "~ zz"), (l: string) => l.replace("data = d", "data = zz")];
  let n = 0;
  code.forEach((line, i) => {
    for (const change of changes) {
      const now = change(line);
      if (now === line) continue;
      n++;
      assert.ok(printed(code.map((l, k) => (k === i ? now : l)).join("\n")).some((row) => row.replace(/^A\d+\*? /, "") === now), now);
    }
  });
  assert.equal(n, 9);
});

test("files are lettered, and blank lines and rulers are left out without shifting numbers", () => {
  const text = codeText(codeLines(withCode({ "one.R": "x <- 1\n\n#########\ny <- 2", "two.py": "z = 3" })));
  assert.equal(text, "CODE A = one.R (4 lines)\nA1 x <- 1\nA4 y <- 2\n\nCODE B = two.py (1 lines)\nB1 z = 3");
});

test("only a whole heading leaves a part out", () => {
  const paper = ["A title", "Introduction", "Marker XX we ask.", "Methods", "Participants", says("AA"), "Background EEG activity", says("BB"), "Supplementary analyses", says("CC"), "Results", "Main analysis", says("DD"), "Supplementary analyses", says("EE"), "Discussion", "Marker YY we discuss."].join("\n");
  assert.equal(markers(kept(paper)), "AA BB CC DD EE");
  assert.equal(markers(selectSentences(parsePlainTextPaper(paper)).left.map((s) => s.text)), "XX YY");
});

test("methods after the discussion are read again, and reference lists never are", () => {
  const paper = ["Title", "Abstract", says("AA"), "Discussion", "Marker XX we discuss.", "Online Methods", says("BB"), "Statistics and reproducibility", says("CC"), "References", "1. Marker YY A. Statistical Methods in Botany.", "2 Marker YY B. On moths", "Methods", says("DD")].join("\n");
  const { kept: read, left } = selectSentences(parsePlainTextPaper(paper));
  assert.equal(markers(read.map((s) => s.text)), "AA BB CC DD");
  assert.equal(markers(left.map((s) => s.text)), "XX", "a reference is no sentence that could describe a step");
});

test("a numbered heading outside the part left out ends it", () => {
  const paper = ["Title", "1 Introduction", "Marker XX we ask.", "1.2 Moths in towns", "Marker XX moths fly.", "2 Field work", says("AA"), "2.4 Discussion", "Marker XX so far.", "2.4.1 Caveats", "Marker XX few moths.", "2.5 Follow-up", says("BB"), "3 Conclusion", "Marker XX we conclude."].join("\n");
  assert.equal(markers(kept(paper)), "AA BB");
});

test("a paper without headings, or with none that says what was done, is kept whole", () => {
  assert.equal(markers(kept([says("AA"), says("BB")].join("\n"))), "AA BB");
  assert.equal(markers(kept(["Abstract", says("AA"), "Introduction", says("BB"), "Our approach", says("CC")].join("\n"))), "AA BB CC", "an abstract alone is not enough");
  assert.equal(markers(kept(["Abstract", says("AA"), "Introduction", says("BB"), "References", says("XX")].join("\n"))), "AA BB");
});

test("text before the first heading is not lost", () => {
  const short = ["A title of the paper", "A. Author, B. Author", "Department of Moths, Town", says("AA"), "Results", says("BB")].join("\n");
  assert.deepEqual(kept(short), [says("AA"), says("BB")]);
  const { left } = selectSentences(parsePlainTextPaper(short));
  assert.deepEqual(left.map((s) => s.text), ["A title of the paper", "A. Author, B. Author"], "the title block is not read");
  const long = ["A title", ...Array.from({ length: 90 }, () => "The traps were emptied each morning and the moths were counted by two people."), "Experimental set-up", says("AA"), "Discussion", "Marker XX."].join("\n");
  assert.equal(markers(kept(long)), "AA");
});

test("headings of a PubMed Central article decide by their parents", () => {
  const sec = (title: string, body: string) => `<sec><title>${title}</title>${body}</sec>`;
  const p = (t: string) => `<p>${t}</p>`;
  const { paper } = parseJats(`<article><front><article-meta><title-group><article-title>T</article-title></title-group></article-meta></front><body>${[
    sec("Introduction", p("Marker XX one.") + sec("Statistical learning in moths", p("Marker XX two."))),
    sec("Where the moths came from", p(says("AA"))),
    sec("Study 1", sec("Methods", p(says("BB"))) + sec("Discussion", p("Marker XX three."))),
    sec("Discussion", p("Marker XX four.") + sec("What the traps show", p("Marker XX five."))),
    sec("Data handling", p(says("CC"))),
  ].join("")}</body></article>`);
  const { kept: read, left } = selectSentences(paper);
  assert.equal(markers(read.map((s) => s.text)), "AA BB CC");
  assert.equal(left.length, 5);
  assert.ok(left.some((s) => s.heading === "Discussion: What the traps show"));
});

test("lines broken at the page's width are joined, as a PDF gives them", () => {
  const body = "Forty adults took part. We excluded answers that were slower than three standard deviations above the mean of each person, because such answers show that attention had wandered. The Beck Depression Inventory was filled in by all adults before the traps were opened, see Smith et al. (2015) for details.";
  const wrapped = (width: number) => body.split(" ").reduce<string[]>((out, w) => ((out.at(-1) + " " + w).length > width || !out.length ? [...out, w] : [...out.slice(0, -1), `${out.at(-1)} ${w}`]), []);
  const paper = ["Title", "Methods", "Moths and people", ...wrapped(60), "Handling of the traps", ...wrapped(60), "Discussion", ...wrapped(60)].join("\n");
  const { kept: read, left } = selectSentences(parsePlainTextPaper(paper));
  assert.deepEqual(read.slice(0, 3).map((s) => s.text), ["Forty adults took part.", body.split(/(?<=part\.|wandered\.) /)[1], body.split(/(?<=part\.|wandered\.) /)[2]]);
  assert.deepEqual([read.length, left.filter((s) => s.text !== "Title").length], [6, 3]);
  assert.deepEqual([...new Set(read.map((s) => s.sub))], ["Moths and people", "Handling of the traps"]);
  // A page break does not end a sentence either.
  assert.ok(kept(["Methods", ...wrapped(60).slice(0, 3), "", ...wrapped(60).slice(3)].join("\n")).some((s) => s === body.split(/(?<=part\.|wandered\.) /)[1]));
});

test("no line is dropped silently", () => {
  const list = ["Adults", "Good eyesight", "No history of moth allergy", "right handed", "Age 18 to 35"];
  const read = selectSentences(parsePlainTextPaper(["Methods", "We took people with these features:", ...list, "They were paid."].join("\n"))).kept;
  for (const item of list) assert.ok(read.some((s) => s.text.includes(item) || s.sub === item), item);
  const paper = ["Title of it", "Methods", "Sample", "Data were pooled over nights", "One bat was lost", "It was found.", "Results", "Model selection used AIC", "p values were adjusted."].join("\n");
  const { kept: all } = selectSentences(parsePlainTextPaper(paper));
  const shown = all.map((s) => `${s.sub} ${s.text}`).join(" ");
  for (const l of paper.split("\n").slice(4)) if (l !== "Results") assert.ok(shown.includes(l), l);
});

test("a short sentence with a heading's words is a sentence", () => {
  assert.deepEqual(kept("Methods\nModels included age.\nWe measured blood pressure in every participant before breakfast."), ["Models included age.", "We measured blood pressure in every participant before breakfast."]);
  assert.deepEqual(kept("Methods\nSlow answers were removed and the two groups were compared.\nData were standardized."), ["Slow answers were removed and the two groups were compared.", "Data were standardized."]);
  assert.deepEqual(kept("Methods\nSlow answers were removed and the two groups were compared.\nParticipants fasted overnight."), ["Slow answers were removed and the two groups were compared.", "Participants fasted overnight."]);
});

test("abbreviations do not end a sentence", () => {
  assert.deepEqual(kept("Methods\nWe used a filter (e.g. Butterworth, see Fig. 2) as J. Doe et al. (2010) did. Then we stopped."), ["We used a filter (e.g. Butterworth, see Fig. 2) as J. Doe et al. (2010) did.", "Then we stopped."]);
});

test("a statement is grouped over its lines, and only those", () => {
  assert.deepEqual(statements("d <- d %>%\n  filter(g %in% c(\"a\"), rt %% 2 == 0) %>%  # keep (all\n\n  mutate(y = 1)\ne <- 2"), [1, 1, 1, 1, 2]);
  assert.deepEqual(statements("lapply(s, function(d) {\n  m <- lm(y ~ x, d)\n  t.test(d$a,\n    d$b)\n})\nz <- 1"), [1, 2, 3, 3, 4, 5], "a block inside a call holds statements of its own");
  assert.deepEqual(statements("a <- c(1, 2\nb <- 3\nd <- 4"), [1, 2, 3], "a bracket never closed does not swallow the file");
  assert.deepEqual(statements("a <- \"x(\"\nb <- 'it (' # it's (\nd <- 1"), [1, 2, 3]);
  assert.deepEqual(statements("d = {\n  'a': 1,\n}\ny = (d\n  .query('rt > 2'))\nz = 1", "a.py"), [1, 1, 1, 2, 2, 3]);
  assert.deepEqual(statements("m = [1 2 ... first\n 3 4];\nk = (a' + b') * c;\ns = 'it''s (';\nz = 1;", "a.m"), [1, 1, 2, 3, 4]);
});

test("R, Python and MATLAB lines that decide something are marked", () => {
  const marked = (code: string, path: string) => lines(code, path).filter((l) => l.marked).map((l) => l.line);
  assert.deepEqual(marked("library(lme4)\nx <- 3\nd <- d[d$ok == 1, ]\nm <- lmer(y ~ x + (1 | id), d)\nplot(d)\np.adjust(p, \"holm\")", "a.R"), [3, 4, 6]);
  assert.deepEqual(marked("import numpy as np\ndf = df[df.rt > low]\ny = np.log(df.rt)\nres = stats.ttest_ind(a, b,\n    equal_var=False)\nplt.plot(y)\ndef f(x) -> int:", "a.py"), [2, 3, 4, 5]);
  assert.deepEqual(marked("EEG = pop_eegfiltnew(EEG, 0.1, 30);\n[b,a] = butter(4, [1 40]/(fs/2));\nx(abs(x) > 3*std(x)) = NaN;\n[h,p] = ttest2(g1, g2, 'Tail', 'right');\nfigure;\nx = y(z ~= 2);", "a.m"), [1, 2, 3, 4, 6]);
});

test("code that does not run is a comment and never marked", () => {
  const comments = (code: string, path: string) => {
    const all = lines(code, path);
    assert.ok(all.every((l) => !(l.comment && l.marked)));
    return all.filter((l) => l.comment).map((l) => l.line);
  };
  assert.deepEqual(comments("# d <- d[d$rt > 3, ]\n  #' t.test(a)\nx <- 1 # log(x)\n(d\n  %>% filter(rt > 200))", "a.R"), [1, 2]);
  assert.deepEqual(comments("\"\"\"We use a t test (always.\nfilter > 3\n\"\"\"\nq = \"\"\"\nwhere age > 18\n\"\"\"\nx = 1\n'''\ny = ttest(a)\n'''\nz = 2", "a.py"), [1, 2, 3, 8, 9, 10], "a docstring is a comment, a text value is not");
  assert.deepEqual(comments("% ttest(a)\n%{\nttest(b)\n%}\nx = 1;", "a.m"), [1, 2, 3, 4]);
  assert.deepEqual(comments("* regress y x\n/* old\nlogit y x\n*/\nregress y x // logit", "a.do"), [1, 2, 3, 4]);
  assert.deepEqual(comments("* old analysis\nx = log(x);\ny = a\n* b;\nz = 2;", "a.sas"), [1, 2], "a comment of SAS ends at its semicolon");
  assert.deepEqual(comments("* Old analysis\nT-TEST GROUPS=town\n  /VARIABLES=mass.\nCOMPUTE x = a\n  * b.\n\n* no period\n\nFREQUENCIES x.\n* one line.\nMEANS x.", "a.sps"), [1, 2, 3, 7, 10], "a comment of SPSS ends at a line that ends with a period, or at an empty one");
  assert.deepEqual(comments("---\ntitle: x\n---\nWe drop rt > 3 (see below.\n```{r, eval=FALSE}\nt.test(a)\n```\n```{r}\nlm(y ~ x)\n```", "a.Rmd"), [1, 2, 3, 4, 5, 6, 7, 8, 10], "prose and chunks that are not run");
  assert.deepEqual(comments("```{r}\n#| label: old\n#| eval: false\nwilcox.test(a)\n```\n```{r}\n#| echo: false\nt.test(a)\n```", "a.qmd"), [1, 2, 3, 4, 5, 6, 7, 9], "a chunk switched off by an option line");
  assert.equal(codeLines(withCode({ "a.R": "x <- 1 # log(x)" }))[0]!.marked, false, "a comment after the code does not mark it");
});

test("stars can be left out, and nothing else changes", () => {
  const paper = withCode({ "a.R": model("moths").join("\n") });
  assert.equal(buildPack(paper, false).text, buildPack(paper).text.replace(/^(A\d+)\*/gm, "$1"));
});

test("100 KB of repeated signs is read in seconds, not minutes", () => {
  const began = performance.now();
  for (const [path, unit] of [["a.R", "\"\\"], ["a.R", "a."], ["a.R", "\n"], ["a.R", "x\n"], ["a.R", "(\n"], ["a.R", "{\n"], ["a.py", "\"\"\""], ["a.py", "test "], ["a.m", "%a"], ["a.m", "a = f(a)\n"], ["a.do", "/*"]] as const) {
    const long = unit.repeat(100_000 / unit.length);
    buildPack(withCode({ [path]: long }));
    buildPack(withCode({ "a.R": "x <- 1" }, `Methods\n${long}`));
  }
  buildPack(withCode({ "a.R": "x <- 1" }, `Methods\n${"A. ".repeat(33_000)}`));
  assert.ok(performance.now() - began < 60_000);
});
