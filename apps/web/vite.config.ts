import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The public agent artifacts (agent-manifest.json, *.network.json, links.json) live in
// public/ so they are served unchanged at the site base. Dev and preview servers send
// CORS headers on them, as the spec requires of a published agent site.
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { headers: corsHeaders },
  preview: { headers: corsHeaders },
  build: { target: "es2023", sourcemap: true },
});
