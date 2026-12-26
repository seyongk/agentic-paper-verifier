// Reviewer Desk, the demo caller site on the partner's origin: its files are valid, and its scripted
// model only routes. Each hop is offered what our published network really offers.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { normalizeSchema, validateArgs, validateNetworkDefinition } from "../../../packages/core/src/index.ts";

const DESK = fileURLToPath(new URL("../../peer-methods-critic/public/caller/", import.meta.url));
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const { decide, reportedTest } = await import(`${DESK}scripted-model.js`);
const ours = await json(fileURLToPath(new URL("../public/paper_verifier.network.json", import.meta.url)));
const tool = (name: string) => ({ type: "function", function: { name, ...ours.tools.find((t: any) => t.name === name).function } });
const user = (content: string) => ({ role: "user", content });

test("the caller's network is valid and may call only the verifier", async () => {
  const net = await json(`${DESK}reviewer_desk.network.json`);
  const manifest = await json(`${DESK}agent-manifest.json`);
  const errors = validateNetworkDefinition(net, { frontMan: "reviewer_assistant", links: {} }).issues.filter((i) => i.severity === "error");
  assert.deepEqual(errors, []);
  assert.deepEqual(net.tools[0].tools.map((u: string) => new URL(u).origin), manifest.allowed_peers);
});

test("a printed result becomes check_p_value arguments our published schema accepts", () => {
  const schema = normalizeSchema(tool("check_p_value").function.parameters);
  for (const [text, want] of [
    ["t(58) = 2.10, p = .02", { test: "t", value: "2.10", df1: 58, reported_p: ".02", comparator: "=" }],
    ["t (149) = 1.301, p= 0.044", { test: "t", value: "1.301", df1: 149, reported_p: "0.044", comparator: "=" }],
    ["F(2, 116) = 2.91, p < .05", { test: "F", value: "2.91", df1: 2, df2: 116, reported_p: ".05", comparator: "<" }],
    ["r(58) = −.31, p = .016", { test: "r", value: "-.31", df1: 58, reported_p: ".016", comparator: "=" }],
    ["χ²(2, N = 90) = 6.10, p = .047", { test: "chi2", value: "6.10", df1: 2, reported_p: ".047", comparator: "=" }],
  ] as const) {
    assert.deepEqual(reportedTest(text), want);
    assert.deepEqual(validateArgs(schema, want as any), []);
  }
  for (const bad of ["hello", "t(58, 2) = 2.10, p = .02", "F(2) = 2.91, p < .05", "F(2, 116) = 2.91, p < 0.5e-1", "t(58) = 2.10, p = .5%", "t(58) = 2.10, p = 0.4 × 10^-1"]) assert.equal(reportedTest(bad), null, bad);
});

test("the result in the field is one our real-paper check found in the paper the page names", async () => {
  const page = await readFile(`${DESK}index.html`, "utf8");
  const printed = /<input id="result" value="([^"]+)"/.exec(page)![1]!;
  const doi = /href="https:\/\/doi\.org\/([^"]+)"/.exec(page)![1]!;
  const rows = (await readFile(fileURLToPath(new URL("../public/real-papers.html", import.meta.url)), "utf8")).split("<tr>");
  assert.ok(rows.some((row) => row.includes(`https://doi.org/${doi}"`) && row.includes(`<code>${printed}</code>`)));
  assert.ok(reportedTest(printed));
});

test("each hop calls the next tool, and the answer is the tool's own text", () => {
  const ask = "t(58) = 2.10, p = .02";
  const partner = { type: "function", function: { name: "paper_verifier", description: "Hand off to the paper_verifier network", parameters: { type: "object", required: ["request"] } } };
  assert.deepEqual(decide({ messages: [user(ask)], tools: [partner] }), { call: "paper_verifier", args: { request: ask } });
  assert.deepEqual(decide({ messages: [user(ask)], tools: [tool("claim_extractor"), tool("evidence_verifier"), partner] }), { call: "evidence_verifier", args: { claims: ask } });
  assert.equal(decide({ messages: [user(ask)], tools: [tool("check_p_value")] }).call, "check_p_value");
  const explained = "t(58) = 2.10 gives p = 0.0401, inconsistent with reported p = .02.";
  assert.equal(decide({ messages: [user(ask), { role: "tool", content: JSON.stringify({ explanation: explained }) }], tools: [tool("check_p_value")] }).text, explained);
  const wrapped = JSON.stringify({ cruse: 1, text: JSON.stringify({ cruse: 1, text: explained }) });
  assert.equal(decide({ messages: [user(ask), { role: "tool", content: wrapped }], tools: [partner] }).text, explained);
});
