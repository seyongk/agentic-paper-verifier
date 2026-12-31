# Code against Methods on 13 papers: protocol

Written on 2026-12-21, before the runs. Changes after the first run are listed at the end, with the reason.

## Papers

All 13 papers we had collected, none left out: 2025 open-access papers (PLOS ONE, Frontiers in Psychology, Royal Society Open Science) that mention osf.io and an analysis script, and whose OSF project offered an .R, .Rmd, .py or .m file we could download. The list with DOIs and files is kept outside the repository, since what was found in these papers is not cleared for publication. They run in ascending PMCID order. A paper with more than five scripts gets its first five by name, the site's limit.

One of the 13, PMC12208418, was run once before this protocol with a question that named its section. It is run again here with the common question, and only this run counts.

## Run

- Public site, free model `nvidia/nemotron-3.5-super-vl:free` through OpenRouter, the paper's text pasted and its scripts attached.
- One question, the same for every paper: "Ask the Evidence & Code Verifier one thing: does the attached code do what this paper says was done? List every difference, each with the file, the line number and the paper's sentence."
- One counted run per paper. A run in which a model request failed (network, rate limit, provider error) is repeated once; both are reported. An empty, wrong or late answer (over 9 minutes) counts.
- The free quota is 50 requests a day, so the runs take several days. Neither the site's agent instructions nor this question changes between them.

## Scoring

Each difference in an answer gets one label, after reading the paper and the script:

| Label | Meaning |
| - | - |
| confirmed | The paper says it, the code at that place does something else, and both can be pointed to |
| wrong | The paper does not say it, the code does not do it, or the two agree |
| unclear | The text or the script does not settle it, such as a step that another file may do |

A step the paper describes and the shared files lack is "unclear", not "confirmed": it may have been done elsewhere. A right difference with a wrong line number is confirmed, and the wrong line is counted separately. One of us labels first; a second model, which sees the paper, the script and the claim but not our label, labels again; disagreements are resolved by reading and are counted.

## Reference list

To count misses we fixed a list of 12 differences in 6 of the papers before the runs. Another model proposed candidates, and we kept those where a sentence and a code line contradict each other and checked that both exist. The other 7 papers have none on the list, which does not mean they have none. The list stays private until each finding is cleared for publication; its SHA-256 is

`69c6192c8052cc37de0d6380ba29d7d2ed75370c532f07f5ce2265cd77fc5ff7`

## Reported

Papers run and failed runs; differences named, confirmed, wrong and unclear; how many of the 12 were found; and papers where the agent named nothing. All of it is reported, whatever the result. A difference shows that the text and the shared script disagree, not which is right or that a result would change.

## Changes after the first run

- 2026-12-22: the batch script read its own Stop at the 9-minute limit as a failed request and ran the first two papers a second time. The rules above did not change: each first run had no provider error and counts as a late answer. The two extra runs are reported and not counted. The script now classifies a late answer correctly.
- 2026-12-22: stopped after 2 of the 13 papers. Result of the counted runs: 2 run, 2 late (no answer within 9 minutes), 0 differences named. We stopped because of that result, to change the agent; the other 11 papers were not run. This protocol is closed and its result stands as reported here. The changed agent gets a new protocol, written before its runs, and its headline number comes from papers collected after the change, because we have already read these 13 papers' reference list.
