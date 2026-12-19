#!/usr/bin/env node
// apv-validate <site-url> [--json]: exit 0 with no errors, 1 with errors, 2 when the site cannot be read.
// With --json, exit 2 prints { site, error } instead of the report.
import { hasErrors, UnreadableSite, validateSite, type SiteReport } from "./validate-site.ts";

const USAGE = "Usage: apv-validate <site-url> [--json]\nChecks agent-manifest.json, links.json and every listed network with the @apv/core runtime's rules.";

function print(r: SiteReport): void {
  const line = (i: SiteReport["issues"][number]) => `  ${i.severity === "error" ? "error  " : "warning"} ${i.path}: ${i.message} [${i.code}]`;
  console.log(`Site ${r.site}`);
  console.log(r.issues.length ? r.issues.map(line).join("\n") : "  agent-manifest.json and links.json: no issues");
  for (const n of r.networks) {
    console.log(`Network ${n.name} (${n.url})`);
    console.log(n.issues.length ? n.issues.map(line).join("\n") : "  no issues");
  }
  console.log(hasErrors(r) ? "Result: errors found." : "Result: valid.");
}

const args = process.argv.slice(2);
const json = args.includes("--json");
const target = args.filter((a) => a !== "--json");
if (target.length !== 1 || args.includes("--help") || args.includes("-h")) {
  console.error(USAGE);
  process.exit(2);
}
try {
  const report = await validateSite(target[0]!);
  if (json) console.log(JSON.stringify(report, null, 2));
  else print(report);
  process.exit(hasErrors(report) ? 1 : 0);
} catch (err) {
  const message = err instanceof UnreadableSite || err instanceof Error ? err.message : String(err);
  if (json) console.log(JSON.stringify({ site: target[0], error: message }, null, 2));
  else console.error(`Cannot read the site: ${message}`);
  process.exit(2);
}
