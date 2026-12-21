/** The purpose in one sentence: a site action's purpose is its whole tool description plus the
 *  destination, which the box below already shows. The full text stays in the activity log. */
export function shortPurpose(purpose: string): string {
  const own = purpose.replace(/\s*\(website action "[^"]+" contacts [^)]+\)\s*$/, "");
  const first = /^.*?[.!?](?=\s|$)/.exec(own)?.[0] ?? own;
  return first.charAt(0).toLowerCase() + first.slice(1);
}
