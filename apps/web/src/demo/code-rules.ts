// What the rule-based check compares between attached analysis code and the paper's text, with no
// model: the test direction (a one-sided test call in code against two-tailed tests in the paper)
// and the outlier cutoff in standard deviations. A wrong "contradicted" is the worst outcome, so
// both sides must be specific: a test function called with a one-sided argument, a sentence about
// tests or p values; a number applied to a z-score or an SD, a sentence about excluding data.
// Anything else is left to a live model. Each finding quotes the code line and the sentence,
// cited so the report links to both.
import { findReportedTests, sentenceAround, type PaperDocument } from "@apv/core/verifier";

export const CODE_DIRECTION_ID = "K1";
export const CODE_CUTOFF_ID = "K2";
export const CODE_CLAIMS: Record<string, string> = {
  [CODE_DIRECTION_ID]: "The analysis code runs the tests in the direction the paper states (one- or two-tailed).",
  [CODE_CUTOFF_ID]: "The analysis code excludes outliers at the cutoff the paper states.",
};
/** What each comparison is about, for the answer and the summary. */
export const CODE_TOPIC: Record<string, string> = { [CODE_DIRECTION_ID]: "the test direction", [CODE_CUTOFF_ID]: "the outlier cutoff" };

export interface CodeFinding {
  claim_id: string;
  status: "supported" | "contradicted" | "inconclusive";
  rationale: string;
  evidence: string[];
  /** The code lines the finding quotes, read with website_read_code_file where the verifier can. */
  reads: Array<{ path: string; line: number }>;
}

type Mention = (paper: PaperDocument, re: RegExp) => { words: string; cite: string } | null;

interface Line {
  path: string;
  line: number;
  /** The line without a trailing comment, for matching. */
  code: string;
  /** `code` with what is inside quotes blanked: a function named in a string is not called. */
  bare: string;
  /** The line as written, for quoting. */
  text: string;
}

