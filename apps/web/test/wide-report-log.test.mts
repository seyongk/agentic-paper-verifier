// "Wide report" then "Show agents" used to unmount the activity log, so the rows a visitor had
// opened closed and the log jumped to its end. Only the graph may be unmounted (React Flow
// measures a hidden pane as zero); the log must stay mounted and be hidden.
// Checked in Chromium on 2026-12-21: an opened row stays open and the scroll stays put.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the wide report hides the activity log instead of unmounting it", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const log = app.split("\n").find((l) => l.includes("<ActivityLog "));
  assert.ok(log, "App.tsx renders no ActivityLog");
  assert.doesNotMatch(log, /wide\s*&&|wide\s*\?/, "the log must not be rendered conditionally on wide");
  assert.match(app, /wide \? "hidden" : "grid"/, "its column is hidden while the report is wide");
  assert.match(app, /\{!wide && <AgentGraph /, "the graph is unmounted while the report is wide");
});
