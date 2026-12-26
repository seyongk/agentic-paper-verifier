/** One difference the agents named in a published paper, shown before the first run. The words are those of
 *  the paper (CC BY 4.0) and of the script its authors share, as on /real-papers#code; a test compares the two. */
export const REAL_FINDING = {
  doi: "10.1371/journal.pone.0326750",
  page: "/real-papers#code",
  methods: { before: "A ", marked: "Pairwise Wilcox test", after: " within the “rstatix” package was achieved to detect which group had a significant statistical difference from other groups." },
  script: [
    { line: 61, marked: "", after: "## using pairwise t-test for detection which group has the signif. differences" },
    { line: 64, marked: "pairwise.t.test", after: '(sq, CovF$City, p.adjust.method = "none")# it worked fine with my data' },
  ],
};
