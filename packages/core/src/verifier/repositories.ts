import { sentenceAround } from "./extract.ts";

/**
 * The code and data repositories a paper links to, so the visitor need not hunt for its scripts.
 * A paper links to other people's software as well; which one holds its own analysis is told from
 * the words around the link, shown to the visitor with it, and only used to order the list.
 */

export interface PaperRepository {
  host: "github" | "zenodo" | "figshare" | "osf";
  /** "owner/name" on GitHub, else the record's number or id. */
  id: string;
  /** The branch, tag or commit a GitHub link names, and the folder or file in it. */
  ref?: string;
  path?: string;
  /** Built from the parts above, never copied from the paper. */
  url: string;
  /** The sentence of the paper that gives the link. */
  sentence: string;
  /** The words around it say this is code or data of the paper itself. */
  own: boolean;
}

/** A paragraph, a reference or a labelled field, with the addresses behind its link texts. */
export interface LinkPassage {
  heading: string;
  text: string;
  links: Array<{ url: string; at: number; length: number }>;
  reference?: boolean;
}

type Address = Pick<PaperRepository, "host" | "id" | "ref" | "path" | "url">;

/** GitHub pages that are not a person's or a group's. */
const NOT_OWNERS = new Set(["about", "apps", "collections", "customer-stories", "explore", "features", "login", "marketplace", "orgs", "pricing", "search", "settings", "site", "sponsors", "topics", "trending", "users"]);

const segment = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** Longer than any address a paper prints, and short enough that no pattern below is slow on it. */
const MAX_ADDRESS = 2000;
/** An address without the punctuation of the sentence around it; a bracket it opens itself stays closed. */
function trimmed(address: string): string {
  const a = address.replace(/[).,;:\]}'"”’>]+$/, "");
  return address[a.length] === ")" && a.lastIndexOf("(") > a.lastIndexOf(")") ? `${a})` : a;
}

