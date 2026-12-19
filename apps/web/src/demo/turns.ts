import type { ChatMessage, JsonValue, ModelRequest } from "@apv/core";

// Helpers for scripted policies: read the request the runtime sent to one agent invocation.

let seq = 0;
export const id = (tag: string) => `call_${tag}_${++seq}`;

/** Messages of the current invocation after its task message. */
export function turnMessages(req: ModelRequest): { input: string; after: ChatMessage[] } {
  let lastUser = -1;
  req.messages.forEach((m, i) => {
    if (m.role === "user") lastUser = i;
  });
  const input = lastUser >= 0 ? (req.messages[lastUser] as { content: string }).content : "";
  return { input, after: req.messages.slice(lastUser + 1) };
}

export function stepOf(after: ChatMessage[]): number {
  return after.filter((m) => m.role === "assistant").length;
}

/** Tool results of this invocation whose call id starts with `call_<tag>_`. */
export function result(after: ChatMessage[], tag: string): { ok: boolean; data: JsonValue; raw: string } | null {
  const msg = after.find((m): m is Extract<ChatMessage, { role: "tool" }> => m.role === "tool" && m.tool_call_id.startsWith(`call_${tag}_`));
  if (!msg) return null;
  try {
    const parsed = JSON.parse(msg.content) as { outcome?: string; data?: JsonValue };
    return { ok: parsed.outcome === "succeeded", data: parsed.data ?? null, raw: msg.content };
  } catch {
    return { ok: !msg.content.startsWith("Error"), data: msg.content, raw: msg.content };
  }
}

export function lastToolText(after: ChatMessage[], tag: string): string {
  const msg = after.find((m): m is Extract<ChatMessage, { role: "tool" }> => m.role === "tool" && m.tool_call_id.startsWith(`call_${tag}_`));
  return msg?.content ?? "";
}

export const field = (v: JsonValue, k: string): JsonValue | undefined => (v && typeof v === "object" && !Array.isArray(v) ? v[k] : undefined);
export const offers = (req: ModelRequest, pred: (name: string) => boolean) => (req.tools ?? []).some((t) => pred(t.function.name));
