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

// Checked in Chromium on 2026-12-21: opens after a report, not after an answer without one or on a phone,
// and stays closed on later runs once the visitor pressed "Show agents".
test("a finished report opens wide, unless the visitor chose the agents or the columns are stacked", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /if \(!endedWithReport \|\| !autoWide\.current \|\| !matchMedia\("\(min-width: 1024px\)"\)\.matches\) return;/);
  assert.match(app, /onWide=\{chooseWide\}/, "the button records the visitor's choice");
  // Until 2026-12-31 a phone showed the button too, where it only hid the graph further down the page.
  assert.match(readFileSync(new URL("../src/components/ChatPanel.tsx", import.meta.url), "utf8"), /onWide\(!wide\)\}[^>]*className=\{wide \? "" : "max-lg:hidden"\}/);
});

// Checked in Chromium on 2026-12-26: line 16 of the sample's script, marked in the wide report, stays in view after
// "Show agents" and after "Wide report", and a visitor who scrolled away from it is not taken back.
test("a marked line that was in view stays in view when the paper panel changes its width", () => {
  const panel = readFileSync(new URL("../src/components/PaperPanel.tsx", import.meta.url), "utf8");
  const effect = /const resized = new ResizeObserver\(\(\) => \{([\s\S]*?)\}\);/.exec(panel)?.[1] ?? "";
  assert.match(effect, /if \(box\.clientWidth === width\) return;/, "only a change of width moves the lines");
  assert.match(effect, /if \(seen\) placeOf\(mark\)\?\.scrollIntoView\(/);
});
