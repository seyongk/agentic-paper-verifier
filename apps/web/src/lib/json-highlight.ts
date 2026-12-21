/** How much of a text JsonView colours. A string token that never closes makes the token regex
 *  scan to the end from every quote, so the time grows with the square of the length (about
 *  0.5 s for 32,000 characters a peer or a model could send); past this the text shows plain. */
export const HIGHLIGHT_MAX = 4000;

const TOKEN = /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|\btrue\b|\bfalse\b|\bnull\b)/g;

/** The text split into plain parts (even indexes) and JSON tokens (odd indexes); the last part
 *  holds anything past HIGHLIGHT_MAX uncoloured. */
export function jsonParts(text: string): string[] {
  const parts = text.slice(0, HIGHLIGHT_MAX).split(TOKEN);
  if (text.length > HIGHLIGHT_MAX) parts[parts.length - 1] += text.slice(HIGHLIGHT_MAX);
  return parts;
}
