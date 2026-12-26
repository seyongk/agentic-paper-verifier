import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

// Public agent artifacts must be readable cross-origin (MVP spec §3.3).
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The two action modules keep fixed addresses, since the manifests name them. */
const MODULES = { "site-actions": "src/site-actions.ts", "bridge/bridge-actions": "src/bridge-actions.ts" };

/** The dev server answers those addresses from their sources. */
const devModules: Plugin = {
  name: "apv-action-modules",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const found = Object.entries(MODULES).find(([name]) => req.url?.split("?")[0] === `/${name}.js`);
      if (found) req.url = `/${found[1]}`;
      next();
    });
  },
};

export default defineConfig({
  plugins: [devModules],
  server: { headers: corsHeaders, fs: { allow: ["../.."] } },
  preview: { headers: corsHeaders },
  build: {
    target: "es2023",
    rollupOptions: {
      input: { index: source("index.html"), ...Object.fromEntries(Object.entries(MODULES).map(([name, path]) => [name, source(path)])) },
      // The reference runtime calls the modules' `registerActions` export.
      preserveEntrySignatures: "strict",
      output: { entryFileNames: (chunk) => (chunk.name in MODULES ? "[name].js" : "assets/[name]-[hash].js") },
    },
  },
});