/** The repository an address points to; null for any other address. */
export function repositoryOf(address: string): Address | null {
  if (address.length > MAX_ADDRESS) return null;
  // Typesetters print a hyphen in an address as U+2010 or U+2011.
  const a = trimmed(address.trim().replace(/[\u2010\u2011]/g, "-"));
  const site = a.replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  const gh = site.match(/^github\.com\/([a-z\d][a-z\d-]{0,38})\/([\w.-]+)(?![\w.%-])(?:\/(?:(?:tree|blob|raw|commit|releases\/tag)\/([^/?#\s]+)(?:\/([^?#\s]*))?)?)?/i);
  if (gh) {
    const [, owner = "", rawName = "", ref, path] = gh;
    const name = rawName.replace(/\.git$/i, "").replace(/\.+$/, "");
    if (!name || NOT_OWNERS.has(owner.toLowerCase())) return null;
    const inside = path?.split("/").filter(Boolean).map(segment).join("/");
    const url = `https://github.com/${owner}/${name}${ref ? `/tree/${encodeURIComponent(segment(ref))}${inside ? `/${inside.split("/").map(encodeURIComponent).join("/")}` : ""}` : ""}`;
    return { host: "github", id: `${owner}/${name}`, ...(ref ? { ref: segment(ref) } : {}), ...(inside ? { path: inside } : {}), url };
  }
  const doi = site.replace(/^(?:(?:dx\.)?doi\.org\/|zenodo\.org\/doi\/|doi:\s*)/i, "");
  const zenodo = site.match(/^zenodo\.org\/(?:records?|deposit)\/(\d{3,12})(?!\d)/i) ?? doi.match(/^10\.5281\/zenodo\.(\d{3,12})(?!\d)/i);
  if (zenodo) return { host: "zenodo", id: zenodo[1]!, url: `https://zenodo.org/records/${zenodo[1]}` };
  const figshare = doi.match(/^10\.6084\/m9\.figshare\.(\d{4,12})(?!\d)/i) ?? site.match(/^(?:[a-z\d-]+\.)?figshare\.com\/articles\/(?:[^\s?#]*\/)?(\d{4,12})(?:\/\d+)?\/?(?:[?#]|$)/i);
  if (figshare) return { host: "figshare", id: figshare[1]!, url: `https://doi.org/10.6084/m9.figshare.${figshare[1]}` };
  // "10.31234/osf.io/…" and its like are preprints on OSF, not projects.
  const osf = site.match(/^osf\.io\/([a-z\d]{5})(?![a-z\d])/i) ?? doi.match(/^10\.17605\/osf\.io\/([a-z\d]{5})(?![a-z\d])/i);
  if (osf) {
    // A project shared before publication opens only with its view-only key.
    const key = a.match(/[?&]view_only\s*=\s*([\da-f]{32})\b/i)?.[1];
    return { host: "osf", id: osf[1]!.toLowerCase(), url: `https://osf.io/${osf[1]!.toLowerCase()}/${key ? `?view_only=${key}` : ""}` };
  }
  return null;
}

/**
 * An address printed in the text, up to the next one. It starts at a host's or a DOI prefix's own
 * letters, so a long run of other text costs one look per character; "notgithub.com",
 * "sandbox.zenodo.org" and "example.org/github.com" are other sites.
 */
const PRINTED = /(?:(?<![\w.-]|[^/]\/)(?:www\.)?(?:github\.com|zenodo\.org|figshare\.com|(?<!10\.\d{4,9}\/)osf\.io)\/|(?<!\d)10\.(?:5281\/zenodo\.|6084\/m9\.figshare\.|17605\/osf\.io\/))(?:(?!https?:\/\/)[^\s<>"“”])*/gi;

const AVAILABILITY = /avail|accessib|sharing|\bcode\b|open (?:science|practices|research)|reproducib/i;
const HOLDS_CODE = /\b(?:codes?|scripts?|notebooks?|syntax|repository|reproduc\w*)\b/i;
const HOLDS_DATA = /\b(?:data(?:sets?)?|materials|files)\b/i;
const GIVEN = /\b(?:avail\w*|access\w*|found|deposit\w*|shared?|provided?|hosted|public\w*|archived?|upload\w*|download\w*)\b/i;
const OURS = /\b(?:our|we|this (?:study|paper|work|article|manuscript|project)|the (?:study|authors?|present)|analys[ie]s|analy[sz]e|custom|all)\b/i;

/** How strongly the words around a link say it holds this paper's own code. */
function weight(p: LinkPassage, sentence: string): number {
  const said = GIVEN.test(sentence) ? (HOLDS_CODE.test(sentence) ? 3 : HOLDS_DATA.test(sentence) ? 2 : 0) : 0;
  return said + (said && OURS.test(sentence) ? 1 : 0) + (AVAILABILITY.test(p.heading) ? 2 : 0) - (p.reference ? 1 : 0);
}

const MAX_REPOSITORIES = 12;
const NEAR = 1000;

/** Each repository once, the likeliest home of the paper's own scripts first. */
export function repositoriesIn(passages: LinkPassage[]): PaperRepository[] {
  const found = new Map<string, PaperRepository & { weight: number }>();
  for (const p of passages) {
    // The full stop after an address ends its sentence.
    const printed = [...p.text.matchAll(PRINTED)].map((m) => ({ url: m[0], at: m.index, length: trimmed(m[0].slice(0, MAX_ADDRESS)).length }));
    for (const { url, at, length } of [...p.links, ...printed]) {
      const address = repositoryOf(url);
      if (!address) continue;
      // Only the text near the link is searched for its sentence: a reference list may hold hundreds.
      const from = Math.max(0, at - NEAR);
      const sentence = sentenceAround(p.text.slice(from, at + length + NEAR), at - from, length);
      const w = weight(p, sentence);
      const key = `${address.host}:${address.id.toLowerCase()}`;
      const known = found.get(key);
      // The sentence shown stays with the address it gives; of two equal ones, the one that names a version.
      if (!known || w > known.weight || (w === known.weight && !known.ref && address.ref)) found.set(key, { ...address, sentence, own: w >= 2, weight: w });
    }
  }
  return [...found.values()]
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MAX_REPOSITORIES)
    .map(({ weight: _, ...r }) => r);
}
