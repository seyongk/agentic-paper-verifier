// The §6 tab describes the published network in words; keep its agent count and its sample
// questions in step with paper_verifier.network.json.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const src = await readFile(new URL("../src/components/InteropChecks.tsx", import.meta.url), "utf8");
const net = JSON.parse(await readFile(new URL("../public/paper_verifier.network.json", import.meta.url), "utf8"));
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const llm = (net.tools as Array<Record<string, unknown>>).filter((t) => typeof t["instructions"] === "string").length;
const said = /one network of (\w+) LLM agents/.exec(src)?.[1];
let failed = 0;
try {
  assert.equal(said, WORDS[llm], `InteropChecks says "${said} LLM agents"; the network has ${llm}`);
  for (const q of src.matchAll(/onAsk\("([^"]+)"\)/g)) assert.ok((net.metadata.sample_queries as string[]).includes(q[1]!), `button question is not a sample query: ${q[1]}`);
  console.log("PASS §6 tab text matches the network");
} catch (e) {
  failed++;
  console.log("FAIL", (e as Error).message);
}
process.exit(failed ? 1 : 0);
