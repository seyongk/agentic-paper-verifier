/**
 * Plain text from a PDF the visitor opens, read in the browser with Mozilla's pdf.js: the file is
 * never uploaded. pdf.js and its worker load only when a PDF is opened, from this site's own
 * files, so the page's Content-Security-Policy (script-src and worker-src 'self') holds. Only the
 * text layer is read: a scanned PDF without one yields no text.
 */
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { extractPdfText, MAX_PDF_BYTES, type PdfText } from "./pdf-layout.ts";

export { MAX_PDF_PAGES } from "./pdf-layout.ts";

export async function readPdfText(file: File, signal?: AbortSignal): Promise<PdfText> {
  if (file.size > MAX_PDF_BYTES) throw new Error(`${file.name} is over ${MAX_PDF_BYTES / 1024 / 1024} MB.`);
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return extractPdfText(new Uint8Array(await file.arrayBuffer()), pdfjs, signal);
}
