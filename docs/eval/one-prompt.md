# One plain prompt against the agent network

The protocol was written on 2026-12-26, before any run counted here; the [result](#result) of 2026-12-27 and the [second run of the network](#the-network-again-with-the-limit-result) of 2026-12-29 are at the end. [Version 2](code-vs-methods-v2.md) measured the network on 12 papers and had nothing to compare it with. This adds a comparison: the same model name, given one plain prompt.

## The two sides

| | Agent network | One prompt |
| - | - | - |
| Measured on | 2026-12-26, through the public page | 2026-12-27, through `scripts/eval/bench.mjs`, which uses the page's runtime and router code |
| Prompt | two readers with detailed instructions, one from the code to the paper, one from the paper to the code | [`one-prompt.txt`](one-prompt.txt) |
| Text the model gets | the paper's sentences and the code lines, numbered and with marks on lines that probably decide something; no introduction and discussion | the same text, character for character (checked against the stored requests of all 12 papers) |
| Output limit | 7,000 tokens for each reader | 14,000 tokens |
| Thinking | effort medium; asked again without it when it takes more than 60 seconds | the same |
| Model | `nvidia/nemotron-3.5-super-vl:free` through OpenRouter | the same name; the provider can change the model behind it from one day to the next |
| After the model | a program checks the quotations and joins the two readings | the same program, with one reading |

The one prompt gets our numbered text and our checking program, which a person who pastes a paper and its scripts into a chat does not have. So this compares two set-ups, each on its day. It does not compare the site with a chat.

## Runs

- The 12 papers of version 2, with the same planted changes and controls, in the order of the draw.
- One run for each paper, after the free quota is renewed at 09:00 KST:

```bash
node scripts/eval/bench.mjs --reader code_reader --prompt-file docs/eval/one-prompt.txt \
  --ask "Now write the list." --max-tokens 14000 --max-seconds 180 --max-requests 6 --out DIR PAPER_DIR...
```

- A run that the runtime stops at 180 seconds or 6 model requests, or that ends without readable rows, counts as one that found nothing. It is not repeated.
- The one exception: when the provider answers with an error before any token is written, the paper is run again, and this is reported.
- A first wording of the prompt was tried on two development papers. After a review of this protocol it got the verdict NOT_IN_CODE and the meaning of the marks, and was tried once more on one of them, only to see that the program reads its lines. From here on it stays as it is.

## Counted

[`score.mjs`](../../scripts/eval/score.mjs) scores the stored answers of both sides, in the same commit, on the 36 planted changes and the 36 places where paper and code agree. [`compare-sides.mjs`](../../scripts/eval/compare-sides.mjs) sets them side by side:

- planted changes found: an automatic match. A finding DIFFERENT or NOT_IN_PAPER on the changed statement counts when its quotations or its description name what was changed, also when the finding is about something else on that statement or when the joined answer kept another reading's quotation. For a step taken out, a finding NOT_IN_CODE on its sentence counts. Those with no doubt from the checking program are also given apart;
- flags on agreeing places: the same match on a control. Version 2 found that two judge models agree with only some of these flags;
- other differences without a doubt: all other findings DIFFERENT and NOT_IN_PAPER, small ones included. Nobody has judged them for the one prompt.

For the network these counts are 28, 24, 6 and 30. Version 2 reports 26 and 23 for the first two, because it counts two changes as not found that had been written off before its runs. That correction is not made here, for either side.

Also given: the planted changes and flags that only one side has, and from `score.mjs` the requests, the output tokens and the longest time of a paper (of the slower reader). A request without reported usage adds nothing to the tokens, so they are a lower limit.

Each of the four differences gets a 95% interval from resampling the 12 papers, both answers of a paper together. When the interval includes zero we say that this test shows no clear difference, which is not the same as saying that the two do equally well.

## What we will publish

The table, whatever it shows, here and on the page that reports version 2.

## Each reader alone

Counted after the version 2 runs from the stored readings, without a new request. This was not planned and only describes these 12 papers:

| | Planted changes found, of 36 | Without a doubt | Flags on agreeing places, of 36 | Other differences without a doubt |
| - | - | - | - | - |
| From the code to the paper | 25 | 17 | 5 | 17 |
| From the paper to the code | 24 | 22 | 2 | 18 |
| Both, joined | 28 | 24 | 6 | 30 |

Joined, the two readings find 3 or 4 more planted changes than either one alone, and they also flag more agreeing places than the reading from the paper to the code.

## Result

All 12 papers were run on 2026-12-27 between 09:01 and 09:13 KST, one run each. None was repeated, none reached the limit of 180 seconds or 6 requests, and every run ended with readable rows. Both sides were scored with the code of commit `afe919f`.

| | One prompt | Agent network | Network minus one prompt | 95% interval |
| - | - | - | - | - |
| Planted changes found, of 36 | 30 | 28 | -2 | -6 to 2 |
| of these, without a doubt | 21 | 24 | 3 | -5 to 11 |
| Flags on agreeing places, of 36 | 6 | 6 | 0 | -6 to 6 |
| Other differences without a doubt | 32 | 30 | -2 | -31 to 20 |
| Model requests for the readings | 19 | 25 | | |

A flag on an agreeing place is an automatic match, for both sides. For the network, two judge models saw a false alarm in only 2 of its 6; nobody has judged those of the one prompt.

Both sides found 27 of the planted changes, only the one prompt 3, only the network 1, neither 5. Of the agreeing places both flagged 1, and each side alone 5 others.

This test shows no clear difference on any of the four counts, which is not the same as showing that the two do equally well. It gives no ground to say that two specialised readers find more than one plain prompt.

### The two sides did not have the same limit on thinking

The table at the top says that both sides had to answer after 60 seconds of thinking. That is wrong for the network. While we wrote this result up, we saw readings of 100 seconds in its stored runs. The harness of version 2 (`scripts/eval/page-run.mjs`) waited for the whole reply of the model and then handed it to the page in one piece, so the page's clock started only when the thinking was over. `bench.mjs` passes the reply on as it arrives, so the clock worked for the one prompt: in 7 of the 12 papers the model was stopped after 60 seconds and asked again without thinking.

- A visitor gets the reply as it arrives, so the limit applies to them. Version 2 measured the public page without it.
- When this was written we did not know which way it had moved the counts of version 2; the [second run](#the-network-again-with-the-limit-result) shows no clear difference, though it cannot isolate the limit. On the 7 development papers, with 21 planted changes, the stored readings of the same prompts found 17 without the limit (one run) and 19 and 20 with it (two runs), with 1, 1 and 3 flags on agreeing places.
- The output tokens of the two sides cannot be compared, because a stopped request reports none.
- The times cannot be compared either. The 33 to 93 seconds of the one prompt are those of the reading alone. The 40 to 112 seconds of version 2 run from the question to the finished page.

Also to be read with care:

- The two sides ran a day apart, and the provider can change the model behind the name.
- Both sides got the numbered text and went through the program that checks quotations and line numbers. How either would do without them was not measured.
- Nobody has judged the 32 other differences of the one prompt. For the network, two judge models agreed with 17 of 30.

## The network again, with the limit: protocol

Written on 2026-12-27, before the run. We decided on it after we had seen the result above and the counts of the development papers, so it is a correction of our test and not an independent second one.

- The network's two readers, with the prompts and settings that version 2 froze, on the same 12 papers in the same order, through `bench.mjs`, on 2026-12-28 after 09:00 KST:

```bash
for reader in code_reader methods_reader; do
  node scripts/eval/bench.mjs --reader $reader --max-seconds 180 --max-requests 3 --out DIR PAPER_DIR...
done
```

- One run each. As above, only a run that the provider refuses before any token is repeated, and that is reported. If the free quota ends first, the remaining runs follow on the next day.
- A reader that reaches 180 seconds or 3 requests, or ends without readable rows, adds nothing to its paper. An answer that comes after the stop at 60 seconds of thinking counts like any other.
- The two readers run one after the other and not at the same time as on the page, and the lead agent that passes the question on is left out. The time given is that of the slower reader.
- Counted and compared as above, with all 12 papers: the stored one-prompt answers against these, and these against the runs of version 2. Everything is scored with the code of commit `afe919f`, as above. If that code turns out to be wrong, the corrected counts are given beside these.
- Published whatever it shows, beside the table above, which stays. The result of version 2 stays the main one on the page, with what was wrong in it. There is no third run on these papers: after this one they are development papers.

## The network again, with the limit: result

Run on 2026-12-29 between 16:25 and 16:58 KST, a day later than planned because the session that should have started it had ended. The prompts, the runtime, `bench.mjs` and the scoring code were those of commit `afe919f`. All 24 readings ended with readable rows. None was refused, repeated, or reached 180 seconds or 3 requests. In 19 of the 24 the model was stopped after 60 seconds of thinking and asked again without it.

| | One prompt | Network, with the limit | Network minus one prompt | 95% interval |
| - | - | - | - | - |
| Planted changes found, of 36 | 30 | 29 | -1 | -6 to 4 |
| of these, without a doubt | 21 | 23 | 2 | -6 to 10 |
| Flags on agreeing places, of 36 | 6 | 6 | 0 | -7 to 7 |
| Other differences without a doubt | 32 | 44 | 12 | -20 to 44 |
| Model requests for the readings | 19 | 43 | | |

Both sides found 26 of the planted changes, only the one prompt 4, only the network 3, neither 3. Of the agreeing places both flagged 1, and each side alone 5 others. The slower reader of a paper took 67 to 135 seconds, median 88. The requests reported 23,232 output tokens for the one prompt and 45,341 for the network; both are lower limits, because the 7 and 19 requests stopped after 60 seconds report none.

Against its own runs of version 2:

| | Version 2, without the limit | With the limit | Difference | 95% interval |
| - | - | - | - | - |
| Planted changes found, of 36 | 28 | 29 | 1 | -2 to 4 |
| of these, without a doubt | 24 | 23 | -1 | -7 to 5 |
| Flags on agreeing places, of 36 | 6 | 6 | 0 | -5 to 6 |
| Other differences without a doubt | 30 | 44 | 14 | -10 to 38 |

Both runs found 25 of the planted changes, only version 2 found 3, only the new run 4, neither 4. Of the agreeing places both flagged 3, and each run alone 3 others. The requests went from 25 to 43.

None of the four counts differs clearly between the two runs of the network. That does not isolate the effect of the limit, because the days and the way of running differ too. The answer to the question stays the same: this test shows no clear difference between two specialised readers and one plain prompt. In it the readers used 43 requests and the one prompt 19.

What this leaves open: nobody has judged the 44 other differences. The three sets of runs are from three days, and the provider can change the model behind the name. One run for each paper does not show how much a second would differ.

We keep the two readers. The test of version 2 and the recorded run on the page were made with them, and a change now would need new papers and a new test. The 12 papers are development papers from here on.
