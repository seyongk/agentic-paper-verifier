import type { JsonValue, ModelRequest, ScriptPolicy, ScriptedTurn } from "@apv/core";
import { DEMO_PAPER } from "./paper.ts";
import type { PaperDocument } from "@apv/core/verifier";
import { ADD_MODEL, ruleEffect, ruleExtractor, ruleLead, ruleSynthesis, ruleVerifier } from "./rules.ts";
import { deskAssistant, secondOpinion } from "./second-opinion.ts";
import { field, id, lastToolText, offers, result, stepOf, turnMessages } from "./turns.ts";

/**
 * Zero-key demo policy. It scripts only the model's decisions (which tool to call with which
 * arguments, and the wording of answers). Every finding is assembled from the results the
 * site actions actually returned, so the report reflects real computation.
 */

type Agent = "lead" | "extractor" | "verifier" | "synthesis" | "effect" | "critic" | "caller";

/** Marker of the external caller network that the Inspector's call simulator builds. */
export const CALLER_MARKER = "You are the assistant of another website";

const MARKERS: Array<[Agent, string]> = [
  ["lead", "You lead the verification desk"],
  ["extractor", "You extract checkable claims"],
  ["verifier", "You verify claims about the research paper"],
  ["synthesis", "You write the verification report"],
  ["effect", "You check effect sizes"],
  ["critic", "You are Methods Critic"],
  ["caller", CALLER_MARKER],
];

function agentOf(req: ModelRequest): Agent | null {
  const system = req.messages[0]?.role === "system" ? req.messages[0].content : "";
  return MARKERS.find(([, marker]) => system.includes(marker))?.[0] ?? null;
}

const p3 = (x: JsonValue | undefined) => (typeof x === "number" ? x.toFixed(3) : "?");

/** The first test result printed in APA form, such as "t(58) = 2.10, p = .02", as check_p_value arguments. */
function reportedTest(text: string): Record<string, JsonValue> | null {
  const m = /\b([tFr])\s*\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)\s*=\s*([−-]?\s*\d*\.?\d+)\s*,\s*p\s*([=<>])\s*(0?\.\d+)/.exec(text);
  if (!m) return null;
  const [, test, df1, df2, value, comparator, reportedP] = m as unknown as [string, string, string, string | undefined, string, string, string];
  return { test, value: value.replace(/\s/g, "").replace("−", "-"), df1: Number(df1), ...(df2 ? { df2: Number(df2) } : {}), reported_p: reportedP, comparator };
}

const CLAIMS = [
  { id: "C1", kind: "quantitative", location: "results", text: "The training group outperformed controls on 2-back accuracy after training.", numbers: "t(58) = 2.10, p = .02, d = 0.54" },
  { id: "C2", kind: "quantitative", location: "results", text: "The group × time interaction on forward digit span was significant.", numbers: "F(2, 116) = 2.91, p < .05" },
  { id: "C3", kind: "quantitative", location: "results", text: "Lower self-reported stress was associated with higher 2-back accuracy.", numbers: "r(58) = −.31, p = .016" },
  { id: "C4", kind: "quantitative", location: "methods", text: "The training group's mean age was 20.45 years.", numbers: "M = 20.45, SD = 1.71, n = 30" },
  { id: "C5", kind: "quantitative", location: "methods", text: "Of the 60 participants, 41 (73.2%) were women.", numbers: "41 of 60, 73.2%" },
  { id: "C6", kind: "methodological", location: "methods", text: "Group differences were tested with two-tailed t tests after excluding responses beyond 2.5 SD.", numbers: "α = .05, 2.5 SD" },
  { id: "C7", kind: "causal", location: "discussion", text: "Ten minutes of daily breath-focused training causes measurable gains in working memory.", numbers: "" },
  { id: "C8", kind: "reproducibility", location: "abstract", text: "The trial was preregistered.", numbers: "" },
];

