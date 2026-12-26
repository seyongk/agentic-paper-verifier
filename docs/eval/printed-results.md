# Printed results the keyless check can recompute

The protocol was written before the papers were drawn (`fd279ae`); the results are at the end. The site's keyless check recomputes p values from printed test results and ratios. It used to read the text only; now it also reads the tables of papers opened from PubMed Central. This measures, on papers that nobody used to build it:

1. in how many papers it finds something to recompute, in the text and in the tables;
2. how many of those results do not fit;
3. whether it reads a table's numbers as the table prints them.

## Papers

- Source: the Europe PMC search. Open access, in English, journal articles first published from 2026-09-01 to 2026-10-31 that mention "t-test", "ANOVA", "chi-square", "odds ratio" or "hazard ratio". Any journal.
- The order is that of `sha256(randomness:PMCID)`. The randomness is a public random number (drand) of a time after the commit of this file and of the rules. We take the first 300 whose full text PubMed Central gives. No other reason to pass one over, except the 12 papers of the code test, which are still in use.
- The rules were built on 200 other papers, from March to June 2024.

## Counted

The program is the page's own check with every contact declined, [`scripts/eval/printed-results.mjs`](../../scripts/eval/printed-results.mjs). A result is a t, F, r, χ² or z test printed with its p (and its df), or an odds, hazard, risk, rate or prevalence ratio printed with its confidence interval. Percentages and means are not counted. One run checks at most 40 numbers of the text and 80 of the tables; what is left out is counted.

- Papers with a result in the text only, in tables only, in both.
- Results by verdict: they agree, they do not fit, left to the reader.
- Papers with at least one result that does not fit.

## Read by hand

- Every table result that does not fit or is left to the reader is compared with the table in the paper's XML: is it read as printed?
- So are 100 table results drawn at random from all of them, by a reader who sees the table's XML and the line the program made, and not the program's code.

A result that does not fit is not a mistake by itself: the p can come from another test than the one printed. We do not name the papers.

## Results (2026-12-27)

drand round 6762272 (15:33 UTC on 2026-12-26, after the push of the rules). The search listed 53,226 papers; the first 300 all had a full text, and 238 of them have tables. The rules are those of `fd279ae`.

| | Text | Tables | Both together |
| - | - | - | - |
| Results found | 781 | 1,227 | 2,008 |
| Recomputed (the rest is over the limit of one run) | 746 | 1,176 | 1,922 |
| They agree | 725 | 1,150 | 1,875 |
| They do not fit | 7 | 8 | 15 |
| Left to the reader | 14 | 18 | 32 |
| Papers with a result that does not fit | 4 | 4 | 7 |

116 of the 300 papers have a result to recompute: 60 in the text only, 7 in tables only, 49 in both. Reading the tables adds few papers, but more than doubles the results that are checked.

Read by hand, against the tables of the papers:

- The 8 table results that do not fit are all read as printed.
- Of the 18 table results left to the reader, 13 are read as printed and 5 are not. In four, all in one table, the p of a factor with five levels was given to its first level: the publisher fills the empty p cells of the other levels with a character of no width, so they did not look empty. In one, the interval belongs to the coefficient β, not to the odds ratio printed after it; the check itself said that the interval looks like that of the log ratio.
- Of 100 table results drawn at random, 98 are read as printed. The other two are among those four. The readers were six separate runs of a language model (Claude Opus 5.6) that saw the table's XML, shortened to its cells, spans and notes, and the lines of the program, but not its code.
- One of the 7 text results that do not fit is our mistake: a hazard ratio of 1.43 (1.05–1.95) with p = 0.99 is a one-tailed test whose result went the other way.

Of the 32 left to the reader, 14 are ratios off the center of their interval, 13 are results whose paper has words about a correction for multiple comparisons, 4 have a p that another kind of test could give, and 1 looks like the interval of a log ratio. In 8 of the 13, from three papers, the sentence the check quotes says that no correction was made, in one of them for some comparisons only.

After this we fixed the three causes of the misread results and of our mistake, each with a test. The same 300 papers then give 1,226 table results, 14 results that do not fit and 28 left to the reader. That is not a measurement, since we had seen the papers. Where a paper says that it made no correction, the check still leaves the result to the reader, since such a sentence can cover only some of the results, but it now says that a correction does not explain the difference if it covers this one.

What this does not say: how many results the check misses. Most tables print results without a df, without a p, or in columns that leave open which p belongs to which test, and the check leaves those alone.
