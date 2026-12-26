# Printed results the keyless check can recompute: protocol

Written before the papers were drawn. The site's keyless check recomputes p values from printed test results and ratios. It used to read the text only; now it also reads the tables of papers opened from PubMed Central. This measures, on papers that nobody used to build it:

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