function lead(req: ModelRequest, paperId: string | null): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const step = stepOf(after);
  // Loaded by another site, this network gets none of this page's website tools (spec: site
  // actions are page-only). Its coded statistics tools still run, in the caller's sandbox, so
  // the lead recomputes a reported test result and otherwise says what it can do there.
  if (!offers(req, (n) => n.startsWith("website_"))) {
    if (!reportedTest(input) || !offers(req, (n) => n === "evidence_verifier")) return { text: PEER_ANSWER };
    if (step === 0) return { toolCalls: [{ id: id("verify"), name: "evidence_verifier", arguments: { claims: input } }] };
    const r = lastToolText(after, "verify");
    if (r.startsWith("Error")) return { text: `I could not run the check: ${r.replace(/^Error from .*?: /, "")}` };
    if (r.startsWith(CANNOT_RECOMPUTE)) return { text: r };
    return { text: `${r}\n\nI recomputed it in your browser with the statistics tool my site publishes as a sandboxed coded-tool bundle. To check a whole paper, including its code, open it on my site.` };
  }
  if (paperId !== DEMO_PAPER.id) {
    return { text: `Demo mode replays a scripted model for the demo paper only. ${ADD_MODEL.replace(/^a/, "A")} to verify your own paper.` };
  }
  const wantsCritic = /critic|design|causal|confound|control group/i.test(input);
  // An effect size question that names the critic or the design goes to the critic instead.
  if (!wantsCritic && WANTS_EFFECT.test(input)) {
    if (step === 0) return { toolCalls: [{ id: id("effect"), name: "evidence_verifier", arguments: { claims: EFFECT_CLAIM } }] };
    const r = lastToolText(after, "effect");
    if (r.startsWith("Error")) return { text: `I could not check the effect size: ${r.replace(/^Error from .*?: /, "")}` };
    return { text: `Evidence & Code Verifier asked the Effect Size Checker, whose tools come from an MCP server on another site:\n\n${r}` };
  }

  const offersCritic = (req.tools ?? []).some((t) => t.function.name === "methods_critic");
  if (wantsCritic) {
    if (!offersCritic) return { text: "The Methods Critic partner is not connected in this deployment, so I cannot ask it. Run a full verification instead, or connect a partner in Agent Inspector." };
    if (step === 0) {
      return {
        toolCalls: [
          {
            id: id("critic"),
            name: "methods_critic",
            arguments: {
              inquiry:
                "Study design (from the paper's Methods): 60 undergraduates randomised 1:1 by computer-generated sequence to a ten-minute daily breath-focused audio session for 14 days, or to a waiting list with no activity. Outcomes: 2-back accuracy and forward digit span at baseline, week 1 and week 2. Analysis stated as two-tailed t tests and a 2 × 3 mixed ANOVA; preregistration is claimed but no registry identifier is given. Reported effect on 2-back accuracy: d = 0.54. Claim to assess: the training causes measurable gains in working memory. Does the design support this causal claim?",
            },
          },
        ],
      };
    }
    const r = lastToolText(after, "critic");
    const reason = r.startsWith("Error") ? r.replace(/^Error from .*?: /, "") : null;
    if (reason?.startsWith('The user declined: Load the "methods_critic" agent network')) return { text: "You declined, so I did not consult Methods Critic, and nothing was sent to its site. Whether the design supports the causal claim stays open." };
    if (reason !== null) return { text: `I could not consult Methods Critic: ${reason || "the call failed."}` };
    return { text: `Methods Critic, a partner agent site, reviewed the design. Its view is advice from another site, not evidence about this paper:\n\n${r}` };
  }
  if (!/verif|claim|check|p.?value|statistic|code|analysis|report|consistent/i.test(input)) {
    return { text: `In demo mode I replay one scripted verification of the demo paper. Try “Verify the key claims of this paper.”, or ${ADD_MODEL} to ask anything.` };
  }
  if (step === 0) return { toolCalls: [{ id: id("extract"), name: "claim_extractor", arguments: { focus: "all central claims, especially reported statistics, sample descriptions and the analysis" } }] };
  const claims = lastToolText(after, "extract");
  if (step === 1) {
    if (claims.startsWith("Error")) return { text: `Claim extraction failed: ${claims}` };
    return { toolCalls: [{ id: id("verify"), name: "evidence_verifier", arguments: { claims } }] };
  }
  const findings = lastToolText(after, "verify");
  if (step === 2) {
    if (findings.startsWith("Error")) return { text: `Verification failed: ${findings}` };
    return { toolCalls: [{ id: id("synth"), name: "synthesis_agent", arguments: { claims, findings } }] };
  }
  let parsed: Array<{ claim_id: string; status: string }> = [];
  try {
    parsed = JSON.parse(findings);
  } catch {
    /* findings were not JSON */
  }
  const by = (s: string) => parsed.filter((f) => f.status === s).map((f) => f.claim_id);
  const contradicted = by("contradicted");
  const noNumber = by("inconclusive").filter((c) => c !== "C7");
  return {
    text:
      `I checked ${parsed.length} claims in “${DEMO_PAPER.title.split(":")[0]}”. ` +
      `${contradicted.length} ${contradicted.length === 1 ? "is" : "are"} contradicted by the paper's own numbers or code (${contradicted.join(", ")})${contradicted.includes("C1") ? "; C1 is the headline result, whose p value is one-tailed although the paper says two-tailed" : ""}. ` +
      `${by("supported").length ? `${by("supported").length} claim is internally consistent (${by("supported").join(", ")}), the` : "The"} causal claim is inconclusive given a waiting-list control (C7), and the preregistration cannot be verified (${by("unverifiable").join(", ")}). ` +
      (noNumber.length ? `The statistics tool gave no result for ${noNumber.join(", ")}. ` : "") +
      `The full report with evidence is on the page.`,
  };
}

