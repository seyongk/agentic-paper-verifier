// The suggested questions showed only in an empty conversation, so after the first answer nothing
// led on to the calls to other sites; a stopped run left an empty pane.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { nextQuestions } from "../src/lib/samples.ts";
import type { ChatEntry } from "../src/session.ts";

const network = JSON.parse(readFileSync(new URL("../public/paper_verifier.network.json", import.meta.url), "utf8"));
const samples: string[] = network.metadata.sample_queries;
const [whole, , , critic, , desk] = samples as [string, string, string, string, string, string];
let n = 0;
const entry = (role: ChatEntry["role"], text: string, more: Partial<ChatEntry> = {}): ChatEntry => ({ id: String(n++), role, text, ...(role === "user" && { paperId: "p" }), ...more });
const answered = (q: string) => [entry("user", q), entry("assistant", "…")];

test("after the whole check, the questions to other sites are offered", () => {
  assert.match(critic, /methods critic/);
  assert.match(desk, /Replication Desk/);
  assert.deepEqual(nextQuestions(samples, answered(whole), "p"), [critic, desk]);
  assert.deepEqual(nextQuestions(samples, [...answered(whole), ...answered(critic)], "p"), [desk, samples[1]]);
  assert.deepEqual(nextQuestions(samples, samples.flatMap(answered), "p"), []);
});

test("a question without an answer, or asked about another paper or by another site, is offered", () => {
  assert.deepEqual(nextQuestions(samples, answered(samples[1]!), "p"), [whole, critic], "the whole check first");
  // On the shared free model the code question stands first in the list; the whole check still leads what comes next.
  const code = "Does the analysis code match what the Methods section says?";
  assert.deepEqual(nextQuestions([code, ...samples], answered(code), "p"), [whole, critic]);
  assert.equal(nextQuestions(samples, [entry("user", whole), entry("error", "Stopped.")], "p")[0], whole);
  assert.deepEqual(nextQuestions(samples, [entry("user", desk), entry("error", "Stopped.")], "p"), [desk, whole], "the stopped one first");
  assert.equal(nextQuestions(samples, answered(whole), "another")[0], whole);
  assert.equal(nextQuestions(samples, [entry("user", whole, { caller: "https://a.example" }), entry("assistant", "…", { caller: "https://a.example" })], "p")[0], whole);
});
