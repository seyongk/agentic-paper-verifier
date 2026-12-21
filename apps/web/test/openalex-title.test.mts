// A title search on OpenAlex returns the closest works, not the paper: the action must not report
// another paper's record (its retraction status, its venue) as this one's.
import assert from "node:assert/strict";
import test from "node:test";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";

const work = (title: string, retracted = false, type = "article") => ({ id: "https://openalex.org/W1", title, type, publication_year: 2024, cited_by_count: 3, is_retracted: retracted, primary_location: { source: { display_name: "A Journal" } } });
const lookupWith = (results: unknown[]) => {
  const urls: string[] = [];
  const fetch = (async (u: RequestInfo | URL) => (urls.push(String(u)), new Response(JSON.stringify({ results })))) as typeof globalThis.fetch;
  const action = createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {}, fetch }).find((a) => a.name === "lookup_scholarly_record")!;
  return { urls, run: (title: string) => action.handler({ title }, { signal: new AbortController().signal } as never) };
};

test("a title search does not take the first hit as the paper", async () => {
  const { run } = lookupWith([work("The impact of a brief mindfulness training on interoception", true)]);
  const r = (await run("Breathing and recall")) as { outcome: string; data: { found: boolean; note: string } };
  assert.equal(r.outcome, "succeeded");
  assert.equal(r.data.found, false);
  assert.match(r.data.note, /another work/);
});

test("a title search takes the result whose title has the same words", async () => {
  const { run, urls } = lookupWith([work("Breathing, memory and sleep"), work("Breathing <i>and</i> Recall.", true)]);
  const r = (await run("breathing & recall")) as { data: { found: boolean; title: string; is_retracted: boolean } };
  assert.equal(r.data.found, true);
  assert.equal(r.data.title, "Breathing <i>and</i> Recall.");
  assert.equal(r.data.is_retracted, true);
  assert.match(urls[0]!, /per-page=10/);
});

test("a title with no words is refused", async () => {
  const { run } = lookupWith([work("x")]);
  assert.equal(((await run(" — ")) as { outcome: string }).outcome, "failed");
});

// Real cases (OpenAlex, 2026-12-21): LaCour 2014's top exact match is its trial registration,
// not retracted; Wakefield 1998's retracted record is titled "RETRACTED: …".
test("a title match never reports another work's \"not retracted\"", async () => {
  const { run } = lookupWith([work("When contact changes minds: An experiment on transmission of support for gay equality", false, "study-registration")]);
  const r = (await run("When contact changes minds: an experiment on transmission of support for gay equality")) as { data: { found: boolean; is_retracted: unknown; matched_by: string; note: string } };
  assert.equal(r.data.found, true);
  assert.equal(r.data.is_retracted, null);
  assert.equal(r.data.matched_by, "title");
  assert.match(r.data.note, /known only by its DOI/);
});

test("a retracted copy marked in its title is preferred over a same-titled letter", async () => {
  const t = "Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children";
  const { run } = lookupWith([work(t, false, "letter"), work(`RETRACTED: ${t}`, true), work(`${t} (Retracted article. See vol 375, pg 445, 2010)`, true)]);
  const r = (await run(t)) as { data: { is_retracted: unknown; note: string } };
  assert.equal(r.data.is_retracted, true);
  assert.match(r.data.note, /3 works share it/);
});
