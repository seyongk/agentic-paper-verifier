# A recorded live run on a published paper

The page can replay one real model run for visitors without a key. This file says how that run is made. It is committed before the first run.

- Paper: PMC12208418 (doi:10.1371/journal.pone.0326750, CC BY 4.0), as text from PubMed Central without tables, figures and references. Script: the authors' `S3.R`, the same file as the journal's S1 File, unchanged.
- The agents were developed on this paper, among 7. So the runs show what an answer looks like, not how often one is right; that is measured on 12 other papers in [code-vs-methods-v2.md](code-vs-methods-v2.md).
- Site: the public site, as deployed from the first commit that holds this file.
- Model: `nvidia/nemotron-3.5-super-vl:free` through OpenRouter, with the page's own settings.
- Question: "Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence."
- Three runs, one after the other, in a new browser context each. No other run is made with this version of the site.
- The first run that ends with an answer within 180 seconds, as in that test, is the one replayed, whatever it says. We report all three: seconds, the listed findings, and for each finding whether we agree after reading the script and the paper.
- The replay stores the model's replies word for word (the text and tool calls; its hidden reasoning is left out), the time each took, and a hash of the request each one answered. The page gives a stored reply only when its own request has the same hash, the date aside. Everything else, such as checking quotations, joining the two readings and the report, runs again in the visitor's browser.

On 2026-12-29, before the replay was published, one rule was relaxed. The lead agent's instructions had grown since the run (a second opinion from another team's site, retracted references), so its one reply, which hands the question to the two readers unchanged, no longer had the same hash. That step is now played whenever the lead gets this question on this paper. The two readers' prompts are the same as in the run, and their replies, which hold all the findings, are still given only to the very requests they answered.

## Result

Made on 2026-12-26 between 05:10 and 05:14 UTC on the site as deployed from commit `2250d1b`. The rule above stands as it was committed before. All three runs ended within 180 seconds, so the first is the one replayed.

| Run | Seconds | Model requests | Listed as differences | Steps in the code that the paper does not describe | Described steps not in the code | Less certain |
| - | - | - | - | - | - | - |
| 1 (replayed) | 43 | 3 | 2 | 0 | 3 | 0 |
| 2 | 93 | 3 | 5 | 0 | 3 | 0 |
| 3 | 55 | 3 | 2 | 1 | 4 | 1 |

One of us, an AI session that also works on this project, read the script and the paper for each finding.

| Finding | Runs | Do we agree? |
| - | - | - |
| Line 28 plots `log(Ns)`, the natural logarithm; the paper says base 10 | 1, 2, 3 | Yes |
| Line 64 runs `pairwise.t.test`; the paper says a pairwise Wilcoxon test | 1, 2, 3 | Yes |
| Line 76 runs `pairwise.t.test` on the three institutions of Baghdad; the paper says a pairwise Wilcoxon test | 2; run 3 calls it a step the paper does not describe | Yes, as run 2 puts it |
| Lines 72-73 test the institutions of Baghdad with `aov`; the paper's Methods name the Kruskal-Wallis test | 2 | In part: the Results section speaks of an "analysis of variance" |
| Lines 80-81 run `aov` on the cities "rather than" the Kruskal-Wallis test | 2 | No: line 59 runs the Kruskal-Wallis test on the cities as well |
| Line 80 tests all cities together, while the Results compare Baghdad and ThiQar with the rest | 3, as less certain | In part |
| Not in the script: the download of the sequences from NCBI, counting the "N" characters | 1, 2, 3 | Yes; the script starts from two CSV files |
| Not in the script: the version of R | 1, 3 | Yes, though no script has to state it |
| Not in the script: assigning variants with pangolin | 2, 3 | Yes |

The runs went through a browser under our control that hands each model reply over in one piece, so the page's limit of 60 seconds on a model's thinking did not apply ([the mistake](one-prompt.md) was found later). In the replayed run both readers began to answer within 33 seconds, so the limit would have changed nothing. In run 2 it may have.

A difference does not say which side is right, nor that a result would change. The published analysis may have used another version of the script.
