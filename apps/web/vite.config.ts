import { readFileSync } from "node:fs";
import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { isLoopback } from "../../packages/core/src/util.ts";

// The public agent artifacts (agent-manifest.json, *.network.json) live in public/ so they
// are served unchanged at the site base. Dev and preview servers send CORS headers on them,
// as the spec requires of a published agent site.
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

/**
 * links.json binds the network's symbolic peer names to peer-network URLs. The partner's
 * address differs per deployment, so it comes from APV_METHODS_CRITIC_URL at build time
 * (dev default: the local partner site on port 5174). A build without it fails: a deploy with
 * the slot silently unbound still passes Stage 1 conformance, so the mistake would go unseen.
 * "none" leaves the slot unbound on purpose, and the runtime then does not offer that partner.
 */
export function linksJson(command: "serve" | "build"): Plugin {
  const set = process.env["APV_METHODS_CRITIC_URL"]?.trim();
  const url = set?.toLowerCase() === "none" ? undefined : set || (command === "serve" ? "http://localhost:5174/methods_critic" : undefined);
  const body = `${JSON.stringify({ version: 1, networks: { paper_verifier: url ? { methods_critic: url } : {} } }, null, 2)}\n`;
  return {
    name: "apv-links-json",
    configureServer(server) {
      server.middlewares.use("/links.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.end(body);
      });
    },
    generateBundle() {
      if (!set) this.error("Set APV_METHODS_CRITIC_URL to the partner network's URL (see docs/ARCHITECTURE.md), or to none to leave methods_critic unbound.");
      // The runtime's own rule (packages/core/src/network/load.ts): https, or http on loopback.
      const parsed = url ? URL.parse(url) : null;
      if (url && !(parsed && !parsed.username && !parsed.password && (parsed.protocol === "https:" || (parsed.protocol === "http:" && isLoopback(parsed)))))
        this.error(`APV_METHODS_CRITIC_URL must be an https URL (or http on localhost) without a user name: ${url}`);
      this.emitFile({ type: "asset", fileName: "links.json", source: body });
    },
  };
}

/** The coded-tool worker refuses to run tool code without it. */
const CODED_TOOL_WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
/** The action bridge other agent sites frame; it shares no actions (public/bridge/). */
const BRIDGE_CSP = "default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'";
/** Every other response; public/_headers says why connect-src and frame-src are open. */
const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; " +
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*; frame-src https: http://localhost:* http://127.0.0.1:*; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/**
 * Content-Security-Policy headers: public/_headers sets them on Cloudflare Pages, this plugin on
 * the preview server, and the build fails if the two differ. The dev server sends only the
 * worker's policy, since React Refresh injects an inline script the page policy blocks.
 */
function csp(): Plugin {
  const WORKER = "/coded-tool-worker.js";
  // Exact paths only: the page an unknown path is answered with must keep the page policy.
  // Pages also serves the bridge at its extensionless path; preview does not, so it sends the
  // bridge policy on the .html path alone.
  const BRIDGE = ["/bridge/action-bridge.html", "/bridge/action-bridge"];
  const add = (page: boolean) => (server: { middlewares: Connect.Server }) => {
    server.middlewares.use((req, res, next) => {
      const path = req.url?.split("?")[0] ?? "";
      if (path === WORKER) res.setHeader("Content-Security-Policy", CODED_TOOL_WORKER_CSP);
      else if (path === BRIDGE[0]) res.setHeader("Content-Security-Policy", BRIDGE_CSP);
      else if (page) res.setHeader("Content-Security-Policy", PAGE_CSP);
      next();
    });
  };
  return {
    name: "apv-csp",
    configureServer: add(false),
    configurePreviewServer: add(true),
    generateBundle() {
      // Every CSP line in the file, with the rule it belongs to: an indented line is a header of
      // the last unindented line (a path); an unindented CSP line is a misplaced header.
      const found: string[] = [];
      let path = "";
      for (const raw of readFileSync(new URL("./public/_headers", import.meta.url), "utf8").split("\n")) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const indented = /^\s/.test(raw);
        if (!indented) path = line;
        if (/^!?\s*content-security-policy\b/i.test(line)) found.push(`${indented ? path : "(unindented)"} -> ${line}`);
      }
      const want = [`/* -> Content-Security-Policy: ${PAGE_CSP}`, `${WORKER} -> ! Content-Security-Policy`, `${WORKER} -> Content-Security-Policy: ${CODED_TOOL_WORKER_CSP}`,
        ...BRIDGE.flatMap((p) => [`${p} -> ! Content-Security-Policy`, `${p} -> Content-Security-Policy: ${BRIDGE_CSP}`]),
      ];
      if (found.join("\n") !== want.join("\n")) {
        this.error(`public/_headers must set exactly these CSP lines, in this order, as vite.config.ts does:\n${want.join("\n")}\nfound:\n${found.join("\n")}`);
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  // Not "spa": a missing file is a 404 here, as on Pages (public/404.html), not the app's HTML.
  appType: "mpa",
  plugins: [react(), tailwindcss(), linksJson(command), csp()],
  server: { headers: corsHeaders, port: 5173, strictPort: true },
  preview: { headers: corsHeaders, port: 4173, strictPort: true },
  // No source maps: they would publish the private repository's source with the deployed site.
  build: { target: "es2023", sourcemap: false },
}));