function extractor(req: ModelRequest): ScriptedTurn {
  const { after } = turnMessages(req);
  const step = stepOf(after);
  if (step === 0) return { toolCalls: [{ id: id("outline"), name: "website_get_paper_outline", arguments: {} }] };
  if (step === 1) {
    return {
      toolCalls: ["abstract", "methods", "results"].map((section_id) => ({ id: id(`read_${section_id}`), name: "website_read_paper_section", arguments: { section_id } })),
    };
  }
  return { text: JSON.stringify(CLAIMS, null, 2) };
}

/** Starts the rationale of a claim whose check failed. */
const NO_NUMBER = "The statistics tool gave no result";

function verifier(req: ModelRequest): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const step = stepOf(after);
  if (!offers(req, (n) => n.startsWith("website_"))) {
    const test = reportedTest(input);
    if (!test) return { text: `${CANNOT_RECOMPUTE} send a reported result such as t(58) = 2.10, p = .02.` };
    if (!offers(req, (n) => n === "check_p_value")) return { text: `${CANNOT_RECOMPUTE} this browser cannot run my statistics tool.` };
    if (step === 0) return { toolCalls: [{ id: id("peerp"), name: "check_p_value", arguments: test }] };
    const r = result(after, "peerp");
    return { text: r?.ok ? String(field(r.data, "explanation") ?? r.raw) : `${CANNOT_RECOMPUTE} ${r?.raw ?? "the tool gave no result."}` };
  }
  if (WANTS_EFFECT.test(input)) {
    if (!offers(req, (n) => n === "effect_size_checker")) return { text: "The Effect Size Checker is not part of this network." };
    if (step === 0) return { toolCalls: [{ id: id("es"), name: "effect_size_checker", arguments: { request: EFFECT_REQUEST } }] };
    return { text: lastToolText(after, "es") };
  }
  if (step === 0) {
    return {
      toolCalls: [
        { id: id("C1p"), name: "check_p_value", arguments: { test: "t", value: "2.10", df1: 58, reported_p: ".02", comparator: "=" } },
        { id: id("C2p"), name: "check_p_value", arguments: { test: "F", value: "2.91", df1: 2, df2: 116, reported_p: ".05", comparator: "<" } },
        { id: id("C3p"), name: "check_p_value", arguments: { test: "r", value: "-.31", df1: 58, reported_p: ".016", comparator: "=" } },
        { id: id("C4grim"), name: "grim_check", arguments: { mean: "20.45", n: 30 } },
        { id: id("C5pct"), name: "check_percentage", arguments: { count: 41, total: 60, reported_percent: "73.2" } },
      ],
    };
  }
  if (step === 1) {
    return {
      toolCalls: [
        { id: id("code"), name: "website_read_code_file", arguments: { path: "analysis/main.py" } },
        { id: id("methodtext"), name: "website_search_paper", arguments: { query: "two-tailed excluded standard deviations", max_results: 2 } },
      ],
    };
  }
  if (step === 2) return { toolCalls: [{ id: id("record"), name: "website_lookup_scholarly_record", arguments: { doi: DEMO_PAPER.doi ?? "" } }] };

  const c1 = result(after, "C1p");
  const c2 = result(after, "C2p");
  const c3 = result(after, "C3p");
  const c4 = result(after, "C4grim");
  const c5 = result(after, "C5pct");
  const code = result(after, "code");
  const record = result(after, "record");
  const codeText = String(field(code?.data ?? null, "content") ?? "");
  const lineOf = (needle: string) => codeText.split("\n").find((l) => l.includes(needle))?.trim().split(/\s+/)[0] ?? "?";
  const oneTailedLine = lineOf('alternative="greater"');
  const cutoffLine = lineOf("cutoff=2.0");
  const codeAt = (n: string) => `analysis/main.py line ${n}: ${codeText.split("\n").find((l) => l.trim().split(/\s+/)[0] === n)?.replace(/^\s*\S+\s+/, "") ?? ""}`;
  const recordFound = field(record?.data ?? null, "found");
  const misreported = !!c1?.ok && field(c1.data, "consistent") === false && !!c2?.ok && field(c2.data, "decisionError") === true;

  const findings = [
    {
      claim_id: "C1",
      status: c1?.ok && field(c1.data, "consistent") === false ? "contradicted" : "inconclusive",
      rationale: `Recomputed two-tailed p = ${p3(field(c1?.data ?? null, "recomputedP"))} for t(58) = 2.10, not .02; it stays below .05. The code runs a one-tailed test (alternative="greater"), which halves p, although Methods states two-tailed tests.`,
      evidence: [`check_p_value: p = ${p3(field(c1?.data ?? null, "recomputedP"))}`, codeAt(oneTailedLine), "Methods: “Group differences in post-training 2-back accuracy were tested with two-tailed independent-samples t tests (α = .05).”"],
    },
    {
      claim_id: "C2",
      status: c2?.ok && field(c2.data, "decisionError") === true ? "contradicted" : "inconclusive",
      rationale: `Recomputed p = ${p3(field(c2?.data ?? null, "recomputedP"))} for F(2, 116) = 2.91: not significant at α = .05, although reported as p < .05.`,
      evidence: [`check_p_value: p = ${p3(field(c2?.data ?? null, "recomputedP"))}, decision error`],
    },
    {
      claim_id: "C3",
      status: c3?.ok && field(c3.data, "consistent") === true ? "supported" : "inconclusive",
      rationale: `Recomputed p = ${p3(field(c3?.data ?? null, "recomputedP"))} for r(58) = −.31 matches the reported p = .016. This checks the arithmetic, not the causal interpretation.`,
      evidence: [`check_p_value: p = ${p3(field(c3?.data ?? null, "recomputedP"))}, consistent`],
    },
    {
      claim_id: "C4",
      status: c4?.ok && field(c4.data, "consistent") === false ? "contradicted" : "inconclusive",
      rationale: String(field(c4?.data ?? null, "explanation") ?? "GRIM check unavailable.") + " The paper records age in whole years, so the mean or the n is misreported.",
      evidence: [`grim_check: ${String(field(c4?.data ?? null, "explanation") ?? "unavailable")}`, "Methods: “Age was recorded in whole years.”"],
    },
    {
      claim_id: "C5",
      status: c5?.ok && field(c5.data, "consistent") === false ? "contradicted" : "inconclusive",
      rationale: `${String(field(c5?.data ?? null, "explanation") ?? "Percentage check unavailable.")} 73.2% equals 41 of 56, which suggests the percentage was computed on a different sample.`,
      evidence: [`check_percentage: ${String(field(c5?.data ?? null, "explanation") ?? "unavailable")}`],
    },
    {
      claim_id: "C6",
      status: code?.ok ? "contradicted" : "unverifiable",
      rationale: code?.ok
        ? `The code excludes responses beyond 2.0 SD (line ${cutoffLine}), not 2.5 SD, and runs a one-tailed test (line ${oneTailedLine}), not the two-tailed test Methods describes.`
        : "The analysis code could not be read.",
      evidence: [codeAt(cutoffLine), codeAt(oneTailedLine), "Methods: “Group differences in post-training 2-back accuracy were tested with two-tailed independent-samples t tests (α = .05). Responses more than 2.5 standard deviations from the group mean were excluded before analysis.”"],
    },
    {
      claim_id: "C7",
      status: "inconclusive",
      rationale: `A waiting-list control with no activity cannot separate the training from expectancy or engagement effects${misreported ? ", and the primary tests behind the claim are misreported (C1, C2)" : ""}.`,
      evidence: ["Methods: “the control group was placed on a waiting list and received no activity”", ...(misreported ? ["C1 and C2 findings"] : [])],
    },
    {
      claim_id: "C8",
      status: "unverifiable",
      rationale:
        recordFound === false
          ? "The paper gives no registry or identifier for the preregistration, and OpenAlex has no record of its DOI."
          : record?.ok
            ? "The paper gives no registry or identifier for the preregistration."
            : "The paper gives no registry or identifier for the preregistration, and its public record could not be checked.",
      evidence: ["Data and code availability: “The preregistration and data are available from the authors on request.”", record?.ok ? `lookup_scholarly_record: found = ${String(recordFound)}` : "lookup_scholarly_record: not run"],
    },
  ];
  // Without its number a claim keeps none of the words above, which are written for the number.
  const checks: Record<string, typeof c1> = { C1: c1, C2: c2, C3: c3, C4: c4, C5: c5 };
  const said = findings.map((f) =>
    f.claim_id in checks && !checks[f.claim_id]?.ok ? { ...f, status: "inconclusive", rationale: `${NO_NUMBER} for this claim, so its numbers were not recomputed.`, evidence: ["The statistics tool: no result"] } : f,
  );
  return { text: JSON.stringify(said, null, 2) };
}

