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
