import { RuntimeError } from "../errors.ts";
import type { AgentManifest, AgentSpec, LinksFile, LoadedNetwork, ManifestNetworkEntry, ValidationIssue } from "../types.ts";
import { ANSWER_MS, isLoopback, isPlainObject, readAgain, within } from "../util.ts";
import { isCodedTool } from "./classify.ts";
import { validateLinks, validateManifest, validateNetworkDefinition } from "./validate.ts";

/**
 * Fetch a public agent artifact. No cookies or credentials (spec §3.4), no referrer, and no
 * redirects: a redirect could reach an origin the user did not approve (spec §5), so it fails.
 */
export async function fetchPublicJson(url: string, doFetch: typeof fetch, signal?: AbortSignal): Promise<unknown> {
  const u = new URL(url);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(u))) {
    throw new RuntimeError("peer_fetch_failed", `${url} must use https.`, u.origin);
  }
  const late = () => new RuntimeError("peer_fetch_failed", `Could not read ${url}: the site did not answer within ${ANSWER_MS / 1000} s.`, u.origin);
  return within(ANSWER_MS, signal, late, (s) => readJson(url, u.origin, doFetch, s));
}

async function readJson(url: string, origin: string, doFetch: typeof fetch, signal: AbortSignal): Promise<unknown> {
  let res: Response;
  try {
    const init: RequestInit = { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", headers: { Accept: "application/json" }, signal };
    res = await readAgain(() => doFetch(url, init), signal);
  } catch (err) {
    if (signal.aborted) throw signal.reason ?? err;
    throw new RuntimeError(
      "peer_fetch_failed",
      `Could not read ${url}: the site may be down, may redirect, or may not allow cross-origin reads (CORS).`,
      origin,
    );
  }
  if (!res.ok) throw new RuntimeError("peer_fetch_failed", `${url} returned HTTP ${res.status}.`, origin);
  try {
    return await res.json();
  } catch (err) {
    if (signal.aborted) throw signal.reason ?? err;
    throw new RuntimeError("peer_fetch_failed", `${url} is not valid JSON.`, origin);
  }
}

/** Resolve a peer-network URL to its site base (folder) and network name (spec §3.2 step 1). */
export function parsePeerRef(ref: string, base: string): { siteBase: string; name: string; key: string; origin: string } {
  const target = new URL(ref, base.endsWith("/") ? base : `${base}/`);
  const segment = target.pathname.split("/").filter(Boolean).pop();
  if (!segment) throw new RuntimeError("peer_not_found", `"${ref}" does not name a network.`, target.origin);
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    /* keep the raw segment */
  }
  const siteBase = new URL("./", target).href;
  return { siteBase, name, key: `${siteBase}::${name}`, origin: target.origin };
}

export interface LoadedSite {
  siteBase: string;
  manifestUrl: string;
  manifest: AgentManifest;
  links: LinksFile | null;
  manifestIssues: ValidationIssue[];
}

/** Read a site's manifest and, when published, its links.json. */
export async function loadSite(siteBase: string, doFetch: typeof fetch = fetch, signal?: AbortSignal): Promise<LoadedSite> {
  const base = siteBase.endsWith("/") ? siteBase : `${siteBase}/`;
  const manifestUrl = new URL("agent-manifest.json", base).href;
  const raw = await fetchPublicJson(manifestUrl, doFetch, signal);
  const result = validateManifest(raw);
  if (!result.ok || !result.value) {
    throw new RuntimeError("invalid_network", `agent-manifest.json at ${base} is invalid: ${result.issues.map((i) => i.message).join(" ")}`, new URL(base).origin);
  }
  let links: LinksFile | null = null;
  try {
    const rawLinks = await fetchPublicJson(new URL("links.json", base).href, doFetch, signal);
    const lr = validateLinks(rawLinks);
    if (lr.ok && lr.value) links = lr.value;
  } catch (err) {
    if (signal?.aborted) throw err;
    links = null; // links.json is optional
  }
  return { siteBase: base, manifestUrl, manifest: result.value, links, manifestIssues: result.issues };
}

