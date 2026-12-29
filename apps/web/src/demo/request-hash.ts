import type { ChatMessage, ModelRequest } from "@apv/core";

/** The messages without today's date, which the runtime tells each agent in the notes after its instructions. A date in a paper or its code stays. */
export const undated = (messages: ChatMessage[]): ChatMessage[] =>
  messages.map((m) => (m.role === "system" ? { ...m, content: m.content.replace(/(\n---\nRuntime notes:\n- Today is )\d{4}-\d\d-\d\d(?=\.)/, "$1another day") } : m));

/** What a model was given: its messages, but for today's date, and its tools. */
export async function requestHash({ messages, tools = [] }: Pick<ModelRequest, "messages" | "tools">): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([undated(messages), tools])));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
