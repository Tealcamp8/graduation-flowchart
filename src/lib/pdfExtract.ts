import * as pdfjs from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface TextItemLike {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfTextResult {
  text: string;
  lineCount: number;
  pageCount: number;
}

/**
 * Rebuild readable lines from pdf.js text items: group items that share a
 * baseline, order them left to right, and add a space where there is a visible
 * gap between items. This mirrors the visual rows of the APAS printout, so the
 * same text parser can read uploaded PDFs and pasted text.
 */
function linesFromPageItems(
  items: { str?: string; transform?: number[]; width?: number; height?: number }[],
): string[] {
  const rows: { y: number; items: TextItemLike[] }[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || !item.str || !item.transform) continue;
    const h = item.height && item.height > 0 ? item.height : Math.abs(item.transform[3]) || 10;
    const entry: TextItemLike = {
      str: item.str,
      x: item.transform[4],
      y: item.transform[5],
      w: item.width ?? 0,
      h,
    };
    let row = rows.find((r) => Math.abs(r.y - entry.y) <= 2.6);
    if (!row) {
      row = { y: entry.y, items: [] };
      rows.push(row);
    }
    row.items.push(entry);
  }
  rows.sort((a, b) => b.y - a.y);
  const out: string[] = [];
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let text = "";
    let lastEnd = -Infinity;
    for (const item of row.items) {
      if (text && item.x - lastEnd > Math.max(1.4, item.h * 0.1)) text += " ";
      text += item.str;
      lastEnd = item.x + item.w;
    }
    const clean = text.replace(/\s+/g, " ").trim();
    if (clean) out.push(clean);
  }
  return out;
}

/** Extract text lines from a PDF file's bytes in the browser. */
export async function extractTextFromPdf(data: ArrayBuffer): Promise<PdfTextResult> {
  const task = pdfjs.getDocument({
    data: new Uint8Array(data),
    useWorkerFetch: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const lines: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      lines.push(...linesFromPageItems(content.items as { str?: string; transform?: number[]; width?: number; height?: number }[]));
    }
    return { text: lines.join("\n"), lineCount: lines.length, pageCount: doc.numPages };
  } finally {
    try {
      await task.destroy();
    } catch {
      // ignore clean-up errors
    }
  }
}
