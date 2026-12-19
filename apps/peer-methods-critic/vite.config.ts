import { defineConfig } from "vite";

// Public agent artifacts must be readable cross-origin (MVP spec §3.3).
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

export default defineConfig({
  server: { headers: corsHeaders },
  preview: { headers: corsHeaders },
});
