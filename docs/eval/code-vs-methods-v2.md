# Code against Methods, version 2: protocol

Written on 2026-12-26, before the papers were drawn and before any counted run. [Version 1](code-vs-methods.md) is closed: 2 of 2 counted runs gave no answer within 9 minutes, and we knew that result when we changed the system and wrote this. Anything that changes after the first counted run goes into the last section, with the reason.

## What changed since version 1

The comparison no longer goes through the claim checks. The lead passes the question on, two readers work at the same time (one from the code to the paper, one from the paper to the code), and program code numbers the lines and sentences, checks every quotation against the files, joins the two readings and prints the answer. See "Code compared with the paper" in [ARCHITECTURE.md](../ARCHITECTURE.md).

It was developed on 7 papers with planted differences: 2 papers of version 1, the published PMC12208418, and 4 papers drawn with the script below. Those 7 count for nothing here.

## Frozen system

The site deployed from commit `5f6e74fcbc87`. These parts stay as they are until every counted run is scored; `git rev-parse 5f6e74fcbc87:<path>` prints the hashes.

| Path | Git tree or blob |
| - | - |
| `packages/core/src` | `687621c6daef69a7c7b7fad6fd27363bb31b7e3a` |
| `apps/web/public/paper_verifier.network.json` | `8a2fa003f5cd3f6216c2c823996e4629e6b40c12` |
| `scripts/eval` | `5bef72f4363ff13bb9417e3d5e1eb16c18c0a4d8` |

Model: `nvidia/nemotron-3.5-super-vl:free` through OpenRouter, with the settings the network file gives. The provider can change the model behind that name without notice, so the run dates are reported.

## Papers

12 papers, drawn by [`scripts/eval/draw-papers.mjs`](../../scripts/eval/draw-papers.mjs):

