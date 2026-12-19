import { readFileSync } from "node:fs";
import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The public agent artifacts (agent-manifest.json, *.network.json) live in public/ so they
// are served unchanged at the site base. Dev and preview servers send CORS headers on them,
// as the spec requires of a published agent site.
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

/**
 * links.json binds the network's symbolic peer names to peer-network URLs. The partner's
 * address differs per deployment, so it comes from APV_METHODS_CRITIC_URL at build time
 * (dev default: the local partner site on port 5174). Without it, the slot stays unbound
 * and the runtime simply does not offer that partner.
 */
function linksJson(command: "serve" | "build"): Plugin {
  const url = process.env["APV_METHODS_CRITIC_URL"] ?? (command === "serve" ? "http://localhost:5174/methods_critic" : undefined);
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
      if (!url) this.warn("APV_METHODS_CRITIC_URL is not set: links.json leaves methods_critic unbound.");
      this.emitFile({ type: "asset", fileName: "links.json", source: body });
    },
  };
}

/** The coded-tool worker refuses to run tool code without it. */
const CODED_TOOL_WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
/** Every other response; public/_headers says why connect-src is open. */
const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; " +
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/**
 * Content-Security-Policy headers: public/_headers sets them on Cloudflare Pages, this plugin on
 * the preview server, and the build fails if the two differ. The dev server sends only the
 * worker's policy, since React Refresh injects an inline script the page policy blocks.
 */
function csp(): Plugin {
  const WORKER = "/coded-tool-worker.js";
  const add = (page: boolean) => (server: { middlewares: Connect.Server }) => {
    server.middlewares.use((req, res, next) => {
      if (req.url?.split("?")[0] === WORKER) res.setHeader("Content-Security-Policy", CODED_TOOL_WORKER_CSP);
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
      const want = [`/* -> Content-Security-Policy: ${PAGE_CSP}`, `${WORKER} -> ! Content-Security-Policy`, `${WORKER} -> Content-Security-Policy: ${CODED_TOOL_WORKER_CSP}`];
      if (found.join("\n") !== want.join("\n")) {
        this.error(`public/_headers must set exactly these CSP lines, in this order, as vite.config.ts does:\n${want.join("\n")}\nfound:\n${found.join("\n")}`);
      }
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), linksJson(command), csp()],
  server: { headers: corsHeaders, port: 5173, strictPort: true },
  preview: { headers: corsHeaders, port: 4173, strictPort: true },
  // No source maps: they would publish the private repository's source with the deployed site.
  build: { target: "es2023", sourcemap: false },
}));