function synthesis(req: ModelRequest): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const step = stepOf(after);
  if (step > 0) {
    const r = lastToolText(after, "publish");
    return { text: r.startsWith("Error") ? `The report could not be published: ${r}` : "The report is published on the page and covers 8 claims." };
  }
  let claims: typeof CLAIMS = CLAIMS;
  let findings: Array<{ claim_id: string; status: string; rationale: string; evidence: string[] }> = [];
  try {
    const args = JSON.parse(input) as { claims?: string; findings?: string };
    if (args.claims) claims = JSON.parse(args.claims);
    if (args.findings) findings = JSON.parse(args.findings);
  } catch {
    /* fall back to the built-in claim list */
  }
  const text = new Map(claims.map((c) => [c.id, `${c.text}${c.numbers ? ` (${c.numbers})` : ""}`]));
  return {
    toolCalls: [
      {
        id: id("publish"),
        name: "website_publish_report",
        arguments: {
          title: `Verification report: ${DEMO_PAPER.title.split(":")[0]}`,
          summary: findings.some((f) => f.rationale.startsWith(NO_NUMBER))
            ? "Some numbers could not be recomputed in this run; the verdicts say which."
            : "The headline result does not hold as reported: the primary p value comes from an undisclosed one-tailed test, and the digit-span interaction is not significant when recomputed. Sample descriptions contain arithmetic errors (an impossible mean age and a wrong percentage), and the analysis code contradicts the stated exclusion rule. The causal claim is not supported by a waiting-list design, and the preregistration cannot be verified.",
          verdicts: findings.map((f) => ({ claim_id: f.claim_id, claim: text.get(f.claim_id) ?? f.claim_id, status: f.status, rationale: f.rationale, evidence: f.evidence })),
        },
      },
    ],
  };
}

