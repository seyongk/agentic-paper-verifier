// Turns a stored page run (page-run.mjs) into the recording the page replays without a key.
//
//   node scripts/eval/make-recording.mjs RUN.json PAPER_DIR META.json > apps/web/src/demo/recorded-run.json
//
// PAPER_DIR  the folder the run was given: {paper.txt, code/}
// META.json  what the page prints about the paper: {id, title, venue, year, doi, source}
//
// It runs the published network on the paper and gives each request the reply that the stored run got to
// the same request: same system prompt (the date aside), same message, same tools. It stops when a request has none,
// so a recording never holds a reply to something else. Hidden reasoning is not stored. The recording of
// 2026-12-26 was made with the network of commit 70e7d5c: to make it again, run this script there.
import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { AgentRuntime, ScriptedRouter, loadNetwork, loadSite, resolveLimits } from "../../packages/core/src/index.ts";
import { createVerifierActions, VERIFIER_ACTIONS } from "../../packages/core/src/verifier/index.ts";
import { requestHash, undated } from "../../apps/web/src/demo/request-hash.ts";
import { readPaperFolder } from "./paper-folder.mjs";

const [runFile, dir, metaFile] = process.argv.slice(2);
if (!metaFile) {
  console.error("make-recording.mjs RUN.json PAPER_DIR META.json");
  process.exit(2);
}
const stored = JSON.parse(await readFile(runFile, "utf8"));
if (!stored.finished) throw new Error("The stored run did not finish.");
const { sections, code } = await readPaperFolder(dir);
const paper = { ...JSON.parse(await readFile(metaFile, "utf8")), sections, code };

const ORIGIN = new URL(stored.settings.site).origin;
const PUBLIC = new URL("../../apps/web/public/", import.meta.url);
// The model is told the address of the partner site, so it is the published one; nothing is loaded from it.
const files = async (input) => {
  const url = String(input);
  if (url === `${ORIGIN}/links.json`) return new Response(JSON.stringify({ version: 1, networks: { paper_verifier: { methods_critic: "https://apv-methods-critic.pages.dev/methods_critic" } } }));
  return url.startsWith(`${ORIGIN}/`) ? new Response(await readFile(new URL(url.slice(ORIGIN.length + 1), PUBLIC), "utf8")) : new Response("", { status: 404 });
};
const site = await loadSite(`${ORIGIN}/`, files);
const network = await loadNetwork(site, "paper_verifier", { fetch: files, siteActions: new Set(VERIFIER_ACTIONS), codedTools: true });

// The router adds a line on effort to the last message; everything else has to be the same.
const EFFORT = "\n\n{reasoning effort: efficient}";
const same = (request, body) => {
  const sent = undated(body.messages);
  const last = sent.at(-1);
  if (last.role === "user" && last.content.endsWith(EFFORT)) sent[sent.length - 1] = { ...last, content: last.content.slice(0, -EFFORT.length) };
  return isDeepStrictEqual(undated(request.messages), sent) && isDeepStrictEqual(request.tools ?? [], body.tools ?? []);
};
/** Each stored request answers one request. */
const unused = [...stored.requests];

const start = stored.requests[0].started;
const round = (n) => Math.round(n * 10) / 10;
const replies = [];
const router = new ScriptedRouter(
  async (request) => {
    const [r] = unused.splice(unused.findIndex((x) => same(request, x.body)) >>> 0, 1);
    if (!r) throw new Error(`No stored request is the same as this one: ${request.messages[0].content.slice(0, 80)}`);
    const events = r.raw.split(/\r?\n/).flatMap((l) => (/^data: ?\{/.test(l) ? [JSON.parse(l.slice(l.indexOf("{")))] : []));
    const deltas = events.map((e) => e.choices?.[0]?.delta ?? {});
    const text = deltas.map((d) => d.content ?? "").join("");
    const calls = [];
    for (const c of deltas.flatMap((d) => d.tool_calls ?? [])) {
      const call = (calls[c.index] ??= { id: c.id, name: "", arguments: "" });
      call.name += c.function?.name ?? "";
      call.arguments += c.function?.arguments ?? "";
    }
    // The time of each piece was not kept, so the first word is placed by its share of the pieces.
    const first = Math.max(0, deltas.findIndex((d) => d.content || d.tool_calls)) / deltas.length;
    const toolCalls = calls.map((c) => ({ ...c, arguments: JSON.parse(c.arguments) }));
    replies.push({
      agent: network.definition.tools.find((a) => a.instructions && request.messages[0].content.startsWith(a.instructions.slice(0, 60)))?.name ?? "verification_lead",
      request: await requestHash(request),
      ...(text ? { text } : {}),
      ...(toolCalls.length ? { toolCalls } : {}),
      sent: round(r.started - start),
      firstWord: round(r.started - start + (r.ended - r.started) * first),
      ended: round(r.ended - start),
    });
    return { ...(text ? { text } : {}), ...(toolCalls.length ? { toolCalls } : {}) };
  },
  { thinkMs: 0, chunkDelayMs: 0 },
);
let reports = 0;
const runtime = new AgentRuntime({
  pageOrigin: ORIGIN,
  router,
  consent: { request: async (r) => Promise.reject(new Error(`asked: ${r.purpose}`)) },
  limits: resolveLimits(),
  actions: createVerifierActions({ origin: ORIGIN, getPaper: () => paper, onReport: () => reports++, fetch: files }),
  peerPolicy: site.manifest.peer_policy,
  allowedPeers: [],
  fetch: files,
  codedTools: { run: async () => Promise.reject(new Error("no statistics tool is needed")) },
  onEvent: () => {},
});
const result = await runtime.run({ network, input: stored.settings.question });
if (result.status !== "completed" || reports !== 1 || unused.length) throw new Error(`The recording does not play to the end: ${result.error?.message ?? `${unused.length} stored requests were not made`}`);
const run = { question: stored.settings.question, model: stored.settings.model, via: "openrouter.ai", at: stored.at, site: ORIGIN, seconds: stored.seconds, replies };
console.log(JSON.stringify({ paper, run }, null, 1));
