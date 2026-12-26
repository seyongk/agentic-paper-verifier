import { repositoryOf, type PaperRepository } from "@apv/core/verifier";
import { isCodeFile, MAX_CODE_BYTES } from "./code-files.ts";

/**
 * Lists the analysis scripts in a repository a paper links to, and fetches the ones the visitor
 * picks, from the visitor's browser: GitHub's API and its raw files, or a Zenodo record. Both let
 * any page read them (checked 2026-12-26); OSF does not, and Figshare mostly holds data, so for
 * those the page only gives the link. What is fetched is another site's text: it is shown and read
 * as text, never run.
 */

export interface RepoScript {
  path: string;
  size: number;
  url: string;
}

export interface RepoListing {
  /** "github.com/owner/name at tag v1.0", for the visitor. */
  from: string;
  scripts: RepoScript[];
  /** What the visitor should know about this list. */
  note?: string;
}

/** The repositories whose files this page can list. */
export const canList = (r: PaperRepository) => r.host === "github" || r.host === "zenodo";

const HOSTS: Record<string, string> = { "api.github.com": "GitHub", "raw.githubusercontent.com": "GitHub", "zenodo.org": "Zenodo" };
const MAX_FILE_BYTES = 10_000_000;
/** Installed packages, not the authors' own analysis. */
const VENDORED = /(?:^|\/)(?:node_modules|site-packages|renv|packrat|venv|\.[^/]+)\//i;
/** Files a repository carries beside its analysis; listed last. */
const ASIDE = /(?:^|\/)(?:tests?|docs?|examples?|vendor|third[_-]party|external|config)\/|(?:^|\/)(?:setup|conftest|__init__)\.py$/i;

const WAIT_MS = 30_000;

/** One GET, read to its end within the time limit; fails with a sentence for the visitor. */
async function get(url: string, signal: AbortSignal | undefined, accept?: string): Promise<{ ok: boolean; status: number; body: Blob }> {
  const { host } = new URL(url);
  const site = HOSTS[host] ?? host;
  const limit = AbortSignal.timeout(WAIT_MS);
  let res: Response;
  let body: Blob;
  try {
    res = await fetch(url, { signal: signal ? AbortSignal.any([signal, limit]) : limit, credentials: "omit", referrerPolicy: "no-referrer", ...(accept ? { headers: { Accept: accept } } : {}) });
    body = await res.blob();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Error(limit.aborted ? `${site} did not answer within ${WAIT_MS / 1000} seconds. Try again.` : `${site} could not be reached. Try again in a moment.`);
  }
  // A renamed repository or a newer version of a record redirects, but only within its own host.
  if (res.url && new URL(res.url).host !== host) throw new Error(`${site} sent this request to another site, so its answer was not used.`);
  if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
    throw new Error(`${site} takes only so many requests an hour from one address, and they are used up. Open the repository, download the scripts and attach them.`);
  }
  return { ok: res.ok, status: res.status, body };
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
/** A name with a control or direction character could be shown as another name. */
const plainName = (path: string) => !/[\p{Cc}\p{Cf}]/u.test(path);
/** A notebook's size counts its outputs, which are left out, so only fetching tells whether it fits. */
const fits = (s: RepoScript) => /\.ipynb$/i.test(s.path) || s.size <= MAX_CODE_BYTES;
const tooLarge = (scripts: RepoScript[]) => {
  const n = scripts.filter((s) => !fits(s)).length;
  return n ? `${n} larger than 100 KB ${n === 1 ? "is" : "are"} left out.` : "";
};
const depth = (path: string) => path.split("/").length;

function ordered(scripts: RepoScript[]): RepoScript[] {
  return scripts.sort((a, b) => Number(ASIDE.test(a.path)) - Number(ASIDE.test(b.path)) || depth(a.path) - depth(b.path) || a.path.localeCompare(b.path, "en", { numeric: true }));
}

