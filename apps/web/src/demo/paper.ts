import type { PaperDocument } from "@apv/core/verifier";

/**
 * A fictional paper written for the demo. Its numbers are chosen so that the deterministic
 * checks find real problems: a p value halved by an undisclosed one-tailed test, an F test
 * reported as significant that is not, an impossible mean age (GRIM), a wrong percentage,
 * and code that contradicts the stated exclusion rule. One correlation is reported correctly.
 */
export const DEMO_PAPER: PaperDocument = {
  id: "demo-breath-training",
  title: "Ten Minutes of Breath-Focused Training Improves Working Memory in Undergraduates: A Randomized Controlled Trial",
  authors: ["A. Rivera", "J. Okafor", "M. Lindqvist"],
  venue: "Journal of Demonstration Psychology (fictional)",
  year: 2026,
  doi: "10.5555/apv-demo.2026.001",
  source: { kind: "demo", note: "Fictional paper written for this demo. Any resemblance to real studies is coincidental." },
  sections: [
    {
      id: "abstract",
      heading: "Abstract",
      text:
        "Brief mindfulness practices are widely promoted as cognitive enhancers, yet randomized evidence in healthy young adults is mixed. " +
        "We randomly assigned 60 undergraduates to ten minutes of daily breath-focused training or a waiting-list control for two weeks. " +
        "Participants in the training group outperformed controls on the 2-back working memory task after training, t(58) = 2.10, p = .02, d = 0.54. " +
        "The group × time interaction on forward digit span was also significant, F(2, 116) = 2.91, p < .05. " +
        "Lower self-reported stress was associated with higher 2-back accuracy, r(58) = −.31, p = .016. " +
        "These results show that ten minutes of daily breath-focused training causes measurable gains in working memory. The trial was preregistered.",
    },
    {
      id: "introduction",
      heading: "1 Introduction",
      text:
        "Working memory capacity predicts academic achievement, and interventions that improve it are of wide interest. " +
        "Mindfulness training has been proposed to strengthen attentional control, but most trials use long programmes, small samples or no active control. " +
        "We tested whether a much shorter practice, ten minutes of breath-focused attention per day, improves working memory within two weeks.",
    },
    {
      id: "methods",
      heading: "2 Methods",
      text:
        "Participants. Sixty undergraduates aged 18 to 24 were recruited through a departmental participant pool and received course credit. " +
        "Of the 60 participants, 41 (73.2%) were women. Participants were randomly assigned (1:1) using a computer-generated sequence. " +
        "The training group's mean age was 20.45 years (SD = 1.71, n = 30) and the control group's mean age was 20.30 years (SD = 1.64, n = 30). Age was recorded in whole years. " +
        "Procedure. The training group completed a ten-minute guided breath-focused audio session each day for 14 days; the control group was placed on a waiting list and received no activity. " +
        "Working memory was assessed at baseline, after week 1 and after week 2 with the 2-back task (accuracy, %) and forward digit span. " +
        "Analysis. Group differences in post-training 2-back accuracy were tested with two-tailed independent-samples t tests (α = .05). " +
        "Responses more than 2.5 standard deviations from the group mean were excluded before analysis. " +
        "Digit span was analysed with a 2 (group) × 3 (time) mixed ANOVA. All analyses were run with the script listed under code availability.",
    },
    {
      id: "results",
      heading: "3 Results",
      text:
        "No participant withdrew and no adverse events were reported. " +
        "Post-training 2-back accuracy was higher in the training group (M = 78.4%, SD = 9.1) than in the control group (M = 73.2%, SD = 10.0), t(58) = 2.10, p = .02, d = 0.54. " +
        "The group × time interaction on forward digit span was significant, F(2, 116) = 2.91, p < .05, indicating that span improved more over time in the training group. " +
        "Lower self-reported stress was associated with higher 2-back accuracy across participants, r(58) = −.31, p = .016.",
    },
    {
      id: "discussion",
      heading: "4 Discussion",
      text:
        "Ten minutes of daily breath-focused training causes measurable gains in working memory, and schools should consider adopting it. " +
        "The effect on the 2-back task was of medium size and emerged within two weeks. " +
        "Future work should test whether the gains persist and transfer to academic outcomes.",
    },
    {
      id: "code-availability",
      heading: "Data and code availability",
      text:
        "The preregistration and data are available from the authors on request. " +
        "The analysis script is provided as supplementary file analysis/main.py.",
    },
  ],
  code: [
    {
      path: "analysis/main.py",
      language: "python",
      content: [
        "import pandas as pd",
        "from scipy import stats",
        "import pingouin as pg",
        "",
        'df = pd.read_csv("data/trial.csv")',
        'post = df[df["time"] == "week2"]',
        "",
        'def drop_outliers(group, column="nback_acc", cutoff=2.0):',
        "    z = (group[column] - group[column].mean()) / group[column].std()",
        "    return group[abs(z) <= cutoff]",
        "",
        'train = drop_outliers(post[post["group"] == "training"])',
        'control = drop_outliers(post[post["group"] == "control"])',
        "",
        "# Primary outcome: post-training 2-back accuracy",
        't, p = stats.ttest_ind(train["nback_acc"], control["nback_acc"], alternative="greater")',
        'print(f"t({len(train) + len(control) - 2}) = {t:.2f}, p = {p:.3f}")',
        "",
        "# Digit span: group x time mixed ANOVA",
        'aov = pg.mixed_anova(data=df, dv="digit_span", within="time", between="group", subject="pid")',
        "print(aov)",
      ].join("\n"),
    },
  ],
};
