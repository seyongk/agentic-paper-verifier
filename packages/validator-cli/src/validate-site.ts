/**
 * Validate an agentic website's published files the way the @apv/core runtime reads them: the
 * manifest, links.json when present, and every network the manifest lists. The rules are the
 * runtime's own (validateManifest, validateLinks, validateNetworkDefinition, resolveCodedTools).
 * Two things only a browser checks are out of reach: CORS headers, which a page on another
 * origin needs to read the files, and the site actions (`website_*`) the site's own page
 * registers, which are accepted here by name.
 */
import { fetchPublicJson, resolveCodedTools, validateLinks, validateManifest, validateNetworkDefinition, type LinksFile, type ValidationIssue } from "@apv/core";

export interface SiteReport {
  site: string;
  /** Issues in agent-manifest.json and links.json; paths start with the file name. */
  issues: ValidationIssue[];
  networks: Array<{ name: string; url: string; issues: ValidationIssue[] }>;
}

/** Thrown when the site's manifest cannot be read at all (exit code 2). */
export class UnreadableSite extends Error {}

/** The site base for a URL given as the site, its agent-manifest.json, or a page in it. */
export function siteBaseOf(input: string): string {
  const u = new URL(input);
  const last = u.pathname.slice(u.pathname.lastIndexOf("/") + 1);
  // A last segment with a dot is a file (index.html, agent-manifest.json): its folder is the site.
  if (last.includes(".")) u.pathname = u.pathname.slice(0, -last.length);
  else if (last) u.pathname = `${u.pathname}/`;
  u.search = "";
  u.hash = "";
  return u.href;
}

const prefix = (file: string, issues: ValidationIssue[]) => issues.map((i) => ({ ...i, path: `${file}${i.path}` }));
// The runtime reads links.json as optional and drops one it cannot use (loadSite), so its faults
// are warnings here; the networks are then checked with no links, as the runtime would load them.
const ignored = (i: ValidationIssue): ValidationIssue => ({ ...i, severity: "warning", message: `${i.message} The runtime ignores this links.json, so its links stay unbound.` });
const unreadable = (file: string, code: ValidationIssue["code"], err: unknown): ValidationIssue => ({ code, severity: "error", path: file, message: err instanceof Error ? err.message : String(err) });

export async function validateSite(input: string, doFetch: typeof fetch = fetch): Promise<SiteReport> {
  const site = siteBaseOf(input);
  let rawManifest: unknown;
  try {
    rawManifest = await fetchPublicJson(new URL("agent-manifest.json", site).href, doFetch);
  } catch (err) {
    throw new UnreadableSite(err instanceof Error ? err.message : String(err));
  }
  const manifest = validateManifest(rawManifest);
  const report: SiteReport = { site, issues: prefix("agent-manifest.json", manifest.issues), networks: [] };
  if (!manifest.ok || !manifest.value) return report;

  // links.json is optional: a missing file is no issue, an unreadable or invalid one is.
  let links: LinksFile | null = null;
  try {
    const res = await doFetch(new URL("links.json", site).href, { credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", headers: { Accept: "application/json" } });
    if (res.status !== 404) {
      if (!res.ok) throw new Error(`links.json returned HTTP ${res.status}.`);
      let raw: unknown;
      try {
        raw = await res.json();
      } catch {
        throw new Error("links.json is not valid JSON.");
      }
      const lr = validateLinks(raw);
      report.issues.push(...prefix("links.json", lr.ok ? lr.issues : lr.issues.map(ignored)));
      if (lr.ok && lr.value) links = lr.value;
    }
  } catch (err) {
    report.issues.push(ignored(unreadable("links.json", "links_invalid", err)));
  }

  // As loadNetwork: coded tools count only when the bundle resolves on the site's own origin.
  const coded = resolveCodedTools({ siteBase: site, manifestUrl: new URL("agent-manifest.json", site).href, manifest: manifest.value, links, manifestIssues: [] }) !== null;
  for (const entry of manifest.value.networks) {
    const url = new URL(entry.hocon, site).href;
    let issues: ValidationIssue[];
    try {
      const raw = await fetchPublicJson(url, doFetch);
      issues = validateNetworkDefinition(raw, { frontMan: entry.front_man, links: links?.networks[entry.name] ?? {}, codedTools: coded }).issues;
    } catch (err) {
      issues = [unreadable(url, "malformed", err)];
    }
    report.networks.push({ name: entry.name, url, issues });
  }
  return report;
}

export const hasErrors = (r: SiteReport) => [...r.issues, ...r.networks.flatMap((n) => n.issues)].some((i) => i.severity === "error");
