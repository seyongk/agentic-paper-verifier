// The call simulator's exchange was appended to this page's conversation and sent as history: the
// simulated caller got this page's chat, and the next question here continued the caller's exchange.
import assert from "node:assert/strict";
import test from "node:test";
import { chatHistory } from "../src/lib/chat-history.ts";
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
