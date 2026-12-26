# Code against Methods, version 2: protocol

Written on 2026-12-26, before the papers were drawn and before any counted run. [Version 1](code-vs-methods.md) is closed: 2 of 2 counted runs gave no answer within 9 minutes, and we knew that result when we changed the system and wrote this. Anything that changes after the first counted run goes into the last section, with the reason.

## What changed since version 1

The comparison no longer goes through the claim checks. The lead passes the question on, two readers work at the same time (one from the code to the paper, one from the paper to the code), and program code numbers the lines and sentences, checks every quotation against the files, joins the two readings and prints the answer. See "Code compared with the paper" in [ARCHITECTURE.md](../ARCHITECTURE.md).

It was developed on 7 papers with planted differences: 2 papers of version 1, the published PMC12208418, and 4 papers drawn with the script below. Those 7 count for nothing here.

## Frozen system

The site deployed from commit `4133445dac28`. These parts stay as they are until every counted run is scored; `git rev-parse 4133445dac28:<path>` prints the hashes.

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

## Changes after the first run

None so far.
