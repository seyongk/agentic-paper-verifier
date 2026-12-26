# One plain prompt against the agent network: protocol

Written on 2026-12-26, before any run counted here. [Version 2](code-vs-methods-v2.md) measured the network on 12 papers and had nothing to compare it with. This adds a comparison: the same model name, given one plain prompt.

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
