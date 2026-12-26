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