/** Pick the manifest entry whose name matches exactly; never a different network (spec §3.2 step 5). */
export function findNetworkEntry(manifest: AgentManifest, name: string, origin: string): ManifestNetworkEntry {
  const entry = manifest.networks.find((n) => n.name === name);
  if (!entry) {
    throw new RuntimeError("peer_not_found", `${origin} publishes no network named "${name}".`, origin);
  }
  return entry;
}

/**
 * The site's declared coded-tool bundle, resolved against its site base. Only a bundle on the
 * site's own origin is used: fetching one elsewhere would contact a party nobody approved.
 */
export function resolveCodedTools(site: LoadedSite): { bundleUrl: string; integrity: string | null } | null {
  const meta = site.manifest.coded_tools;
  if (!meta) return null;
  let url: URL;
  try {
    url = new URL(meta.bundle, site.siteBase);
  } catch {
    return null;
  }
  if (url.origin !== new URL(site.siteBase).origin) return null;
  return { bundleUrl: url.href, integrity: meta.integrity ?? null };
}

/** The site's action bridge, on the site's own origin only, with the actions its agents may call. */
function resolveBridge(site: LoadedSite): LoadedNetwork["bridge"] {
  const meta: unknown = site.manifest.actions;
  if (!isPlainObject(meta) || meta["version"] !== 1 || typeof meta["bridge"] !== "string" || !Array.isArray(meta["agentTools"])) return undefined;
  const agentTools = meta["agentTools"].filter((t): t is string => typeof t === "string");
  if (!agentTools.length || !URL.canParse(meta["bridge"], site.siteBase)) return undefined;
  const url = new URL(meta["bridge"], site.siteBase);
  const own = url.origin === new URL(site.siteBase).origin && /^https?:$/.test(url.protocol) && !url.username && !url.password;
  return own ? { url: url.href, agentTools } : undefined;
}

export interface LoadNetworkOptions {
  /** The page's registered site actions, for its own network only (see `NetworkValidationOptions.siteActions`). */
  siteActions?: ReadonlySet<string>;
  /** True when the host can run coded tools (`RuntimeHost.codedTools`). */
  codedTools?: boolean;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Called with validation issues before an invalid network is rejected. */
  onIssues?: (issues: ValidationIssue[], definitionUrl: string) => void;
}

/** Fetch and validate one network listed in a site's manifest. Rejects before any model call. */
export async function loadNetwork(site: LoadedSite, name: string, opts: LoadNetworkOptions = {}): Promise<LoadedNetwork> {
  const origin = new URL(site.siteBase).origin;
  const entry = findNetworkEntry(site.manifest, name, origin);
  const definitionUrl = new URL(entry.hocon, site.siteBase).href;
  const raw = await fetchPublicJson(definitionUrl, opts.fetch ?? fetch, opts.signal);
  const links = site.links?.networks[name] ?? {};
  const bundle = opts.codedTools ? resolveCodedTools(site) : null;
  const result = validateNetworkDefinition(raw, {
    frontMan: entry.front_man,
    links,
    codedTools: bundle !== null,
    ...(opts.siteActions ? { siteActions: opts.siteActions } : {}),
  });
  if (!result.ok || !result.value) {
    opts.onIssues?.(result.issues, definitionUrl);
    const first = result.issues.find((i) => i.severity === "error");
    // Say why the site's coded tools were dropped, when the manifest check did that.
    const why = first?.code === "unsupported_executable" ? site.manifestIssues.find((i) => i.path === "/coded_tools") : undefined;
    throw new RuntimeError("invalid_network", `Network "${name}" from ${origin} is invalid: ${first?.message ?? "unknown error"}${why ? ` (${why.message})` : ""}`, origin);
  }
  const agents = new Map<string, AgentSpec>(result.value.tools.map((a) => [a.name, a]));
  const bridge = resolveBridge(site);
  const usesCoded = bundle !== null && result.value.tools.some(isCodedTool);
  return {
    ...(usesCoded ? { codedTools: bundle } : {}),
    ...(bridge ? { bridge } : {}),
    name,
    siteBase: site.siteBase,
    origin,
    definitionUrl,
    definition: result.value,
    frontMan: entry.front_man,
    agents,
    links: { ...links },
  };
}
