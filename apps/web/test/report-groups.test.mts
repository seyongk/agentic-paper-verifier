// The rule-based check gives one verdict per check, so a sentence with two means printed twice in
// the report (C5 and C6 on 2026-12-21). The report shows each sentence once, its checks under it.
import assert from "node:assert/strict";
import test from "node:test";
import { plainMeaning } from "../src/lib/plain.ts";
import { groupVerdicts, headline, problemsFirst, statusCounts, statusTone } from "../src/lib/report-groups.ts";

const v = (claim_id: string, claim: string, checks: string | null = `number in ${claim_id}`) => ({ claim_id, claim, status: "supported" as const, rationale: "", evidence: [], ...(checks && { checks }) });

test("verdicts on the same sentence form one group, in first-appearance order", () => {
  const groups = groupVerdicts([v("C4", "A"), v("C5", "B"), v("C6", "B "), v("C7", "C"), v("C8", "B")]);
  assert.deepEqual(groups.map((g) => g.map((x) => x.claim_id)), [["C4"], ["C5", "C6", "C8"], ["C7"]]);
});

test("every verdict appears exactly once", () => {
  const list = [v("C1", "A"), v("C2", "A"), v("R1", "R"), v("K1", "K")];
  assert.deepEqual(groupVerdicts(list).flat(), list);
});

test("verdicts that do not say what they check, or have no sentence, stay apart", () => {
  // A live model's report has no `checks`: a grouped row would only repeat its id.
  const groups = groupVerdicts([v("C1", "Sample size", null), v("C2", "Sample size", null), v("C3", "", "x"), v("C4", " ", "y")]);
  assert.deepEqual(groups.map((g) => g.map((x) => x.claim_id)), [["C1"], ["C2"], ["C3"], ["C4"]]);
});

const s = (claim_id: string, status: "supported" | "contradicted" | "inconclusive" | "unverifiable", rationale = "", checks?: string) => ({ claim_id, claim: claim_id, status, rationale, evidence: [], ...(checks && { checks }) });
const ids = (groups: Array<Array<{ claim_id: string }>>) => groups.map((g) => g.map((x) => x.claim_id).join("+")).join(" ");

test("the report's first line counts what was found", () => {
  assert.equal(headline([s("C1", "contradicted"), s("C2", "contradicted"), s("C3", "supported")]), "2 of 3 claims contradicted");
  // Numbers that disagree are not a contradicted claim: the sentence can still hold.
  assert.equal(headline([s("C1", "contradicted", "", "x"), s("C2", "contradicted", "", "y"), s("C3", "inconclusive", "", "z"), s("R1", "supported")]), "2 of 4 checked items have numbers that disagree");
  assert.equal(headline([s("C1", "contradicted", "", "x"), s("C2", "supported", "", "y")]), "1 of 2 checked items has numbers that disagree");
  assert.equal(headline([s("C1", "contradicted", "", "x"), s("K1", "contradicted")]), "2 of 2 checked items contradicted");
  assert.equal(headline([s("C1", "supported"), s("C2", "inconclusive"), s("C3", "unverifiable")]), "No contradiction in 3 claims, 2 left open");
  assert.equal(headline([s("C1", "supported", "", "x")]), "No contradiction in 1 checked item");
  // Until 2026-12-27 items whose check did not run were counted as checked too.
  assert.equal(headline([s("C1", "contradicted", "", "x"), s("C3", "inconclusive", "The check could not run: no answer", "z")]), "1 of 2 items has numbers that disagree");
  assert.equal(headline([s("C1", "supported", "", "x"), s("R1", "unverifiable")]), "No contradiction in 2 items, 1 left open");
  assert.equal(headline([]), null);
});

