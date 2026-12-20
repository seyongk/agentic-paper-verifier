/** Turning pdf.js text items into the plain text the paper parser reads (no pdf.js import, so Node tests can load it). */

/** The part of a pdf.js text item read here. */
export interface PdfTextItem {
  str: string;
  hasEOL: boolean;
  transform: number[];
}

/**
 * One page's text: items in reading order, a line break where pdf.js marks one or where the
 * baseline drops by more than half the font size or jumps up by more than one and a half (a new
 * column; some PDFs never set `hasEOL`), and a space between items on one line that neither side
 * supplies. A superscript or subscript (χ², R²) shifts the baseline less, so it stays on its line
 * and joins its neighbours without a space.
 */
export function pageText(items: readonly PdfTextItem[]): string {
  let out = "";
  let lastY: number | undefined;
  for (const item of items) {
    const y = item.transform[5];
    const size = Math.abs(item.transform[3] ?? 0) || 10;
    const moved = lastY !== undefined && y !== undefined && (lastY - y > size / 2 || y - lastY > size * 1.5);
    if (item.str && moved && !out.endsWith("\n")) out += "\n";
    // A raised or lowered item (χ², R₂) joins its neighbours without a space.
    const sameBaseline = lastY === undefined || y === undefined || Math.abs(y - lastY) <= 1;
    if (item.str && out && sameBaseline && !/\s$/.test(out) && !/^\s/.test(item.str)) out += " ";
    out += item.str;
    if (item.str) lastY = y;
    if (item.hasEOL && !out.endsWith("\n")) out += "\n";
  }
  return out
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n");
}

/** A PDF's Title field, unless it is a file name or an editor's label rather than the paper's title. */
export function usableTitle(raw: string): string | undefined {
  const t = raw.trim();
  if (t.length < 4 || t.length > 300) return undefined;
  if (/\.(docx?|pdf|tex|dvi|rtf|odt)$/i.test(t) || /^(microsoft word|untitled)\b/i.test(t)) return undefined;
  return t;
}
