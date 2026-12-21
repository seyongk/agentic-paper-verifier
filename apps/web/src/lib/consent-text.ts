/** The purpose as the dialog shows it. Only a third-party request is cut to its first sentence:
 *  its purpose is the whole tool description plus the destination, which the box below already
 *  shows (the full text stays in the activity log). Other kinds keep every word: an action to
 *  confirm states its consequences, and an MCP tool name comes from its server. */
export function shortPurpose(purpose: string, kind: string): string {
  if (kind !== "third_party_fetch") return purpose.charAt(0).toLowerCase() + purpose.slice(1);
  const own = purpose.replace(/\s*\(website action "[^"]+" contacts [^)]+\)\s*$/, "");
  const first = /^.*?[.!?](?=\s|$)/.exec(own)?.[0] ?? own;
  return first.charAt(0).toLowerCase() + first.slice(1);
}