test("the code comparison says that paper and code differ, not that a claim is contradicted", () => {
  const c = (id: string, status: "contradicted" | "inconclusive" | "unverifiable") => ({ ...s(id, status), about: "code" as const });
  const list = [c("C1", "contradicted"), c("C2", "inconclusive"), c("C3", "unverifiable")];
  assert.equal(headline(list), "Paper and code differ in 1 of 3 items");
  assert.equal(headline(list.slice(0, 1)), "Paper and code differ in 1 of 1 item");
  assert.equal(headline(list.slice(1)), "2 items to check, no clear difference between paper and code");
  assert.deepEqual(statusCounts(list).map((x) => x.label), ["paper and code differ", "inconclusive", "not found in the code"]);
  // Until 2026-12-31 the title counted small differences like the others while the answer above it listed them apart.
  const small = { ...c("C4", "contradicted"), small: true as const };
  assert.equal(headline([...list, small]), "Paper and code differ in 2 of 4 items, 1 of them small");
  assert.equal(headline([small, list[1]!]), "Paper and code differ in 1 of 2 items, a small difference");
  assert.equal(headline([small, { ...small, claim_id: "C5" }]), "Paper and code differ in 2 of 2 items, all small");
  assert.deepEqual(statusCounts([small, ...list]).map((x) => [x.label, x.tone, x.n]), [["paper and code differ", "bad", 1], ["small point", "warn", 1], ["inconclusive", "warn", 1], ["not found in the code", "muted", 1]]);
  assert.equal(problemsFirst([[small], [list[0]!]]).first, list[0], "a small difference is not the one shown opened when there is another");
  // Joined with a report of the checks, both kinds are counted in the words of the checks.
  assert.equal(headline([s("C1", "contradicted"), c("C2", "contradicted"), s("C3", "supported")]), "2 of 3 claims contradicted");
});

test("the report puts problems before what holds, each kind in paper order, and opens the first one", () => {
  // Until 2026-12-26 the rows were in paper order, so the problems of a long report had to be looked for.
  const { groups, first } = problemsFirst([[s("C1", "supported")], [s("C2", "unverifiable")], [s("C3", "contradicted")], [s("C4", "inconclusive")], [s("C5", "contradicted")]]);
  assert.equal(ids(groups), "C3 C5 C4 C2 C1");
  assert.equal(first?.claim_id, "C3");
});

test("a sentence with several checks is placed by its worst one, which comes first and is opened", () => {
  const { groups, first } = problemsFirst([[s("C1", "inconclusive")], [s("C2", "supported"), s("C3", "contradicted")]]);
  assert.equal(ids(groups), "C3+C2 C1");
  assert.equal(first?.claim_id, "C3");
});

test("a mismatch that leaves significance as printed comes after one that does not", () => {
  const same = s("C1", "contradicted", "t(20) = 2.50 gives p = 0.0212 (two-tailed), which is inconsistent with reported p = .012. Whether it is significant at α = .05 does not change.", "t(20) = 2.50, p = .012");
  assert.match(plainMeaning(same) ?? "", /same side of \.05/);
  assert.equal(ids(problemsFirst([[same], [s("C2", "contradicted")], [s("C3", "inconclusive")]]).groups), "C2 C1 C3");
});

test("a report with nothing to look at opens no row, and the given lists stay as they were", () => {
  const given = [[s("C1", "supported")], [s("C2", "supported")]];
  assert.deepEqual(problemsFirst(given), { groups: given, first: null });
  assert.deepEqual(problemsFirst([]), { groups: [], first: null });
});

test("the counts have the rows' order and colors, and keep a mismatch that changes nothing apart", () => {
  // Until 2026-12-26 the count was red for both kinds, while the row of the second one was amber.
  const same = s("C1", "contradicted", "t(20) = 2.50 gives p = 0.0212 (two-tailed), which is inconsistent with reported p = .012. Whether it is significant at α = .05 does not change.", "t(20) = 2.50, p = .012");
  const list = [s("C0", "supported", "", "x"), same, s("C2", "contradicted", "", "y"), s("C3", "inconclusive"), s("C4", "supported"), s("C5", "contradicted", "", "z")];
  assert.deepEqual(statusCounts(list), [
    { label: "numbers disagree", tone: "bad", n: 2 },
    { label: "numbers disagree, significance unchanged", tone: "warn", n: 1 },
    { label: "inconclusive", tone: "warn", n: 1 },
    { label: "numbers agree", tone: "ok", n: 1 },
    { label: "supported", tone: "ok", n: 1 },
  ]);
  assert.equal(statusTone(same), "warn");
});
