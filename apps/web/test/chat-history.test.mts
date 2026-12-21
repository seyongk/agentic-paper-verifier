// The call simulator's exchange was appended to this page's conversation and sent as history: the
// simulated caller got this page's chat, and the next question here continued the caller's exchange.
import assert from "node:assert/strict";
import test from "node:test";
import { askedAboutAnotherPaper, chatHistory } from "../src/lib/chat-history.ts";
import type { ChatEntry } from "../src/session.ts";

const chat: ChatEntry[] = [
  { id: "1", role: "user", text: "Verify the key claims." },
  { id: "2", role: "assistant", text: "8 verdicts." },
  { id: "3", role: "user", text: "Is t(58) = 2.10 right?", caller: "https://caller.example" },
  { id: "4", role: "assistant", text: "No, p = .0401.", caller: "https://caller.example" },
  { id: "5", role: "error", text: "Stopped." },
];

test("a simulated caller starts with no history", () => {
  assert.deepEqual(chatHistory(chat, "https://caller.example"), []);
});

test("this page's history leaves out the caller's exchange and errors", () => {
  assert.deepEqual(chatHistory(chat), [
    { role: "user", content: "Verify the key claims." },
    { role: "assistant", content: "8 verdicts." },
  ]);
});

// Switching from the real paper to the sample after a run left no way to ask about the sample but
// typing: the suggested questions show only in an empty conversation (video script, 2026-12-21).
test("the suggested questions come back when the paper on the left is not the one last asked about", () => {
  const asked: ChatEntry[] = [
    { id: "1", role: "user", text: "Verify the key claims of this paper.", paperId: "real" },
    { id: "2", role: "assistant", text: "3 numbers disagree.", paperId: "real" },
  ];
  assert.equal(askedAboutAnotherPaper(asked, "real"), false);
  assert.equal(askedAboutAnotherPaper(asked, "sample"), true);
  assert.equal(askedAboutAnotherPaper([], "sample"), false, "an empty conversation shows its own suggestions");
  const callerLast: ChatEntry[] = [...asked, { id: "3", role: "user", text: "Is t(58) = 2.10 right?", caller: "https://caller.example" }];
  assert.equal(askedAboutAnotherPaper(callerLast, "real"), false, "a simulated caller's question is not this page's");
});