/** The fifth sample query: an effect size and sensitivity question, answered through the Effect Size MCP server. */
const WANTS_EFFECT = /effect size|cohen|\bpower\b/i;
const EFFECT_CLAIM = "Check the effect size and sensitivity behind C1 (Results): t(58) = 2.10, p = .02, d = 0.54, independent groups of 30 each (Methods: 60 participants randomised 1:1).";
const EFFECT_REQUEST = "Independent groups, n1 = 30, n2 = 30 (Methods). Reported t = 2.10 and d = 0.54 (Results). Check d against t, and give the smallest effect these group sizes detect with 80% power at alpha = .05, two-tailed.";

/** The Effect Size Checker: both MCP tools at once, then their explanations as they came back. */
function effectChecker(req: ModelRequest): ScriptedTurn {
  const { after } = turnMessages(req);
  if (!offers(req, (n) => n === "check_effect_size") || !offers(req, (n) => n === "power_t_test")) {
    return { text: "The Effect Size MCP server is not available in this run (it was not approved, or could not be reached), so nothing was checked." };
  }
  if (stepOf(after) === 0) {
    return {
      toolCalls: [
        { id: id("esd"), name: "check_effect_size", arguments: { design: "independent", t: "2.10", n1: 30, n2: 30, reported_d: "0.54" } },
        { id: id("esp"), name: "power_t_test", arguments: { design: "independent", d: 0.54, n1: 30, n2: 30 } },
      ],
    };
  }
  // An MCP tool's result arrives as the text the server returned (here JSON), not wrapped like a site action's.
  const line = (tag: string, tool: string) => {
    const text = lastToolText(after, tag);
    if (!text || text.startsWith("Error")) return `${tool}: not run (${text || "no result"})`;
    try {
      return `${tool}: ${String(field(JSON.parse(text) as JsonValue, "explanation") ?? text)}`;
    } catch {
      return `${tool}: ${text}`;
    }
  };
  return { text: `${line("esd", "check_effect_size")}\n${line("esp", "power_t_test")}` };
}

