import type { PaperDocument } from "@apv/core/verifier";
import { agentLabeller, readAgentText, readResult, logRows } from "../../../apps/web/src/lib/trace.ts";
let fail = 0, n = 0;
const eq = (name: string, got: unknown, want: unknown) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) { fail++; console.log(`FAIL ${name}\n  got:  ${JSON.stringify(got)}\n  want: ${JSON.stringify(want)}`); } };
const ok = (name: string, cond: boolean, info = "") => { n++; if (!cond) { fail++; console.log(`FAIL ${name} ${info}`); } };

// A live model wrote "This page (evidence_verifier)" and "evidence_verifier (this page):" in answers to a visitor (2026-12-30).
const label = agentLabeller(null);
eq("agents by their labels", label("This page (evidence_verifier) agrees. **evidence_verifier (this page)**: so does replication_desk."), "This page (Evidence & Code Verifier) agrees. **Evidence & Code Verifier (this page)**: so does Replication Desk.");
eq("other names stay", label("my_code_reader, code_readers and `check_p_value`"), "my_code_reader, code_readers and `check_p_value`");
const withCode: PaperDocument = { id: "p", title: "", sections: [], source: { kind: "pasted" }, code: [{ path: "analysis.R", language: "r", content: "drop_na(code_reader)" }] };
eq("a name that the paper's own code uses stays", agentLabeller(withCode)("evidence_verifier: line 1 drops `code_reader`."), "Evidence & Code Verifier: line 1 drops `code_reader`.");
eq("a name that the visitor asks about stays", agentLabeller(null, ["Does it delete code_reader?"])("It never deletes `code_reader`, says evidence_verifier."), "It never deletes `code_reader`, says Evidence & Code Verifier.");

// Agent text: only this site's claim and verdict lists are counted; everything else stays as written.
eq("fenced verdicts", readAgentText("```json\n[{\"claim_id\":\"C1\",\"status\":\"supported\"},{\"claim_id\":\"C2\",\"status\":\"contradicted\"}]\n```"), "2 verdicts: 1 supported, 1 contradicted");
eq("number verdicts use the report's labels", readAgentText('[{"claim_id":"C1","status":"contradicted","checks":"t(58) = 2.10, p = .02"},{"claim_id":"C2","status":"supported","checks":"r(58) = -.31"},{"claim_id":"K1","status":"contradicted"}]'), "3 verdicts: 1 with numbers that disagree, 1 with numbers that agree, 1 contradicted");
eq("fence tag case", readAgentText("```JSON\n[{\"claim_id\":\"C1\",\"status\":\"inconclusive\"}]\n```"), "1 verdict: 1 inconclusive");
eq("claims", readAgentText('[{"id":"C1","text":"x","kind":"quantitative"},{"id":"C2","text":"y","kind":"methodological"}]'), "2 claims: 1 quantitative, 1 methodological");
eq("claim with another kind stays text", readAgentText('[{"id":"n1","text":"Call Bob","kind":"reminder"}]'), '[{"id":"n1","text":"Call Bob","kind":"reminder"}]');
eq("status array stays text", readAgentText('[{"claim_id":"C1","status":["supported"]}]'), '[{"claim_id":"C1","status":["supported"]}]');
eq("claim without kind stays text", readAgentText('[{"id":"C1","text":"x"}]'), '[{"id":"C1","text":"x"}]');
eq("other status list stays text", readAgentText('[{"id":1,"text":"bug","status":"open"}]'), '[{"id":1,"text":"bug","status":"open"}]');
eq("verdict with unknown status stays text", readAgentText('[{"claim_id":"C1","status":"ok"}]'), '[{"claim_id":"C1","status":"ok"}]');
eq("numbers as written", readAgentText('{"mean": 20.40, "id": 12345678901234567890}'), '{"mean": 20.40, "id": 12345678901234567890}');
eq("prose with brackets", readAgentText("[Note] the design is weak.\nSee threats."), "[Note] the design is weak. See threats.");
eq("bad json stays text", readAgentText("{not json"), "{not json");
for (const [name, text] of [
  ["many newlines in a fence", "```" + "\n".repeat(4000) + "x"],
  ["fence then newlines", "```json" + "\n".repeat(4000)],
  ["spaces", " ".repeat(20000) + "x"],
] as const) {
  const t0 = performance.now();
  readAgentText(text);
  const ms = performance.now() - t0;
  ok(`fast: ${name}`, ms < 50, `${ms.toFixed(1)} ms`);
}