async function listGitHub(r: Pick<PaperRepository, "id" | "ref" | "path">, signal?: AbortSignal): Promise<RepoListing> {
  const api = `https://api.github.com/repos/${r.id}`;
  // The commit comes first, so the files fetched later are the ones listed now.
  const commit = async (ref: string) => {
    const res = await get(`${api}/commits/${encodeURIComponent(ref)}`, signal, "application/vnd.github.sha");
    // 404: no such repository, or it is private; 409: an empty one; 422: no such branch, tag or commit.
    if ([404, 409, 422].includes(res.status)) return null;
    const sha = res.ok ? (await res.body.text()).trim() : "";
    if (!/^[\da-f]{40}$/.test(sha)) throw new Error(`GitHub answered ${res.status} for github.com/${r.id}. Try again in a moment.`);
    return sha;
  };
  const named = r.ref ? await commit(r.ref) : null;
  const sha = named ?? (r.ref === "HEAD" ? null : await commit("HEAD"));
  if (!sha) throw new Error(`GitHub shows no files at github.com/${r.id}: it was moved or deleted, or it is private or empty.`);
  const res = await get(`${api}/git/trees/${sha}?recursive=1`, signal);
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for github.com/${r.id}.`);
  const tree = JSON.parse(await res.body.text()) as { tree?: Array<{ path?: unknown; type?: unknown; mode?: unknown; size?: unknown }>; truncated?: boolean };
  const all: RepoScript[] = [];
  for (const f of tree.tree ?? []) {
    // Mode 120000 is a symbolic link: its content is a path, not a script.
    if (typeof f.path !== "string" || f.type !== "blob" || f.mode === "120000" || !isCodeFile(f.path) || VENDORED.test(f.path) || !plainName(f.path)) continue;
    all.push({ path: f.path, size: Number(f.size) || 0, url: `https://raw.githubusercontent.com/${r.id}/${sha}/${encodePath(f.path)}` });
  }
  const inside = named && r.path ? all.filter((f) => f.path === r.path || f.path.startsWith(`${r.path}/`)) : [];
  const chosen = inside.length ? inside : all;
  const notes = [
    r.ref && !named ? `The paper's link names a version, “${r.ref}”, that this page did not find.` : "",
    named ? (/^(?:HEAD|main|master|develop|dev|trunk)$/i.test(r.ref ?? "") ? `“${r.ref}” usually moves with new work, so these files may have changed since the paper.` : "") : "These are the repository's current files, which may have changed since the paper.",
    named && r.path && !inside.length && !tree.truncated ? `The place the paper links to, “${r.path}”, has no script this page reads, so these are the whole repository's.` : "",
    tooLarge(chosen),
    tree.truncated ? "GitHub cut this list short: the repository has more files." : "",
  ].filter(Boolean);
  return { from: `github.com/${r.id} at ${named && r.ref !== sha ? `${r.ref}, ` : ""}commit ${sha.slice(0, 7)}`, scripts: ordered(chosen).filter(fits), ...(notes.length ? { note: notes.join(" ") } : {}) };
}

interface ZenodoRecord {
  id?: number;
  files?: Array<{ key?: unknown; size?: unknown }>;
  metadata?: { related_identifiers?: Array<{ identifier?: unknown; relation?: unknown }> };
}

async function listZenodo(r: PaperRepository, signal?: AbortSignal): Promise<RepoListing> {
  const res = await get(`https://zenodo.org/api/records/${r.id}`, signal);
  if (!res.ok) throw new Error(res.status === 404 || res.status === 410 ? `Zenodo has no public record ${r.id}.` : `Zenodo answered ${res.status} for record ${r.id}.`);
  const record = JSON.parse(await res.body.text()) as ZenodoRecord;
  const id = Number.isInteger(record.id) ? String(record.id) : r.id;
  const names = (record.files ?? []).flatMap((f) => (typeof f.key === "string" && plainName(f.key) ? [{ key: f.key, size: Number(f.size) || 0 }] : []));
  const scripts = names.filter((f) => isCodeFile(f.key)).map((f) => ({ path: f.key, size: f.size, url: `https://zenodo.org/api/records/${id}/files/${encodePath(f.key)}/content` }));
  const left = tooLarge(scripts);
  if (scripts.length) return { from: `zenodo.org/records/${id}`, scripts: ordered(scripts).filter(fits), ...(left ? { note: left } : {}) };
  // A GitHub release sent to Zenodo is one zip file there, and the record names the release it came from.
  for (const link of record.metadata?.related_identifiers ?? []) {
    const repo = link.relation === "isSupplementTo" && typeof link.identifier === "string" ? repositoryOf(link.identifier) : null;
    if (repo?.host !== "github") continue;
    const listing = await listGitHub(repo, signal);
    return { ...listing, from: `${listing.from}, which Zenodo record ${id} links to` };
  }
  const archives = names.filter((f) => /\.(?:zip|rar|7z|tar|gz|tgz|bz2|xz)$/i.test(f.key)).map((f) => f.key);
  return { from: `zenodo.org/records/${id}`, scripts: [], ...(archives.length ? { note: `The record holds ${archives.length === 1 ? `one archive, ${archives[0]},` : `${archives.length} archives,`} which this page does not unpack. Download ${archives.length === 1 ? "it" : "them"}, then attach the scripts.` } : {}) };
}

/** The analysis scripts in a repository, the likeliest first. Throws with a sentence for the visitor. */
export async function listScripts(r: PaperRepository, signal?: AbortSignal): Promise<RepoListing> {
  return r.host === "zenodo" ? listZenodo(r, signal) : listGitHub(r, signal);
}

/** The chosen scripts as files, named by their path in the repository, for the same checks as files from the visitor's disk. */
export async function fetchScripts(scripts: RepoScript[], signal?: AbortSignal): Promise<File[]> {
  return Promise.all(
    scripts.map(async (s) => {
      if (s.size > MAX_FILE_BYTES) throw new Error(`${s.path} is larger than 10 MB.`);
      const res = await get(s.url, signal);
      if (!res.ok) throw new Error(`${s.path} could not be fetched (${HOSTS[new URL(s.url).host] ?? "the site"} answered ${res.status}).`);
      return new File([res.body], s.path);
    }),
  );
}
