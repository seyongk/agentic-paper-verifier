/**
 * Plain text from a PDF the visitor opens, read in the browser with Mozilla's pdf.js: the file is
 * never uploaded. pdf.js and its worker load only when a PDF is opened, from this site's own
 * files, so the page's Content-Security-Policy (script-src and worker-src 'self') holds. Only the
 * text layer is read: a scanned PDF without one yields no text.
 */
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { pageText, usableTitle } from "./pdf-layout.ts";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 200;

export interface PdfText {
  text: string;
  title?: string;
  pages: number;
  /** Pages past MAX_PDF_PAGES, not read. */
  skippedPages: number;
}

export async function readPdfText(file: File): Promise<PdfText> {
  if (file.size > MAX_PDF_BYTES) throw new Error(`${file.name} is over ${MAX_PDF_BYTES / 1024 / 1024} MB.`);
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), disableFontFace: true, enableXfa: false, verbosity: pdfjs.VerbosityLevel.ERRORS });
  try {
    const doc = await task.promise;
    const pages = Math.min(doc.numPages, MAX_PDF_PAGES);
    const parts: string[] = [];
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      // Marked-content entries carry no text; only text items have `str`.
      parts.push(pageText(content.items.flatMap((i) => ("str" in i ? [i] : []))));
      page.cleanup();
    }
    const meta = await doc.getMetadata().catch(() => null);
    const raw = (meta?.info as { Title?: unknown } | undefined)?.Title;
    const title = typeof raw === "string" ? usableTitle(raw) : undefined;
    const text = parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
    return { text, pages: doc.numPages, skippedPages: doc.numPages - pages, ...(title ? { title } : {}) };
  } finally {
    await task.destroy();
  }
}