// Tool results: prose for this site's own tools, picked by name; JSON for any other tool.
const R = (tool: string | null, result: unknown, outcome = "succeeded") => readResult(result as never, tool, outcome);
const env = (data: unknown) => ({ outcome: "succeeded", data });
eq("failed outcome", R("read_code_file", { outcome: "failed", data: "No code file \"x.py\". Files: analysis/main.py." }, "failed"), 'failed: No code file "x.py". Files: analysis/main.py.');
eq("receipt wins", R("publish_report", { outcome: "succeeded", data: { published: true }, receipt: "Report shown\non the page." }), "Report shown on the page.");
eq("empty receipt", R("publish_report", { outcome: "succeeded", data: { published: true }, receipt: "" }), '{"published":true}');
eq("stats explanation", R("check_p_value", env({ recomputedP: 0.03, consistent: false, explanation: "p = .03, not < .01." })), "p = .03, not < .01.");
eq("empty explanation", R("grim_check", { consistent: true, explanation: "" }), '{"consistent":true,"explanation":""}');
eq("message is not special", R(null, { message: "hello", items: 3 }), '{"message":"hello","items":3}');
eq("found record", R("lookup_scholarly_record", env({ found: true, title: "A study", year: 2021, venue: "J. X", cited_by_count: 3, is_retracted: true })), "Found “A study”, J. X, 2021, cited 3 times, retracted");
eq("cited once", R("lookup_scholarly_record", env({ found: true, title: "T", cited_by_count: 1, is_retracted: false })), "Found “T”, cited 1 time, not retracted");
eq("not retracted", R("lookup_scholarly_record", { found: true, title: "T", year: null, venue: null, cited_by_count: null, is_retracted: false }), "Found “T”, not retracted");
eq("matched by title", R("lookup_scholarly_record", { found: true, title: "T", is_retracted: null, matched_by: "title", note: "Matched by title only" }), "Found by title only “T”, retraction status unknown, may be another work with this title");
eq("retraction unknown", R("lookup_scholarly_record", { found: true, title: null, year: 2020, venue: "", cited_by_count: 0, is_retracted: null }), "Found a record, 2020, cited 0 times, retraction status unknown");
eq("not found bare", R("lookup_scholarly_record", env({ found: false })), "No record found");
eq("not found note", R("lookup_scholarly_record", env({ found: false, note: "OpenAlex has no record for this DOI." })), "OpenAlex has no record for this DOI.");
eq("section", R("read_paper_section", env({ section_id: "r", heading: "3 Results", text: "a b  c\nd" })), "Section “3 Results”, 4 words");
const words = Array.from({ length: 4000 }, (_, i) => `word${i}`).join(" ");
const cutText = words.slice(0, 12000);
eq("section whole at 12000", R("read_paper_section", env({ section_id: "t", heading: "Text", text: cutText })), `Section “Text”, ${cutText.split(" ").length} words`);
eq("section first part", R("read_paper_section", env({ section_id: "t", heading: "Text", text: "a b c", offset: 0, total_chars: 30512, next_offset: 5 })), "Section “Text”, characters 1–5 of 30,512 (3 words)");
eq("section later part", R("read_paper_section", env({ section_id: "t", heading: "Text", text: " d e", offset: 12000, total_chars: 12004 })), "Section “Text”, characters 12,001–12,004 of 12,004 (2 words)");
eq("search", R("search_paper", env([{ sectionId: "m", heading: "2 Methods", passage: "p", score: 1 }, { sectionId: "m", heading: "2 Methods", passage: "q", score: 0.5 }])), "2 passages from “2 Methods”");
eq("search two sections", R("search_paper", [{ sectionId: "a", heading: "Intro", passage: "p" }, { sectionId: "b", passage: "q" }]), "2 passages from “Intro”, “b”");
eq("search empty", R("search_paper", env([])), "No matching passages");
eq("other empty list", R(null, env([])), "[]");
eq("outline", R("get_paper_outline", env({ title: "T", sections: [{ id: "a" }, { id: "b" }, { id: "c" }], codeFiles: ["a.py"] })), "“T”: 3 sections, 1 code file");
const number = (src: string) => src.split("\n").map((l, i) => `${String(i + 1).padStart(3)}  ${l}`).join("\n");
const code = (content: string) => R("read_code_file", env({ path: "a.py", language: "python", content }));
eq("code file", code(number("x\ny")), "a.py, 2 lines");
eq("code file ending in newline", code(number("x\ny\n")), "a.py, 2 lines");
eq("code file ending in blank line", code(number("x\n\n")), "a.py, 2 lines");
eq("empty code file", code(number("")), "a.py, 0 lines");
eq("code file of exactly 16,000 characters is whole", code(number("x".repeat(15995))), "a.py, 1 line");
eq("code file part", R("read_code_file", env({ path: "a.py", language: "python", content: "429  x", first_line: 1, last_line: 429, total_lines: 2000, next_line: 430, part_starts: [1, 430] })), "a.py, lines 1–429 of 2,000");
eq("code file cut line", R("read_code_file", env({ path: "w.py", language: "python", content: "  2  y", first_line: 2, last_line: 2, total_lines: 3, next_line: 3, part_starts: [1, 2, 3], line_cut_short: 2 })), "w.py, line 2 of 3, line 2 cut short");
eq("mcp issues", R("list_issues", [{ id: 1, title: "bug", status: "open" }]), '[{"id":1,"title":"bug","status":"open"}]');
eq("partner found", R(null, env({ found: true, name: "Ada" })), '{"found":true,"name":"Ada"}');
eq("partner code-like", R(null, env({ path: "src/big.c", language: "c", content: "x".repeat(16100) })).startsWith('{"path":"src/big.c"'), true);
eq("unknown own tool", R("check_power", env({ explanation: "x" })), '{"explanation":"x"}');
eq("numbers kept", R(null, env({ mean: 20.4 })), '{"mean":20.4}');
eq("string result", R("evidence_verifier", '[{"claim_id":"C1","status":"supported"}]'), "1 verdict: 1 supported");
eq("outcome field of another meaning", R(null, { outcome: "won", data: 1 }), '{"outcome":"won","data":1}');
eq("scalar", R(null, 42), "42");

