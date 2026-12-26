#!/usr/bin/env node
// How many of the sites on the Open Agentic Web Challenge's list (agentic_websites.md of the spec
// repository) this runtime can work with. For each site, a blank page on this computer loads the
// published networks with packages/core and asks the site's action bridge which read-only actions
// it shares with any page. No agent and no action is run, and no model is called.
//
//   npm run build -w @apv/core
//   PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs CHROME=/path/to/chrome \
//     node scripts/interop-sweep.mjs agentic_websites.md result.json
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [, , list, out] = process.argv;
const { PLAYWRIGHT_CORE: playwright, CHROME: chrome } = process.env;
if (!list || !out || !playwright || !chrome) {
  console.error("Usage: PLAYWRIGHT_CORE=... CHROME=... node scripts/interop-sweep.mjs <agentic_websites.md> <result.json>");
  process.exit(1);
}
const url = (cell = "") => /https?:\/\/[^)>\s\]]+/.exec(cell)?.[0] ?? null;
const rows = (await readFile(list, "utf8")).split("\n").filter((l) => l.startsWith("|")).slice(2).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
const sites = rows.map((r) => ({ name: r[1], url: url(r[0]), agent: url(r[4]) })).filter((s) => s.url || s.agent);

const dist = fileURLToPath(new URL("../packages/core/dist/", import.meta.url));
const server = createServer(async (req, res) => {
  const path = resolve(dist, `.${new URL(req.url, "http://localhost").pathname}`);
  const js = path.startsWith(dist) && path.endsWith(".js") ? await readFile(path).catch(() => null) : null;
  res.writeHead(200, { "content-type": js ? "text/javascript" : "text/html" }).end(js ?? "<!doctype html><title>sweep</title>");
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const page0 = `http://localhost:${server.address().port}/`;

/** Runs in the page. */
async function look({ url, agent }) {
  const core = await import("/index.js");
  const signal = AbortSignal.timeout(60_000);
  // Where the manifest may be: beside the agent file or the page, then at the root of either.
  const folders = [agent, url].filter(Boolean).map((u) => new URL(/\.\w+$/.test(new URL(u).pathname) || u === agent ? "." : `${new URL(u).pathname.replace(/\/*$/, "/")}`, u).href);
  let site;
  for (const base of new Set([...folders, ...folders.map((f) => new URL("/", f).href)])) site ??= await core.loadSite(base, fetch.bind(window), signal).catch(() => undefined);
  if (!site) return { manifest: false };
  const networks = [];
  for (const { name } of site.manifest.networks) networks.push(await core.loadNetwork(site, name, { signal, codedTools: true }).catch(() => null));
  const loaded = networks.filter(Boolean);
  const bridge = loaded.find((n) => n.bridge)?.bridge;
  const shared = bridge ? await new core.SharedActionsClient(core.openFrameBridge).list(bridge.url, signal).then((l) => l.map((a) => a.name).filter((n) => bridge.agentTools.includes(n)), (e) => ({ error: e.message })) : null;
  return { manifest: true, base: site.siteBase, networks: networks.length, loaded: loaded.length, shared };
}

const { chromium } = await import(pathToFileURL(resolve(playwright)).href);
const browser = await chromium.launch({ executablePath: chrome });
const results = [];
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < sites.length) {
    const s = sites[next++];
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(page0);
      results.push({ ...s, ...(await page.evaluate(look, s)) });
    } catch (e) {
      results.push({ ...s, failed: String(e.message).split("\n")[0] });
    } finally {
      await context.close();
    }
  }
}));
await browser.close();
server.close();
await writeFile(out, JSON.stringify(results, null, 1));
const sharing = results.filter((r) => Array.isArray(r.shared) && r.shared.length);
console.log(`${results.length} sites listed; ${results.filter((r) => r.loaded).length} with a network that loads; ${sharing.length} share at least one read-only action (${sharing.reduce((n, r) => n + r.shared.length, 0)} in all).`);
