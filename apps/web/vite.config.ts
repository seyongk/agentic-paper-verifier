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

/** Must match public/_headers: the coded-tool worker refuses to run tool code without it. */
const CODED_TOOL_WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function codedToolWorkerCsp(): Plugin {
  const add = (server: { middlewares: Connect.Server }) => {
    server.middlewares.use((req, res, next) => {
      if (req.url?.split("?")[0] === "/coded-tool-worker.js") res.setHeader("Content-Security-Policy", CODED_TOOL_WORKER_CSP);
      next();
    });
  };
  return { name: "apv-coded-tool-worker-csp", configureServer: add, configurePreviewServer: add };
}

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), linksJson(command), codedToolWorkerCsp()],
  server: { headers: corsHeaders, port: 5173, strictPort: true },
  preview: { headers: corsHeaders, port: 4173, strictPort: true },
  // No source maps: they would publish the private repository's source with the deployed site.
  build: { target: "es2023", sourcemap: false },
}));
