# Retracted works in reference lists: protocol

Written on 2026-12-26, before the papers were drawn. The site's keyless check asks OpenAlex which of a paper's references are retracted. This measures two things:

1. how many new papers cite a work that had already been retracted;
2. how many of those papers the site's check finds.

## Papers

- Two lists from the Europe PMC search, both open access, in English and first published from 2026-09-01 to 2026-10-31: journal articles without "meta-analysis" in the title (2,000 papers), and papers with it (1,000 papers). A meta-analysis is listed apart because a retracted study can change its pooled result.
- The order is that of `sha256(seed:PMCID)`. The seed is a public random number (drand) of a time after the commit of this file. We take the first papers that pass.
- A paper is passed over when PubMed Central gives no reference list for it, when fewer than 10 of its references carry a DOI or a PubMed number, or when it has no DOI. Nothing else is a reason.

## The reference answer

- The paper's references as printed in its XML at PubMed Central. A reference counts by its DOI or its PubMed number, not by its title.
- The [Retraction Watch data](https://gitlab.com/crossref/retraction-watch-data) that Crossref publishes, at commit `fd02de51` of 2026-12-24 (sha256 of the CSV `5c84931f…bdd5`). Only entries of the kind "Retraction" count, by the date of the first one, and not when the work was reinstated later. Corrections and expressions of concern do not count.
- A match counts when at least 60% of the words of the recorded title (three letters or more) are in the printed reference. The others are a DOI or number of another work and are reported apart.

OpenAlex takes its marks from Retraction Watch too. So the comparison shows what is lost between the printed list and the site's answer (references that OpenAlex does not list, marks that come late, wrong links). It does not show whether a retraction is right.

## Counted

For each list, with Wilson 95% intervals:

- papers that cite a retracted work;
- of these, papers that cite one retracted before the journal received the paper (before it was published, when no such date is printed). A received date without a day counts as the first of the month;
- of these, papers whose printed reference does not say so (no "retract…" or "withdrawn" in it);
- papers that cite one retracted a year or more before that date;
- of the papers that cite a retracted work, those for which the site's check names at least one of them;
- of the first 250 papers of each list, those without such a reference for which the check names one all the same. For each miss and each extra one we look up the reason.

The check is the page's own action `lookup_scholarly_record`, asked once with a paper's DOI: for every paper that cites a retracted work and for the first 250 of each list, because OpenAlex answers 1,000 such questions a day for free. This runs on 2026-12-27 or later, when that quota is renewed. An answer that OpenAlex did not give (limit, outage) is asked again.

A citation of a retracted work is not a mistake by itself: a paper can cite it because of the retraction. We do not judge the papers.

## Results, first part (2026-12-26)

Seed: drand round 6761684 of 2026-12-26 10:39 UTC, after commit `7c7c003`. The search listed 123,322 articles and 2,761 meta-analyses. Passed over: 111 of 2,111 articles (97 for fewer than 10 references with a DOI or PubMed number) and 31 of 1,031 meta-analyses (15 for the same, 15 without a reference list at PubMed Central).

| | Articles | Meta-analyses |
| - | - | - |
| Papers | 2,000 | 1,000 |
| References (with a DOI or PubMed number) | 122,638 (112,285) | 66,586 (61,436) |
| Papers that cite a retracted work | 15 (0.8%, 0.5–1.2%) | 11 (1.1%, 0.6–2.0%) |
| … retracted before the journal received the paper | 13 (0.7%, 0.4–1.1%) | 8 (0.8%, 0.4–1.6%) |
| … and the reference does not say so | 12 (0.6%, 0.3–1.0%) | 8 (0.8%, 0.4–1.6%) |
| … retracted a year or more before | 10 (0.5%, 0.3–0.9%) | 7 (0.7%, 0.3–1.4%) |

No match failed the title rule. The two lists do not differ clearly.

### Read afterwards

Not planned. We looked at the 28 cited works of these 26 papers. In four papers, two of each list, the mark does not mean that the work's findings were withdrawn:

- two cite a guideline of which the publisher had by mistake issued a second copy and removed it. One of them prints the DOI of the copy that stands; its PubMed number is the removed one's, and OpenAlex holds both as one retracted work;
- one cites a Cochrane review with the reason "temporary removal";
- one cites a paper that was retracted and replaced by a corrected version.

Without these, 13 articles and 9 meta-analyses remain, of which 11 and 6 cite a work retracted before the journal received them. OpenAlex marks the last two kinds as retracted but not as "pulled", which the site's check has told apart since this reading. It cannot tell a removed copy apart, one more reason why it leaves a retracted reference to the reader.

The reading also compared the date of the retraction notice at OpenAlex with Retraction Watch: 27 of the 28 works have a dated notice there. 22 of the dates agree to the month, four are up to four months later, and one, given without a day, is nine months too early, probably the date of the volume. So the check orders a notice without a day against the paper by the year alone.

## Results, second part (2026-12-27)

The site's check, asked on 2026-12-27 between 10:27 and 10:38 KST for the 26 papers above and for the first 250 of each list (523 papers in all). OpenAlex answered for each of them.

| | Articles | Meta-analyses |
| - | - | - |
| Papers that cite a retracted work | 15 | 11 |
| … for which the check names one | 14 (93%, 70–99%) | 10 (91%, 62–98%) |
| Retracted works named, of those cited in them | 16 of 17 | 10 of 11 |
| First 250 papers: references printed, and listed by OpenAlex | 15,289 and 13,123 | 16,567 and 12,842 |
| … papers without a retracted reference by the reference answer | 248 | 249 |
| … of these, papers for which the check names one | 3 | 0 |

The reasons, looked up one by one:

- **The 2 misses are not retractions in the narrow sense.** One work was retracted and replaced by a corrected version, the other is the Cochrane review with the reason "temporary removal". The check's answer has both, set apart as marked but "not pulled from the record". This rule was added after the first part had shown these two works, so the misses were expected.
- **The 3 extra ones are retracted.** The publisher's retraction notice for each is at Crossref; the Retraction Watch file of 2026-12-24 has no entry for them, by DOI or by title. Two notices are of December 2026, after the citing papers came out. The third is of August 2025, four months before the journal received the citing paper.
- In three of the papers with a known retracted reference the check named one more. Those three works are the same case: a notice at Crossref, no entry in the file.

So the protocol was wrong in saying that OpenAlex takes its marks from Retraction Watch: it has others too. And the reference answer misses retractions, so the counts of the first part leave some out (and, as read above, hold four papers whose marked work was not withdrawn for its findings).

For these 500 papers OpenAlex lists 25,965 references where 31,856 are printed (82%). We compared the numbers, not each reference. None of the 26 papers was missed for that reason, but a retracted work that OpenAlex does not list stays unseen. The report therefore says how many references it asked about.

## What we will publish

The counts, whatever they show. Not which papers they are.

## Commands

```bash
node scripts/eval/retracted-refs.mjs draw --out DIR --drand-time TIME
node scripts/eval/retracted-refs.mjs match --out DIR --rw retraction_watch.csv
node scripts/eval/retracted-refs.mjs tool --out DIR
node scripts/eval/retracted-refs.mjs compare --out DIR
```

The script was tried on papers of August 2026, which are not in the lists above.
