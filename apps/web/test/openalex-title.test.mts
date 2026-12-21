// A title search on OpenAlex returns the closest works, not the paper: the action must not report
// another paper's record (its retraction status, its venue) as this one's.
import assert from "node:assert/strict";
import test from "node:test";
import { createVerifierActions } from "../../../packages/core/src/verifier/index.ts";
import { DEMO_PAPER } from "../src/demo/paper.ts";
import { readResult } from "../src/lib/trace.ts";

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
  const { run, urls } = lookupWith([work("Breathing, memory and sleep in young adults"), work("Breathing <i>and</i> Recall in Young Adults.", true)]);
  const r = (await run("breathing & recall in young adults")) as { data: { found: boolean; title: string; is_retracted: boolean } };
  assert.equal(r.data.found, true);
  assert.equal(r.data.title, "Breathing <i>and</i> Recall in Young Adults.");
  assert.equal(r.data.is_retracted, true);
  assert.match(urls[0]!, /per-page=10/);
});

test("a title with no words is refused", async () => {
  const { run } = lookupWith([work("x")]);
  assert.equal(((await run(" — ")) as { outcome: string }).outcome, "failed");
});

// Real cases (OpenAlex, 2026-12-21): LaCour 2014's top exact match is its trial registration,
// not retracted. Wakefield 1998 has a flagged record titled "RETRACTED: …", an unflagged copy titled
// "… (Retracted article. …)", a retraction notice "Retraction—…" and a letter with the same title.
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
  const records = [work(t, false, "letter"), work(`Retraction\u2014${t}`, false, "retraction"), work(`${t} (Retracted article. See vol 375, pg 445, 2010)`, false), work(`RETRACTED: ${t}`, true)];
  for (const results of [records, records.slice(0, 3)]) {
    const { run } = lookupWith(results);
    const r = (await run(t)) as { data: { is_retracted: unknown; note: string } };
    assert.equal(r.data.is_retracted, true, `${results.length} records`);
    assert.match(r.data.note, /a work with this title is retracted/);
  }
});

// A short, common title can belong to several papers, one of them retracted: the retraction must
// not be lent to this one (judge-view review, 2026-12-21).
test("a retraction is not reported when an unretracted article shares the title", async () => {
  const { run } = lookupWith([{ ...work("Mindfulness and memory", true), publication_year: 2015 }, { ...work("Mindfulness and memory"), publication_year: 2023 }]);
  const r = (await run("Mindfulness and memory")) as { data: Record<string, unknown> };
  assert.equal(r.data["is_retracted"], null);
  assert.match(String(r.data["note"]), /says nothing about whether this paper was retracted/);
  assert.ok(!("title" in r.data) && !("venue" in r.data), "neither record's title or venue is reported as this paper's");
  assert.match(readResult({ outcome: "succeeded", data: r.data } as never, "lookup_scholarly_record", "succeeded"), /^2 works on OpenAlex share this title/);
  for (const type of ["preprint", "review", "book-chapter"]) {
    const { run: other } = lookupWith([{ ...work("Mindfulness and memory", true), publication_year: 2015 }, { ...work("Mindfulness and memory", false, type), publication_year: 2023 }]);
    assert.equal(((await other("Mindfulness and memory")) as { data: { is_retracted: unknown } }).data.is_retracted, null, `a ${type} disputes it`);
  }
});

test("with a year, only works from within a year of it count", async () => {
  const action = (results: unknown[]) => createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: (async () => new Response(JSON.stringify({ results }))) as typeof globalThis.fetch }).find((a) => a.name === "lookup_scholarly_record")!;
  const both = [{ ...work("Mindfulness and memory", true), publication_year: 2015 }, { ...work("Mindfulness and memory"), publication_year: 2023 }];
  const ctx = { signal: new AbortController().signal } as never;
  const own = (await action(both).handler({ title: "Mindfulness and memory", year: 2016 }, ctx)) as { data: { is_retracted: unknown; year: number } };
  assert.equal(own.data.is_retracted, true);
  assert.equal(own.data.year, 2015);
  const other = (await action(both).handler({ title: "Mindfulness and memory", year: 2023 }, ctx)) as { data: { is_retracted: unknown; year: number } };
  assert.equal(other.data.is_retracted, null);
  assert.equal(other.data.year, 2023);
  const asText = (await action(both).handler({ title: "Mindfulness and memory", year: "2016" }, ctx)) as { data: { is_retracted: unknown } };
  assert.equal(asText.data.is_retracted, true, "a year given as text counts");
  const undated = [{ ...work("Mindfulness and memory", true), publication_year: 2015 }, { ...work("Mindfulness and memory"), publication_year: undefined }];
  assert.equal(((await action(undated).handler({ title: "Mindfulness and memory", year: 2015 }, ctx)) as { data: { is_retracted: unknown } }).data.is_retracted, null, "a rival with no year still disputes it");
  const none = (await action(both).handler({ title: "Mindfulness and memory", year: 2019 }, ctx)) as { data: { found: boolean; note: string } };
  assert.equal(none.data.found, false);
  assert.match(none.data.note, /from within a year of 2019/);
});

test("a short title with no year does not lend a retraction, and a bad year is named", async () => {
  const ctx = { signal: new AbortController().signal } as never;
  const action = (results: unknown[]) => createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: (async () => new Response(JSON.stringify({ results }))) as typeof globalThis.fetch }).find((a) => a.name === "lookup_scholarly_record")!;
  const lone = [{ ...work("Mindfulness and memory", true), publication_year: 2015 }];
  const short = (await action(lone).handler({ title: "Mindfulness and memory" }, ctx)) as { data: Record<string, unknown> };
  assert.equal(short.data["is_retracted"], null);
  assert.ok(!("title" in short.data));
  assert.match(String(short.data["note"]), /too short to tell/);
  const bad = (await action(lone).handler({ title: "Mindfulness and memory", year: "c. 2015" }, ctx)) as { data: Record<string, unknown> };
  assert.match(String(bad.data["note"]), /The year given \("c\. 2015"\) is not a year and was ignored/);
});

test("a retraction notice alone does not lend its year or venue", async () => {
  const t = "Ileal-lymphoid-nodular hyperplasia, non-specific colitis, and pervasive developmental disorder in children";
  const ctx = { signal: new AbortController().signal } as never;
  const results = [work(t, false, "letter"), { ...work(`Retraction\u2014${t}`, false, "retraction"), publication_year: 2010 }];
  const a = createVerifierActions({ origin: "https://site.example", getPaper: () => DEMO_PAPER, onReport: () => {}, fetch: (async () => new Response(JSON.stringify({ results }))) as typeof globalThis.fetch }).find((x) => x.name === "lookup_scholarly_record")!;
  const r = (await a.handler({ title: t }, ctx)) as { data: Record<string, unknown> };
  assert.equal(r.data["is_retracted"], true);
  assert.ok(!("year" in r.data) && !("venue" in r.data));
  assert.match(String(r.data["note"]), /retraction notice/);
});
