import type { PaperDocument } from "@apv/core/verifier";

/**
 * Three paragraphs, verbatim, from a real open-access paper (CC BY 4.0; authors and full text at its DOI),
 * so a visitor can see the keyless rule-based check on published numbers. It is one of the 40 papers
 * listed at /real-papers that were not used to build the rules: two of its printed p values do not match
 * their test statistics, and one F test's p crosses .05. A mismatch says the printed numbers disagree,
 * not which of them is wrong (here Wilks' Λ = 0.957 fits p = .049 and η² = .022 better than F = 2.304 does).
 */
export const REAL_PAPER: PaperDocument = {
  id: "excerpt-fpsyg-2025-1612768",
  title: "Enhancing career adaptability and career decision-making self-efficacy through career planning education: a quasi-experimental study",
  venue: "Frontiers in Psychology",
  year: 2025,
  doi: "10.3389/fpsyg.2025.1612768",
  source: {
    kind: "excerpt",
    note: "Three paragraphs quoted word for word from a published open-access paper under CC BY 4.0. Authors, full text and license are at its DOI. The keyless rule-based check reports numbers that disagree as printed and does not judge the study.",
  },
  sections: [
    { id: "participants", heading: "Participants", text: "This quasi-experimental study was conducted over a five-week period from September to October 2024 at Jilin Medical University, Jilin Province, China. Ethical approval was obtained from the Institutional Ethics Committee of UCSI University (Approval No. IEC-2024-FOSSLA-0052). Two intact classes were randomly selected to participate in the study. All students in each selected class were invited to participate, no individual-level randomization was performed. Students majoring in Health Services and Management were assigned to the experimental group, while those majoring in Medical Information Engineering formed the control group. The experimental group consisted of 40 students (12 males and 28 females), and the control group consisted of 35 students (14 males and 21 females). Gender composition did not differ between groups, χ2 (1, N = 75) = 2.47, p = 0.125." },
    { id: "data-analysis", heading: "Data analysis", text: "Data was analyzed using SPSS 26. To evaluate Hypotheses, a multivariate analysis of variance (MANOVA) was conducted to assess group and time effects on CA and CDMSE." },
    { id: "results", heading: "Results", text: "To examine the overall effect of the career planning education (CPE) program on career adaptability (CA) and career decision-making self-efficacy (CDMSE), MANOVA was conducted. The model included group (experimental vs. control) as the between-subjects factor and time (T1: pretest, T2: posttest, T3: follow-up) as the within-subjects factor. A MANOVA revealed a significant Group × Time interaction, Wilks’ Λ = 0.957, F (4, 436) = 2.304, p = 0.049, partial η2 = 0.022, indicating that changes in CA and CDMSE over time differed between the experimental and control group, with greater gains in the experimental class. Univariate tests are summarized in the next sections." },
  ],
};