/** A stretch of a sentence that says something was two-tailed; ABOUT_TESTS decides it is the tests. */
const TWO_SIDED_TEXT = /[^.;!?\n]{0,200}\btwo[- ]?(?:tailed|sided)\b[^.;!?\n]{0,200}/i;
const ABOUT_TESTS = /\btests?\b|\bp[- ]?values?\b|\bsignifican|α|\balpha\b|\bhypothes/i;
const ONE_SIDED_TEXT = /\b(?:one[- ]?(?:tailed|sided)|directional (?:test|hypothes[ie]s))\b/i;
/** Calls of significance tests in SciPy, pingouin, statsmodels, R and MATLAB; not power or sample-size functions. */
const TEST_CALL = /\b(?:ttest\w*|t\.test|wilcox(?:on)?\w*|mannwhitneyu|ranksums|cor\.test|pearsonr|spearmanr|kendalltau|binomtest|binom\.test|prop\.test|(?:proportions_)?ztest|signrank|ranksum|permutation_test)\s*\(/i;
/** Tests in Julia's HypothesisTests.jl: OneSampleTTest, UnequalVarianceTTest, MannWhitneyUTest, SignedRankTest, … */
const JULIA_TEST = /\b\w*(?:TTest|UTest|RankTest|BinomialTest|ZTest|SignTest)\s*\(/;
/** Julia's one-sided p value, `pvalue(t; tail=:right)`; only inside `pvalue(…)`, since confint and plots take `tail` too. */
const JULIA_TAIL = /\btail\s*=\s*:(?:right|left)\b/g;
const PVALUE_CALL = /\bpvalue\s*\(/;
/**
 * Kinds of test call, and how the paper shows it reports a result of that kind: a printed statistic
 * (t(58) = 2.10) or the test's name. A one-sided call of a kind the paper reports nothing of (a
 * binomial test against chance in a check script) says nothing about the reported tests.
 */
const TEST_KINDS: Array<{ call: RegExp; name: string; stat?: "t" | "r" | "z"; words: RegExp }> = [
  // "t = 2.10" or "t(29) = 2.10" also count, as findReportedTests needs the df and p right after the value.
  { call: /ttest|t\.test|TTest/i, name: "t test", stat: "t", words: /\bt[- ]tests?\b|\bStudent'?s? t\b|\bWelch'?s? t\b|(?<![\w.])t\s*(?:\(\s*\d+(?:\.\d+)?\s*\))?\s*=\s*[-−]?\d/i },
  { call: /pearsonr|spearmanr|kendalltau|cor\.test|CorrelationTest/i, name: "correlation test", stat: "r", words: /\b(?:pearson|spearman|kendall)\b|\bcorrelation (?:test|coefficient)s?\b|(?<![\w.])(?:r|ρ|rho|τ|tau)\s*(?:\(\s*\d+\s*\))?\s*=\s*[-−]?\.?\d/i },
  { call: /ztest|ZTest/i, name: "z test", stat: "z", words: /\bz[- ]tests?\b/i },
  { call: /wilcox|mannwhitneyu|ranksum|signrank|UTest|RankTest/i, name: "rank test", words: /\bwilcoxon\b|\bmann[- ]whitney\b|\brank[- ]sum\b|\bsigned[- ]rank\b|\bU\s*=\s*\d/i },
  { call: /binom|BinomialTest/i, name: "binomial test", words: /\bbinomial (?:test|sign test)\b|\bsign test\b/i },
  { call: /prop\.test/i, name: "test of proportions", words: /\b(?:test of|tests of|testing) (?:two |the )?proportions?\b|\bproportions? tests?\b/i },
  { call: /permutation_test/i, name: "permutation test", words: /\bpermutation tests?\b|\brandomi[sz]ation tests?\b/i },
];
/**
 * Random draws or simulation settings anywhere in a file: a one-sided test in it may be a power
 * simulation or a check on made-up data. Seeding a generator is not a draw.
 */
const DRAW = "(?:normal|uniform|binomial|poisson|choice|randn|rand|randint|integers|random|shuffle|permutation|standard_normal|exponential|multivariate_normal|beta|gamma)";
const SIMULATED = new RegExp(
  `\\b(?:np\\.random|random|rng|gen|generator)\\.${DRAW}\\s*\\(|\\.rvs\\s*\\(|\\b(?:rnorm|runif|rbinom|rpois|rexp|rt|rgamma|rbeta|rchisq|rlnorm|mvrnorm|rmvnorm|sample|randn|randi|rand|normrnd|binornd|mvnrnd|randperm)\\s*\\(|\\b(?:n_?sims?|nsim|n_?iter(?:ations)?|n_?reps?)\\b|\\breplicate\\s*\\(`,
  "i",
);
const POWER_CALL = /\b(?:pwr\.[\w.]+|power\.[\w.]+|\w*_power|sampsizepwr|power_\w+)\s*\(/i;
/** One-sided tests as SciPy, pingouin, statsmodels, R and MATLAB write them. */
const ONE_SIDED_CODE = /\balternative\s*=\s*["'](?:greater|less|larger|smaller|g|l)["']|\bTail\s*=\s*["'](?:right|left)["']|["']tail["']\s*,\s*["']?(?:right|left|1|-1)\b|\btails?\s*=\s*(?:1\b|["']one[-_ ]?(?:sided|tailed)["'])/i;

/** A number 1 to 5 followed by SD or standard deviations. */
const SD_TEXT = /(?<![\d.])([1-5](?:\.\d{1,2})?)\s*(?:SDs?\b|S\.D\.|standard deviations?\b)/gi;
const EXCLUSION = /\bexclu|\boutliers?\b|\bremov|\btrimm|\bdiscard|\bwinsori/i;
/** Cutoff wording right before the number: "more than 2.5 SD", "beyond ±3 SD"; not "±1 SD of anxiety" or "scored 2 SD below". */
const CUTOFF_BEFORE = /(?:(?:more|greater|larger) than|beyond|exceed(?:s|ed|ing)?|outside(?: of)?|in excess of|>|≥)\s*(?:±|\+\/-)?\s*$/i;
const NEGATED = /\b(?:not|no|never|without)\b[^.;]{0,40}\b(?:exclu|remov|trimm|discard)/i;
const NUM = "([1-5](?:\\.\\d{1,2})?)";
const END = "(?![\\w.])";
/** A z-score: z, z_rt, d.z, d$zscore, acc_z, d["z_acc"], zscore(x), scale(x); not zeta or zone. */
const Z_EXPR = "(?:(?:\\w+[.$])*(?:z(?:_\\w*|s?cores?)?|[a-z]\\w+_z)\\b|\\w+\\[[\"']z(?:_\\w*)?[\"']\\]|[\\w.]*(?:zscore|scale)\\([^()\\n]{0,80}\\))";
/** k applied to an SD or a z-score: k * sd, sd(x) * k, abs(z) > k, abs(zscore(x)) > k, abs(scale(x)) < k. */
const SD_CODE = [
  new RegExp(`(?<![\\w.])${NUM}\\s*\\*\\s*(?:\\w+(?:\\[["']\\w+["']\\])?[.$])*(?:sd|std|stdev)\\b(?!\\.)`, "i"),
  new RegExp(`\\b(?:sd|std|stdev)\\b(?:\\([^()\\n]{0,60}\\))?\\s*\\*\\s*${NUM}${END}`, "i"),
  new RegExp(`\\babs\\(\\s*${Z_EXPR}\\s*\\)\\s*[<>]=?\\s*${NUM}${END}`, "i"),
];
/** Two- and one-sided critical values of the normal distribution: a z compared with one selects significant results. */
const CRITICAL = new Set([1.645, 1.65, 1.96, 2.326, 2.33, 2.576, 2.58]);
/** Lines that draw or describe rather than exclude. */
const NOT_EXCLUSION_CODE = /errorbar|yerr|fill_between|ribbon|geom_|ylim|xlim|\bplot|\bci\b|conf|interval/i;
/** A line that removes data: indexing, a subset or filter call, or a name about outliers or exclusion. */
const EXCLUDING_CODE = /outlier|exclu|\bdrop|\btrim|filter|subset|\bkeep|remov|clean|\[/i;
/** A cutoff compared with a z-score, abs(z) <= cutoff: its name then counts when it is given a number. */
const Z_AGAINST_NAME = new RegExp(`\\babs\\(\\s*${Z_EXPR}\\s*\\)\\s*[<>]=?\\s*([A-Za-z_]\\w{0,30})\\b`, "i");
/**
 * The words naming what a cutoff line applies to: z_acc, d.z_rt_log, zscore(d$accuracy),
 * scale(df["rt"]), 3 * sd(d$acc), d.rt.std() * 3. Generic words (data, values, mean, log) are
 * dropped; none left means the line names no measure.
 */
function measureWords(match: string, line: string): string[] {
  let subject = /\bz_(\w+)/i.exec(match)?.[1] ?? /\b(\w+?)_z\b/i.exec(match)?.[1] ?? "";
  if (!subject) {
    const call = /\b(?:zscore|scale|sd|std|stdev|nanstd)\s*\(/i.exec(line);
    if (call) {
      let depth = 0;
      for (let i = call.index + call[0].length; i < line.length; i++) {
        const c = line[i]!;
        if (c === "(" || c === "[") depth++;
        else if ((c === ")" || c === "]") && depth) depth--;
        else if ((c === ")" || c === ",") && !depth) break;
        subject += c;
      }
      if (!subject.trim()) subject = /([\w.$[\]'"]+)\.(?:std|sd)\(\s*\)/i.exec(line)?.[1] ?? "";
    } else subject = /([\w.$[\]'"]+)[.$](?:std|sd|stdev)\b/i.exec(match)?.[1] ?? "";
  }
  return subject
    .toLowerCase()
    .split(/[^a-z0-9]+|_/)
    .filter((w) => /^[a-z]/.test(w) && w.length >= 2 && !GENERIC_WORDS.has(w));
}
const GENERIC_WORDS = new Set(
  "df dat data values vals value var vec col loc iloc np pd stats scipy mean avg log ln ms sec raw clean all trial trials resid resids residual residuals res score scores zscore zscores dv the by group grp cond condition subj subject participant id correct".split(" "),
);
const RT_WORD = /^(?:(?:log)?rts?|latenc\w*|reaction|response|resp|times?|duration|speed)$/;
const ACC_WORD = /^(?:acc|accs|accuracy|pc|propcorrect|errors?|err)$/;
const RT_TEXT = /\bRTs?\b|\b(?:reaction|response) times?\b|\blatenc|\bresponses\b/i;
const ACC_TEXT = /\baccura|\bproportion correct\b|\berror rates?\b/i;
/** What a sentence excludes when it names no measure: trials or data points, which an RT cutoff removes. */
const ANY_SUBJECT = /\b(?:trials?|observations?|data points?|outliers?|values?)\b/i;

/** Whether the paper's sentence (its quoted words, not the section heading) names the measure. */
function namesMeasure(cite: string, words: string[]): boolean {
  const sentence = /“([\s\S]*)”\s*$/.exec(cite)?.[1] ?? cite;
  if (words.some((w) => ACC_WORD.test(w))) return ACC_TEXT.test(sentence);
  if (words.some((w) => RT_WORD.test(w))) return RT_TEXT.test(sentence) || (ANY_SUBJECT.test(sentence) && !ACC_TEXT.test(sentence));
  return words.some((w) => new RegExp(w.length >= 5 ? `\\b${w.slice(0, 5)}` : `\\b${w}\\b`, "i").test(sentence));
}

/** A whole-line comment in Python, R, Stata, SPSS, SAS, MATLAB, Julia or Stan. */
const COMMENT = /^\s*(?:#|\/\/|%|\*|\/\*)/;

const MATLAB = /\.m$/i;

/** The line without a trailing comment outside quotes: # or //; in a .m file also % and the text
 *  after a ... continuation. There a ' right after a name, a number, a closing bracket or another '
 *  is a transpose and not a quote, '' inside a char array is a quote, and \ escapes nothing. */
function stripComment(text: string, matlab: boolean, slashComments: boolean): { code: string; bare: string } {
  let quote = "";
  let fString = false;
  let braces = 0;
  let bare = "";
  const escaped = (i: number) => {
    let n = 0;
    while (text[i - 1 - n] === "\\") n++;
    return n % 2 === 1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      // Inside a Python f-string's braces is code: f"{ttest_ind(a, b, alternative='greater')}".
      // "{{" is a literal brace; quotes inside braces do not close the string.
      if (fString && c === "{") {
        if (braces || text[i + 1] !== "{") {
          braces++;
          bare += c;
        } else {
          bare += "  ";
          i++;
        }
        continue;
      }
      if (braces) {
        if (c === "}") braces--;
        bare += c;
        continue;
      }
      if (c !== quote || (escaped(i) && !matlab)) {
        bare += " ";
        continue;
      }
      if (matlab && text[i + 1] === quote) {
        bare += "  ";
        i++;
        continue;
      }
      quote = "";
    } else if (c === '"' || (c === "'" && !(matlab && /[\w)\]}.']/.test(text[i - 1] ?? "")))) {
      quote = c;
      fString = !matlab && /(?:^|[^\w])(?:[fF][rR]?|[rR][fF])$/.test(text.slice(Math.max(0, i - 3), i));
      braces = 0;
    } else if (c === "#" || (slashComments && c === "/" && text[i + 1] === "/") || (matlab && (c === "%" || text.startsWith("...", i)))) return { code: text.slice(0, i), bare };
    bare += c;
  }
  return { code: text, bare };
}

/** Code lines, without comment lines or Python docstrings, whose words are prose. */
function codeLines(paper: PaperDocument): Line[] {
  const out: Line[] = [];
  for (const file of paper.code ?? []) {
    const matlab = MATLAB.test(file.path) || /^(?:matlab|octave)$/i.test(file.language ?? "");
    // In Python, R and Julia // is an operator (floor division), not a comment.
    const slashComments = !/\.(?:py|ipynb|r|jl)$/i.test(file.path) && !/^(?:python|r|julia)$/i.test(file.language ?? "");
    let docstring = false;
    let block = 0;
    file.content.split("\n").forEach((text, i) => {
      // MATLAB and Octave block comments, which nest: %{ … %} or #{ … #}, each marker alone on its line.
      if (matlab && /^\s*[%#]\{\s*$/.test(text)) block++;
      if (block) {
        if (/^\s*[%#]\}\s*$/.test(text)) block--;
        return;
      }
      if (COMMENT.test(text) && !docstring) return;
      const { read, open } = !matlab && (docstring || /"""|'''/.test(text)) ? blankTripleQuoted(text, docstring) : { read: text, open: false };
      docstring = open;
      if (!read.trim()) return;
      out.push({ path: file.path, line: i + 1, ...stripComment(read, matlab, slashComments), text: text.trim().slice(0, 160) });
    });
  }
  return out;
}

/**
 * The line with its triple-quoted strings (Python, Julia) blanked, and whether one is still open at
 * its end. Code before a docstring opens or after one closes stays: `res = ttest_ind(a, b)  """note"""`
 * is a call. Ordinary strings and a trailing # comment are passed over, so `"'''"` or `# """` opens nothing.
 */
function blankTripleQuoted(text: string, inString: boolean): { read: string; open: boolean } {
  let read = "";
  let quote = inString ? "any" : "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    const t = text.slice(i, i + 3);
    const triple = t === '"""' || t === "'''";
    if (quote.length !== 1 && quote) {
      if (triple && (quote === "any" || quote === t)) {
        quote = "";
        read += "   ";
        i += 2;
      } else read += " ";
    } else if (quote) {
      read += c;
      if (c === "\\" && i + 1 < text.length) read += text[++i];
      else if (c === quote) quote = "";
    } else if (triple) {
      quote = t;
      read += "   ";
      i += 2;
    } else if (c === '"' || c === "'") {
      quote = c;
      read += c;
    } else if (c === "#") {
      read += text.slice(i);
      break;
    } else read += c;
  }
  return { read, open: quote.length === 3 };
}

/** Where each call `re` finds starts and where its parentheses close (the line's end if they do not). */
function callSpans(bare: string, re: RegExp): [number, number][] {
  const close = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < bare.length; i++) {
    if (bare[i] === "(") open.push(i);
    else if (bare[i] === ")" && open.length) close.set(open.pop()!, i);
  }
  return [...bare.matchAll(new RegExp(re.source, `${re.flags.replace("g", "")}g`))].map((m) => [m.index, close.get(m.index + m[0].length - 1) ?? bare.length]);
}

const codeCite = (l: Line) => `${l.path} line ${l.line}: ${l.text}`;
const same = (a: string, b: string) => Number(a) === Number(b);
const SKIP_SECTION = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:references|bibliography)$/i;
/** Sections that describe other studies or the literature, not this paper's analysis. */
const NOT_OWN_ANALYSIS = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:abstract|introduction|background|related work|literature review|discussion|general discussion)\b/i;

/** The paper's first stretch (references aside) that `re` finds and `ok` accepts, cited as "Heading: “sentence”". */
function sentence(paper: PaperDocument, re: RegExp, ok: (s: string) => boolean, skip = SKIP_SECTION): { words: string; cite: string } | null {
  const g = new RegExp(re.source, `${re.flags.replace("g", "")}g`);
  for (const s of paper.sections) {
    if (SKIP_SECTION.test(s.heading.trim()) || skip.test(s.heading.trim())) continue;
    for (const m of s.text.matchAll(g)) if (ok(m[0])) return { words: m[0].trim(), cite: `${s.heading}: “${sentenceAround(s.text, m.index, m[0].length, 200)}”` };
  }
  return null;
}

export function codeFindings(paper: PaperDocument, mention: Mention): CodeFinding[] {
  if (!paper.code?.length) return [];
  const lines = codeLines(paper);
  const out: CodeFinding[] = [];
  const read = (hs: Line[]) => hs.map((h) => ({ path: h.path, line: h.line }));

  // The one-sided option is matched on the line as written (its value is quoted), but it must start
  // outside a string, so "alternative='greater'" in a label is not an argument.
  // An option inside a power or sample-size call's parentheses is that call's, so one line can hold
  // a power call and a test; a test name that starts a power call (ttest_power) is not a test.
  const optionInCode = (l: Line) => {
    const power = callSpans(l.bare, POWER_CALL);
    return [...l.code.matchAll(new RegExp(ONE_SIDED_CODE.source, "gi"))].some((m) => l.bare[m.index] !== " " && !power.some(([a, b]) => m.index > a && m.index < b));
  };
  const testCall = (l: Line) => {
    const power = callSpans(l.bare, POWER_CALL).map(([a]) => a);
    return [...l.bare.matchAll(new RegExp(TEST_CALL.source, "gi"))].some((m) => !power.includes(m.index));
  };
  const juliaOneSided = (l: Line) => {
    if (!JULIA_TEST.test(l.bare)) return false;
    const pvalue = callSpans(l.bare, PVALUE_CALL);
    return [...l.bare.matchAll(JULIA_TAIL)].some((m) => pvalue.some(([a, b]) => m.index > a && m.index < b));
  };
  const oneSided = lines.filter((l) => (testCall(l) && optionInCode(l)) || juliaOneSided(l));
  const twoSided = oneSided.length ? sentence(paper, TWO_SIDED_TEXT, (s) => ABOUT_TESTS.test(s), NOT_OWN_ANALYSIS) : null;
  if (twoSided) {
    // Only a call that could give a reported result contradicts the paper: one of a kind the paper
    // reports, and not among random draws (a power simulation or a check on made-up data).
    // This paper's own results: not the references, nor the introduction or discussion, which cite others.
    const reported = paper.sections.filter((s) => !SKIP_SECTION.test(s.heading.trim()) && !NOT_OWN_ANALYSIS.test(s.heading.trim())).map((s) => s.text).join("\n");
    const stats = new Set(findReportedTests(reported).map((t) => t.test));
    // The kind comes from the test calls' own names, not the line: `pretest` is a variable, not a t test.
    const kinds = (l: Line) => {
      const power = callSpans(l.bare, POWER_CALL).map(([a]) => a);
      const names = [...l.bare.matchAll(new RegExp(TEST_CALL.source, "gi")), ...l.bare.matchAll(new RegExp(JULIA_TEST.source, "g"))].filter((m) => !power.includes(m.index)).map((m) => m[0]);
      return TEST_KINDS.filter((k) => names.some((n) => k.call.test(n)));
    };
    const isReported = (l: Line) => kinds(l).some((k) => (k.stat && stats.has(k.stat)) || k.words.test(reported));
    const simulated = (l: Line) => lines.some((o) => o.path === l.path && SIMULATED.test(o.bare));
    const counted = oneSided.filter((l) => isReported(l) && !simulated(l));
    const twoWords = /two[- ]?(?:tailed|sided)/i.exec(twoSided.words)![0];
    const oneSidedText = mention(paper, ONE_SIDED_TEXT);
    const h = counted[0] ?? oneSided[0]!;
    const where = counted.length > 1 ? ` (and ${counted.length - 1} more ${counted.length === 2 ? "line" : "lines"})` : "";
    const kind = kinds(h)[0];
    out.push(
      !counted.length
        ? {
            claim_id: CODE_DIRECTION_ID,
            status: "inconclusive",
            rationale: `The paper says its tests were ${twoWords}, and ${h.path} line ${h.line} calls a test one-sided, ${
              simulated(h) ? "in a file that draws random numbers: it may be a power simulation or a check on made-up data" : `but the paper reports no ${kind ? `${kind.name} result` : "result"} that call could give`
            }. Check whether this test gives a result the paper reports.`,
            evidence: [codeCite(h), twoSided.cite],
            reads: read([h]),
          }
        : oneSidedText
          ? {
              claim_id: CODE_DIRECTION_ID,
              status: "inconclusive",
              rationale: `The paper says “${twoWords}” and also “${oneSidedText.words}”, and ${h.path} line ${h.line}${where} calls a test one-sided. Check which tests the paper planned one-sided.`,
              evidence: [codeCite(h), twoSided.cite, oneSidedText.cite],
              reads: read([h]),
            }
          : {
              claim_id: CODE_DIRECTION_ID,
              status: "contradicted",
              rationale: `The paper says its tests were ${twoWords} and reports ${kind?.name ?? "test"} results, but ${h.path} line ${h.line}${where} calls a ${kind?.name ?? "test"} one-sided, which halves p for an effect in the expected direction. Check that this test gives a result the paper reports.`,
              evidence: [codeCite(h), twoSided.cite],
              reads: read([h]),
            },
    );
  }

  const stated = new Map<string, string>();
  for (const s of paper.sections) {
    if (SKIP_SECTION.test(s.heading.trim())) continue;
    let looked = 0;
    for (const m of s.text.matchAll(SD_TEXT)) {
      if (++looked > 40) break;
      if ([...stated.keys()].some((v) => same(v, m[1]!))) continue;
      if (!CUTOFF_BEFORE.test(s.text.slice(Math.max(0, m.index - 30), m.index))) continue;
      // A cheap window first; the sentence only for a number that might qualify.
      if (!EXCLUSION.test(s.text.slice(Math.max(0, m.index - 200), m.index + 200))) continue;
      const said = sentenceAround(s.text, m.index, m[0].length, 200);
      if (EXCLUSION.test(said) && !NEGATED.test(said)) stated.set(m[1]!, `${s.heading}: “${said}”`);
    }
  }
  const named = new Set(lines.flatMap((l) => Z_AGAINST_NAME.exec(l.code)?.[1] ?? []));
  const cutoffs = lines.flatMap((l) => {
    if (NOT_EXCLUSION_CODE.test(l.code)) return [];
    for (const re of SD_CODE) {
      const m = re.exec(l.code);
      if (m) return CRITICAL.has(Number(m[1])) ? [] : [{ ...l, value: m[1]!, measure: measureWords(m[0], l.code) }];
    }
    for (const name of named) {
      const m = new RegExp(`\\b${name}\\s*(?:=(?!=)|<-)\\s*${NUM}${END}`).exec(l.code);
      if (m) return CRITICAL.has(Number(m[1])) ? [] : [{ ...l, value: m[1]!, measure: [] as string[] }];
    }
    return [];
  });
  // Outright only with one cutoff stated and one value in code: with more, which data each
  // applies to needs reading.
  if (stated.size === 1 && cutoffs.length) {
    const [value, cite] = [...stated][0]!;
    const values = [...new Set(cutoffs.map((h) => Number(h.value)))];
    const differ = cutoffs.filter((h) => !same(h.value, value));
    const match = cutoffs.filter((h) => same(h.value, value));
    // A cutoff on a measure the sentence does not name may be another exclusion rule (accuracy
    // beyond 3 SD while the sentence is about RTs beyond 2.5 SD).
    const elsewhere = differ.find((h) => h.measure.length && !namesMeasure(cite, h.measure));
    out.push(
      !differ.length
        ? { claim_id: CODE_CUTOFF_ID, status: "supported", rationale: `The paper states ${value} SD, and ${match[0]!.path} line ${match[0]!.line} uses ${match[0]!.value}.`, evidence: [codeCite(match[0]!), cite], reads: read([match[0]!]) }
        : elsewhere && !match.length
          ? {
              claim_id: CODE_CUTOFF_ID,
              status: "inconclusive",
              rationale: `The paper states ${value} SD, and ${elsewhere.path} line ${elsewhere.line} uses ${elsewhere.value} on a measure named “${elsewhere.measure.join(" ")}”, which the sentence does not name. Check whether it is the same exclusion.`,
              evidence: [codeCite(elsewhere), cite],
              reads: read([elsewhere]),
            }
        : !match.length && values.length === 1 && differ.every((h) => EXCLUDING_CODE.test(h.code))
          ? {
              claim_id: CODE_CUTOFF_ID,
              status: "contradicted",
              rationale: `The paper states ${value} SD, but ${differ[0]!.path} line ${differ[0]!.line} uses ${differ[0]!.value}${differ.length > 1 ? ` (${differ.length} such lines)` : ""}. Check that this line excludes the data the sentence is about.`,
              evidence: [codeCite(differ[0]!), cite],
              reads: read([differ[0]!]),
            }
          : {
              claim_id: CODE_CUTOFF_ID,
              status: "inconclusive",
              rationale: `The paper states ${value} SD, and the code uses ${values.join(" and ")} (${[...differ.slice(0, 1), ...match.slice(0, 1)].map((h) => `${h.path} line ${h.line}`).join(", ")}). Check which data each applies to.`,
              evidence: [...[...differ.slice(0, 1), ...match.slice(0, 1)].map(codeCite), cite],
              reads: read([...differ.slice(0, 1), ...match.slice(0, 1)]),
            },
    );
  }
  return out;
}
