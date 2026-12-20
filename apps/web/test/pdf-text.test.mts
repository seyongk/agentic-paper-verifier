// PDF text extraction: a two-page PDF built here goes through extractPdfText with pdf.js (its Node
// build) and the paper parser, as a PDF opened on the paste screen does in the browser.
import assert from "node:assert/strict";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { parsePlainTextPaper } from "../../../packages/core/src/verifier/index.ts";
import { findReportedTests } from "../../../packages/core/src/verifier/extract.ts";
import { extractPdfText, pageText, usableTitle } from "../src/lib/pdf-layout.ts";

/** A minimal PDF: one Helvetica line per entry, 16 pt apart, and an Info dictionary with Title. */
function makePdf(pages: string[][], title: string): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const objs: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  pages.forEach((lines, i) => {
    const stream = `BT /F1 11 Tf 72 720 Td ${lines.map((l, k) => `${k ? "0 -16 Td " : ""}(${esc(l)}) Tj`).join(" ")} ET`;
    objs[pageIds[i]!] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageIds[i]! + 1} 0 R >>`;
    objs[pageIds[i]! + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  const infoId = objs.length;
  objs[infoId] = `<< /Title (${esc(title)}) >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const pdf = makePdf(
  [
    ["Abstract", "We tested 60 students, t(58) = 2.10, p = .02.", "1 Methods", "Participants were 60 students (41 women)."],
    ["2 Results", "The interaction was F(2, 116) = 2.91, p < .05."],
  ],
  "Microsoft Word - draft.docx",
);
// getDocument takes the buffer over, so later reads use copies.
const pristine = pdf.slice();

const task = getDocument({ data: pdf, disableFontFace: true, enableXfa: false, verbosity: 0 });
const doc = await task.promise;
const parts: string[] = [];
for (let n = 1; n <= doc.numPages; n++) {
  const content = await (await doc.getPage(n)).getTextContent();
  parts.push(pageText(content.items.flatMap((i) => ("str" in i ? [i] : []))));
}
const text = parts.join("\n\n");
assert.equal(doc.numPages, 2);
assert.deepEqual(text.split("\n").slice(0, 4), ["Abstract", "We tested 60 students, t(58) = 2.10, p = .02.", "1 Methods", "Participants were 60 students (41 women)."]);
console.log("PASS pdf.js lines come out one per line");

const paper = parsePlainTextPaper(text, "Draft");
const headings = paper.sections.map((s) => s.heading.toLowerCase());
assert.ok(["abstract", "methods", "results"].every((h) => headings.some((x) => x.includes(h))), JSON.stringify(headings));
assert.ok(paper.sections.some((s) => s.text.includes("F(2, 116) = 2.91")), "the second page's statistic survives");
console.log("PASS the paper parser finds the PDF's sections");

const meta = await doc.getMetadata();
assert.equal(usableTitle(String((meta.info as { Title?: string }).Title)), undefined);
assert.equal(usableTitle("  Ten Minutes of Training Improves Working Memory  "), "Ten Minutes of Training Improves Working Memory");
assert.equal(usableTitle("paper_final.pdf"), undefined);
console.log("PASS editor labels are not taken as the title");

// Items on one baseline without hasEOL join with a space; a baseline move starts a new line.
const at = (str: string, y: number, hasEOL = false) => ({ str, hasEOL, transform: [1, 0, 0, 1, 72, y] });
assert.equal(pageText([at("t(58) =", 700), at("2.10,", 700), at("p = .02", 700), at("Methods", 684)]), "t(58) = 2.10, p = .02\nMethods");
assert.equal(pageText([at("A  ", 700, true), at("", 700), at("B", 684)]), "A\nB");
// A superscript (raised 3 pt at 11 pt) stays on its line; a drop of a line height breaks it.
const sized = (str: string, y: number, size = 11) => ({ str, hasEOL: false, transform: [size, 0, 0, size, 72, y] });
assert.equal(pageText([sized("χ", 700), sized("2", 703, 7), sized("(2, N = 90) = 6.10, p = .047.", 700), sized("Next line", 684)]), "χ2(2, N = 90) = 6.10, p = .047.\nNext line");
const sup = pageText([sized("χ", 700), sized("2", 703, 7), sized("(2, N = 90) = 6.10, p = .047.", 700)]);
const found = parsePlainTextPaper(`Abstract\n${sup}`, "x");
assert.ok(found.sections[0]!.text.includes("χ2(2, N = 90) = 6.10"));
const chi = findReportedTests(sup);
assert.equal(chi.length, 1, JSON.stringify(chi));
assert.equal(chi[0]!.value, "6.10");
console.log("PASS pageText spacing and line breaks");
await task.destroy();

// extractPdfText itself: the whole read, the page limit, the metadata title and Stop.
{
  const copy = () => pristine.slice();
  const all = await extractPdfText(copy(), pdfjs);
  assert.equal(all.pages, 2);
  assert.equal(all.skippedPages, 0);
  assert.equal(all.title, undefined, "an editor label is not a title");
  assert.ok(all.text.includes("t(58) = 2.10") && all.text.includes("F(2, 116) = 2.91"));
  const first = await extractPdfText(copy(), pdfjs, undefined, 1);
  assert.equal(first.skippedPages, 1);
  assert.ok(!first.text.includes("F(2, 116)"));
  const titled = await extractPdfText(makePdf([["Abstract", "Text."]], "Breathing and Memory"), pdfjs);
  assert.equal(titled.title, "Breathing and Memory");
  const stopped = new AbortController();
  stopped.abort(new DOMException("Stopped", "AbortError"));
  await assert.rejects(extractPdfText(copy(), pdfjs, stopped.signal), (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  const midway = new AbortController();
  const reading = extractPdfText(copy(), pdfjs, midway.signal);
  midway.abort(new DOMException("Stopped", "AbortError"));
  await assert.rejects(reading, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  await assert.rejects(extractPdfText(new TextEncoder().encode("not a pdf"), pdfjs));
  console.log("PASS extractPdfText: pages, page limit, title, Stop and a broken file");
}

