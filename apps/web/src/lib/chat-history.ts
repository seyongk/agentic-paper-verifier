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
