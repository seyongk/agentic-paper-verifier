import type { ProviderId } from "@apv/core";

// Everything the page keeps lives in this browser's localStorage, never in a cookie, so
// no key or setting is sent to this site's server (spec §4: the key goes only to the router).

export interface ModelSettings {
  provider: ProviderId;
  model: string;
  /** Only for provider "custom". */
  baseUrl: string;
}

const SETTINGS = "apv:settings";
const LINKS = "apv:links";
const THEME = "apv:theme";
const keyItem = (provider: ProviderId) => `apv:key:${provider}`;

function read<T>(item: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(item);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(item: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(item);
    else localStorage.setItem(item, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, quota); the page still works for this visit.
  }
}

export const storage = {
  settings: (fallback: ModelSettings) => read<ModelSettings>(SETTINGS, fallback),
  saveSettings: (s: ModelSettings) => write(SETTINGS, s),
  key: (provider: ProviderId) => read<string>(keyItem(provider), ""),
  saveKey: (provider: ProviderId, key: string) => write(keyItem(provider), key || null),
  /** Caller-owned link bindings: symbol → network URL. They never change the site's links.json. */
  links: () => read<Record<string, string>>(LINKS, {}),
  saveLinks: (links: Record<string, string>) => write(LINKS, Object.keys(links).length ? links : null),
  theme: (): "light" | "dark" => (document.documentElement.dataset["theme"] === "dark" ? "dark" : "light"),
  saveTheme: (t: "light" | "dark") => {
    document.documentElement.dataset["theme"] = t;
    try {
      localStorage.setItem(THEME, t);
    } catch {
      // ignore
    }
  },
};