// Log rows.
const ref = { runId: "r", invocationId: "i", parentInvocationId: null, networkOrigin: "http://localhost:5173", network: "paper_verifier", agent: "synthesis_agent", depth: 1 };
const cut = JSON.stringify({ claims: JSON.stringify([{ id: "C1", kind: "quantitative", text: "t" }]), max: 3, none: [], empty: {}, ids: [1, 2], findings: "x".repeat(3000) }, null, 2).slice(0, 2000) + "…";
const main = { origin: "http://localhost:5173" } as never;
const peer = { ...ref, networkOrigin: "https://peer.example", agent: "helper" };
const events = [
  { type: "agent.started", runId: "r", t: 0, ref, input: cut },
  { type: "agent.completed", runId: "r", t: 1, ref, output: "Done.\n\nMean 20.40." },
  { type: "tool.completed", runId: "r", t: 2, ref, callId: "c", tool: "read_paper_section", outcome: "succeeded", result: { outcome: "succeeded", data: { section_id: "m", heading: "2 Methods", text: "a b  c" } } },
  { type: "tool.called", runId: "r", t: 3, ref, callId: "d", tool: "git_commit", kind: "peer_network", args: { repo_path: "/r", message: "fix", amend: false } },
  { type: "tool.completed", runId: "r", t: 4, ref, callId: "e", tool: "read_code_file", outcome: "failed", result: { outcome: "failed", data: "No code file." } },
  { type: "agent.started", runId: "r", t: 5, ref, input: JSON.stringify({ claims: '[{"x": 20.40}]' }, null, 2) },
  { type: "agent.started", runId: "r", t: 6, ref, input: "Check the methods." },
  { type: "tool.completed", runId: "r", t: 7, ref: peer, callId: "f", tool: "lookup_scholarly_record", outcome: "succeeded", result: { outcome: "succeeded", data: { found: true, name: "Ada" } } },
  { type: "tool.called", runId: "r", t: 8, ref, callId: "g", tool: "website_get_paper_outline", kind: "site_action", args: {} },
  { type: "agent.completed", runId: "r", t: 9, ref, output: "" },
  { type: "tool.completed", runId: "r", t: 10, ref, callId: "h", tool: "claim_extractor", outcome: "succeeded", result: "" },
] as never[];
const rows = logRows(events, main);
eq("cut args row", rows[0]!.detail, "claims: 1 claim: 1 quantitative · max: 3 · none: [] · empty: {} · ids: … · findings: …");
eq("agent input data is raw", rows[0]!.data, cut);
eq("prose output row", rows[1]!.detail, "Done. Mean 20.40.");
eq("prose output data", rows[1]!.data, "Done.\n\nMean 20.40.");
eq("section row", rows[2]!.detail, "Section “2 Methods”, 3 words");
eq("argument object", rows[3]!.detail, "repo_path: /r · message: fix · amend: false");
eq("failed result tone", [rows[4]!.tone, rows[4]!.detail], ["warn", "failed: No code file."]);
eq("string arg numbers", rows[5]!.detail, 'claims: [{"x": 20.40}]');
eq("plain input", rows[6]!.detail, "Check the methods.");
eq("partner tool shows JSON", rows[7]!.detail, '{"found":true,"name":"Ada"}');
eq("no-argument call has no data", [rows[8]!.detail, "data" in rows[8]!], ["", false]);
eq("empty output has no data", "data" in rows[9]!, false);
eq("empty result has no data", "data" in rows[10]!, false);
eq("cached rows", logRows(events, main)[2] === rows[2], true);
eq("cache resets with network", logRows(events, { origin: "http://localhost:5173" } as never)[2] === rows[2], false);
eq("no network: no prose", logRows(events, null)[2]!.detail, '{"section_id":"m","heading":"2 Methods","text":"a b  c"}');
const big = Array.from({ length: 4000 }, () => ({ type: "tool.completed", runId: "r", t: 1, ref, callId: "c", tool: "t", outcome: "succeeded", result: "```" + "\n".repeat(3000) + "x" })) as never[];
let t0 = performance.now();
logRows(big, null);
const first = performance.now() - t0;
t0 = performance.now();
logRows(big, null);
const again = performance.now() - t0;
ok("big log first pass", first < 1500, `${first.toFixed(0)} ms`);
ok("big log cached pass", again < 50, `${again.toFixed(0)} ms`);
console.log(fail ? `${fail} of ${n} FAILED` : `ALL PASS (${n})`);
process.exit(fail ? 1 : 0);
