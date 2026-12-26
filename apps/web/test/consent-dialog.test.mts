// Two requests can wait at once (the real paper asks for an MCP server and for OpenAlex), and the
// second takes the first one's place. A double click on "Allow once" used to answer both, the
// second unread, and opening the dialog put the focus on its details line.
// Checked in Chromium and WebKit on 2026-12-27: after a double click, or Enter twice, the second request is
// still there, unanswered, with the focus on its title.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("one double click or repeated Enter answers one request, not the next one too", () => {
  const dialog = readFileSync(new URL("../src/components/ConsentDialog.tsx", import.meta.url), "utf8");
  const buttons = dialog.match(/<Button\b[^>]*onClick=\{.*?\}>/g) ?? [];
  assert.equal(buttons.length, 3);
  for (const b of buttons) assert.match(b, /onClick=\{onClick\(/, b);
  assert.match(dialog, /if \(e\.detail < 2\) answer\(/, "the second click of a double click is not an answer");
  assert.match(dialog, /title\.current\?\.focus\(\);\s*\}, \[current\]\);/, "each request starts at its title");
  assert.match(dialog, /<h2 ref=\{title\}[^>]* tabIndex=\{-1\}/, "a title takes the focus only with a tabIndex");
  assert.doesNotMatch(dialog, /autoFocus/, "a button in focus would take a key meant for the last request");
});