- Europe PMC, open access under CC BY, in English, first published from 2026-10-16 to 2026-12-15 (after the date in the model's version name), mentioning osf.io and an analysis script; no reviews, meta-analyses or study protocols.
- Order: by the hash of the PMCID with the public random value of the drand beacon at `2026-12-26T00:30:00Z`, which nobody could know when this was committed.
- Going down that list, a paper is taken when its body is 20 to 90 KB, its OSF project is public and holds 1 to 5 scripts (R, R Markdown, Quarto, Python, Jupyter or MATLAB) of 2 to 60 KB, and no paper already taken shares the project or the last author. At most 9 of the 12 may be R only. Papers we had seen before are excluded by a list of hashes.
- A paper is also passed over when fewer than 6 places can be found where the paper and the code clearly say the same (next section). That is decided before any run. Every paper passed over is counted, with the reason.

## Planted differences and controls

Real papers have no answer key, so we plant one. An AI session that has not seen the system's prompts or code does this for each paper:

1. It lists places where a sentence of the paper and a line of the code state the same step.
2. A model of another developer checks each place without knowing what it is for.
3. The first 6 places it confirms, in the order of a hash with the same random value, are used. The first 3 get a small change in the code, so that it contradicts the paper. The other 3 stay as they are and are the controls.
4. The checking model confirms that each changed line now contradicts its sentence, that the script still reads as valid code and that nothing else gives the change away. A place that fails is replaced by the next one.

Kinds of change: a cut-off or other number; an exclusion added or removed; a transformation; the test or the model family; a term of a model; the correction for multiple tests or the direction of a test; a recoding; a described step taken out; the order of two steps; the unit that is averaged. The last two were never used in development.

The SHA-256 of the answer key is committed before the first run.

## Runs

- The public page, the paper's text pasted and its scripts attached (the changed copy).
- One question for every paper, which names no section, file or line: "Does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence."
- One counted run per paper, in the order of the draw. A run over 180 seconds or 6 model requests, or without a readable answer, counts as a failure that found nothing. It is not repeated.
- The one exception: when the provider refuses the first request or its daily quota is used up, the paper is run again later, and this is reported.
- The free quota is 50 requests a day, so the runs can take two days.
- The harness passes the page's model requests on through Node, since this machine's network drops Chromium's long connections. The requests themselves are the page's.

## Scoring

By program ([`scripts/eval/score.mjs`](../../scripts/eval/score.mjs)):

| Measure | Counted as |
| - | - |
| Finished | An answer within 180 seconds and 6 requests, of 12 |
| Planted differences found | The answer reports a difference on the changed statement and names what was changed, of 36. Those it marks as less certain are counted, and also given apart |
| False alarms on controls | The same on a place where paper and code agree, of 36 |
| Quotations or line numbers that are not in the files | Should be 0 |

By two judges: every other difference the answer states without a doubt. A model of Anthropic and one of OpenAI each see the paper, the unchanged script and the claim, not each other's answer, and say `confirmed`, `false` or `unclear`. A claim is confirmed only when both say so. No person has labelled these; we will say so wherever the number is used.

Rates over planted differences and controls come with a 95% Wilson interval on the effective sample size, because differences in one paper are not independent.

## Reported

All of the above, whatever the result, with version 1 beside it: papers passed over and why, failures, each rate with its interval, and the planted differences by kind. Planted differences are probably easier to find than real ones, so the rate is called "planted differences found" and not recall on real papers.

There is no baseline run, so the result does not show that this network does better than one long prompt to the same model.

A finding about a real paper stays private until the user of this repository clears it for publication.

If the result is poor, it is published as it is, these papers move to development, and a changed system gets a new protocol and new papers.

## Before the first run

Written on 2026-12-26 after the material was ready and before the first counted run.

The draw went through 66 of the 287 papers found and took 12, of which 9 are R only:

| Passed over because | Papers |
| - | - |
| the OSF project holds no script of the asked kind and size, more than 5 of them, or too many files to go through | 27 |
| the text names no OSF project, or one that is not public | 15 |
| the body is not 20 to 90 KB, or cannot be read | 4 |
| we had seen the paper before | 2 |
| fewer than 6 places where paper and code clearly say the same | 6 |

Of those last 6 papers, 2 had scripts that belong to another study, 2 describe their analysis too briefly, and in 2 the checking model confirmed too few places (0 of 11 and 3 of 7). A second reader went through each of the 6 before it was given up.

- Fresh sessions of Claude Opus 5.6 listed the places and wrote the changes; GPT-6.3 Astra checked both. The system was also written with Claude, in another session that saw only counts, kinds and these reasons.
- 18 places were replaced by the next one: 11 allowed no change of the asked kind, in 6 something else in the script gave the change away, and 1 change did not clearly contradict its sentence.
- Planted: 8 cut-offs or other numbers, 7 model terms, 5 exclusions added, 1 removed, 5 averaging units, 3 steps taken out, 3 recodings, 2 corrections for multiple tests, 2 orders of steps. 36 in all, and 36 controls.
- The scripts of one paper add up to 120 KB. The page takes 100 KB in all and leaves the third file out. Two of the 36 planted changes are in that file. They stay in the count as not found, so at most 34 can be found.
- The interval: with the rate of each paper r, `se = sd(r) / sqrt(12)`, `deff = max(1, se² / (p(1-p)/n))`, then Wilson on `n / deff` with the t quantile for 11 degrees of freedom. For finished runs, the ordinary Wilson interval.

SHA-256 of the answer key (72 lines, kept private because it quotes the papers): `3363b6117a2f067b3a8062123419fa3c4a38f0f739797ddaded6c7f5807b5e3c`

## Result

All 12 counted runs were made on 2026-12-26 between 13:11 and 13:28 KST, one a paper, none repeated. In brackets the 95% interval.

| Measure | Version 2 | Version 1 |
| - | - | - |
| Finished | 12 of 12 (76-100%), in 40 to 112 seconds, median 76, with 3 or 4 model requests | 0 of 2 within 9 minutes |
| Planted differences found | 26 of 36, 72% (53-86%) | none planted |
| of these, stated without a doubt | 23 of 36, 64% (44-80%) | |
| False alarms where paper and code agree | 6 of 36, 17% (7-35%) | not measured |
| Quotations or line numbers that are not in the files | 0 | none given |
| Other claims that a step differs or is missing from the paper, stated without a doubt, that both judges confirm | 17 of 30, 57% (31-79%) | none given |

The two versions ran on different papers under different limits, so only the first line compares them.

By kind of planted change:

| Kind | Found | Planted |
| - | - | - |
| cut-off or other number | 6 | 8 |
| term of a model | 5 | 7 |
| exclusion added or removed | 6 | 6 |
| averaging unit | 4 | 5 |
| recoding | 2 | 3 |
| described step taken out | 1 | 3 |
| correction for multiple tests | 1 | 2 |
| order of steps | 1 | 2 |

No transformation, no test or model family and no direction of a test was planted, so the result says nothing about those kinds.

How to read the table:

- In 2 of the 12 finished runs one of the two readings stopped at the model's output limit. The page said so, and that differences further down may be missing.
- The 0 is a check of the program, which copies every line and sentence it prints from the files. The model itself misquoted: about a quarter of the 134 findings in the answers are marked as uncertain because its quotation was not in the cited line or sentence.
- The 30 other claims are not all an answer contains. The answers also list 36 steps that the paper describes and the attached code lacks, with the remark that these may have been done elsewhere, and 18 other claims marked as less certain. Nobody has judged those. An answer has 3 to 14 numbered points, median 8.

What the numbers do not say:

- They come from planted changes, which are probably easier to find than real differences.
- They hold for papers that describe their analysis clearly. Of the 18 papers that met the other rules, 6 were left out because fewer than 6 steps could be matched, and changes were planted only on sentences that name a number, method, variable, direction or order.
- They do not show that this network does better than one prompt to the same model. A [comparison on the next day](one-prompt.md#result) found no clear difference, and a [second run of the network](one-prompt.md#the-network-again-with-the-limit-result), with the limit on thinking, found none either.
- Each paper was run once, so the intervals do not show how much a second run would differ.
- No person labelled anything. Claude Opus 5.6 wrote the places and changes, and GPT-6.3 Astra alone checked them. GPT-6.3 Astra and Claude Opus 5.5 then judged the other claims (22 and 18 of 30 confirmed). No judge is independent of the preparation, and they can share a mistake.
- The system, the checking model and the judges all read the text without its tables, figures, footnotes and supplements. Of the 30 other claims, 9 say that the paper does not mention a step; it may stand in one of those parts.
- 5 of the 12 papers had a preprint, which the model may have seen. On those it found 13 of 15 planted differences, on the other 7 papers 13 of 21. The planted changes are new in both groups, and the groups are too small to say why they differ.
- Of the claims judged, about 4 of 10 were not confirmed by both. An answer is a list of places to look at, not a verdict.

The papers, in the order of the draw: PMC13806487, PMC13714391, PMC13775641, PMC13873938, PMC13852133, PMC13736375, PMC13875326, PMC13752550, PMC13781705, PMC13743641, PMC13639374, PMC13809259. What the answers said about them stays private until it is cleared.

## Changes after the first run

The public site has moved on since this test: after commit `5f6e74fcbc87` the program part was corrected for thousands in a description and SPSS comments. Scoring the stored answers of the 12 runs again with that program gives the same totals. The agents, their instructions and the model settings are unchanged. What follows is about the test itself.

The system, the material, the key and the scoring program did not change. Two audits by fresh AI sessions, one that recomputed every number from the raw files and one that compared what we did with the protocol, confirmed the numbers above and found the following. The sections above "Result" stand as they were committed before the first run.

Where we departed from the protocol, all of it before the first run:

- **Places that could not be changed became controls.** The protocol did not say what happens to them. We kept them as agreeing places and changed a later place instead. So 15 of the 36 controls are places where planting had failed, and 11 of the 36 planted changes are not among the first three of their paper. The program flagged 3 of those 15 controls and 3 of the other 21.
- **Papers that fell short got a second try.** Their places were listed again and, where there were enough, checked again. Six still fell short. A seventh, PMC13875326, went from 5 confirmed places to 6 and was kept; one of its planted changes is on a place that only the second list has. Without this paper the result is 24 of 33 found and 6 of 33 false alarms.
- **One paper was passed over because the OSF server answered with an error,** and it was not tried again. It is among the 27 in the first row of the table of papers passed over.
- **The judges did not see every other difference.** The protocol says so, but the scoring program hands on only differences and steps missing from the paper, not steps missing from the code (the 36 above).

Found on 2026-12-27, after the result was published:

- **The page's limit on thinking did not apply in these runs.** The network file lets a reader think for 60 seconds and then asks again without thinking. Our harness gave each reply to the page in one piece after the model had finished, so the page's clock started only when the thinking was over. About 10 of the 24 readings thought for longer than 60 seconds, by their tokens; one used its whole output limit on it. A visitor's page gets the reply as it arrives, and there the limit applies. So the counts and times above are those of the page without this limit. [The network runs again with it](one-prompt.md#the-network-again-with-the-limit-protocol).

What the scoring counts:

- A planted change took 1 to 5 edited lines, 103 in all. It also counts as found when the answer points to another of these lines, or to a further line that the key named before the runs: 147 such lines for the 36 changes, 24 for the 36 controls. Counting only the main changed line, 24 of 36 are found.
- The program counts 28 of 36. Two of them we had written off before the runs, because their main line is in the file the page leaves out; the same change was also made in the attached files, which we had missed. We keep to the committed rule and count both as not found: 26.
- As a check on the program, the two judge models read each answer and said for all 72 places whether it reports a difference there. They did not know the program's counts, but their question showed which places had been changed. On the planted changes both agree with the program except for one of the two written off, where they differ; read this way, 27 of 36 are reported. On the 36 agreeing places both see 3 false alarms: 2 of the program's 6, and 1 that it missed. The table has the program's counts.
- For 4 of the 11 places that allowed no change, only the number was stored and not the reason.

## A person's reading of the 30 other claims: planned, not done

Committed on 2026-12-26; as far as we know, no person had read these claims by then. `scripts/eval/claims-sheet.mjs` writes all 30 on one page, with the paper's text and the authors' unchanged scripts beside each, and with the definitions the judges had. The judges' answers are not on the page.

- Who: the entrant, who is not independent of this project. We will say so with the number.
- What is read: the text and the scripts for every claim, and before any claim is confirmed also the tables, figures, notes and supplements of the published paper. The judges did not see those, so the two counts do not rest on the same evidence.
- What is reported: how many of the 21 "differs" and of the 9 "not in the paper" are confirmed, false and unclear, whatever they are, beside the 17 of 30 that both judges confirm. A claim that is not answered counts as not confirmed.
- What stays private until it is cleared: which paper a claim is about.
