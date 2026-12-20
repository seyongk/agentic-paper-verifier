/**
 * Turning a PDF into the plain text the paper parser reads. pdf.js is passed in, not imported, so
 * Node tests can run this with pdf.js's Node build; the page loads it lazily (pdf-text.ts).
 */
import type * as PdfJs from "pdfjs-dist";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 200;

export interface PdfText {
  text: string;
  title?: string;
  pages: number;
  /** Pages past the page limit, not read. */
  skippedPages: number;
}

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

/** Read a PDF's text layer, at most `maxPages` pages. Aborting `signal` stops the read and destroys the document. */
export async function extractPdfText(data: Uint8Array, pdfjs: Pick<typeof PdfJs, "getDocument" | "VerbosityLevel">, signal?: AbortSignal, maxPages = MAX_PDF_PAGES): Promise<PdfText> {
  signal?.throwIfAborted();
  const task = pdfjs.getDocument({ data, disableFontFace: true, enableXfa: false, verbosity: pdfjs.VerbosityLevel.ERRORS });
  const stop = () => void task.destroy();
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const doc = await task.promise;
    const pages = Math.min(doc.numPages, maxPages);
    const parts: string[] = [];
    for (let n = 1; n <= pages; n++) {
      signal?.throwIfAborted();
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      // Marked-content entries carry no text; only text items have `str`.
      parts.push(pageText(content.items.flatMap((i) => ("str" in i ? [i] : []))));
      page.cleanup();
    }
    signal?.throwIfAborted();
    const meta = await doc.getMetadata().catch(() => null);
    const raw = (meta?.info as { Title?: unknown } | undefined)?.Title;
    const title = typeof raw === "string" ? usableTitle(raw) : undefined;
    const text = parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text, pages: doc.numPages, skippedPages: doc.numPages - pages, ...(title ? { title } : {}) };
  } catch (err) {
    // A destroyed task rejects with its own error; report the abort instead.
    signal?.throwIfAborted();
    throw err;
  } finally {
    signal?.removeEventListener("abort", stop);
    await task.destroy();
  }
}