/** The tool Methods Critic's own site shares with callers through its action bridge. */
const SENSITIVITY_TOOL = "website_detectable_effect";

/** The partner's agent: it calls its site's tool when this page was given it, and otherwise says less about the sample. */
function critic(req: ModelRequest): ScriptedTurn {
  const { after } = turnMessages(req);
  if (stepOf(after) === 0 && offers(req, (n) => n === SENSITIVITY_TOOL)) {
    return { toolCalls: [{ id: id("sensitivity"), name: SENSITIVITY_TOOL, arguments: { design: "independent", n1: 30, n2: 30 } }] };
  }
  const d = field(result(after, "sensitivity")?.data ?? null, "detectable_d_80");
  const sample =
    typeof d === "number"
      ? `With 30 per group, a two-tailed t test reaches 80% power only for effects of d = ${d.toFixed(2)} or larger (computed by my site's own tool); the reported d = 0.54 is smaller, so a replication of this size could easily miss it`
      : "Sixty participants give low power for a medium effect";
  return {
    text: `The design cannot support the causal claim as stated. Threats, the largest first:\n\n1. **Control group.** The waiting-list control receives no activity, so expectancy, engagement and demand effects are confounded with the training; an active control (e.g. a matched audio podcast) is needed.\n2. **Sample size.** ${sample}; one significant outcome among several is fragile.\n3. **Preregistration.** Without a registry identifier it cannot be checked for outcome switching or a planned one- versus two-tailed test.\n4. **Practice.** Effects of practice across three sessions can differ between groups if engagement differs.\n\nAsk the authors for the registry entry and the prespecified primary outcome and test direction.`,
  };
}

const CANNOT_RECOMPUTE = "Cannot recompute the p value:";

const PEER_ANSWER =
  "Paper & Pipeline Verifier here, running in your browser for another site. My paper-reading and code tools are website actions that work only on my own site, so I cannot read a paper from here. My statistics checks travel with this network as a sandboxed coded-tool bundle: send a reported result such as “t(58) = 2.10, p = .02” and I will recompute its p value. To check a whole paper, send the visitor to my site.";

function caller(req: ModelRequest): ScriptedTurn {
  const { input, after } = turnMessages(req);
  const tool = req.tools?.[0]?.function.name;
  if (stepOf(after) === 0 && tool) return { toolCalls: [{ id: id("peer"), name: tool, arguments: { inquiry: input } }] };
  const reply = [...after].reverse().find((m) => m.role === "tool");
  if (!reply) return { text: "The partner network gave no answer." };
  if (reply.content.startsWith("Error from")) return { text: `I could not use the partner network. ${reply.content.replace(/^Error from \S+: /, "")}` };
  return { text: `The partner network answered:\n\n${reply.content}` };
}

/**
 * The zero-key policy: the scripted demo for the sample paper, and the rule-based check
 * (rules.ts) for a pasted one. A run started by another site offers no website tools and
 * takes the scripted peer path.
 */
export function createDemoPolicy(getPaper: () => PaperDocument | null): ScriptPolicy {
  return (req) => {
    const agent = agentOf(req);
    // The script reads the paper itself: an agent of another site, whatever it calls itself, gets none of it.
    const paper = req.peer ? null : getPaper();
    const second = paper && secondOpinion(req, agent, paper);
    if (second) return second;
    if (paper && paper.id !== DEMO_PAPER.id && offers(req, (n) => n.startsWith("website_"))) {
      if (agent === "lead") return ruleLead(req, paper);
      if (agent === "extractor") return ruleExtractor(req);
      if (agent === "verifier") return ruleVerifier(req, paper);
      if (agent === "synthesis") return ruleSynthesis(req, paper);
    }
    switch (agent) {
      case "lead":
        return lead(req, paper?.id ?? null);
      case "extractor":
        return extractor(req);
      case "verifier":
        return verifier(req);
      case "synthesis":
        return synthesis(req);
      case "effect":
        return ruleEffect(req) ?? effectChecker(req);
      case "critic":
        return critic(req);
      case "caller":
        return caller(req);
      default:
        return deskAssistant(req) ?? { text: `This agent has no scripted demo replies. ${ADD_MODEL.replace(/^a/, "A")} to run it live.` };
    }
  };
}
