import type { ChatEntry } from "../session.ts";

/**
 * The earlier turns a run is given. A simulated caller site starts with none: it has not seen this
 * page's conversation. Its exchange is kept out of this page's own history, as it would be on the
 * caller's page, so a later question here does not continue it.
 */
export function chatHistory(chat: ChatEntry[], caller?: string): { role: "user" | "assistant"; content: string }[] {
  if (caller) return [];
  return chat
    .filter((c) => c.role !== "error" && !c.caller)
    .slice(-12)
    .map((c) => ({ role: c.role as "user" | "assistant", content: c.text }));
}

/**
 * Whether the paper on the left is not the one this page's last question asked about, so the
 * suggested questions show again: they show only in an empty conversation, and switching papers
 * keeps the conversation. A simulated caller's question is not this page's.
 */
export function askedAboutAnotherPaper(chat: ChatEntry[], paperId: string | undefined): boolean {
  const last = chat.findLast((c) => c.role === "user" && !c.caller);
  return last !== undefined && last.paperId !== paperId;
}
