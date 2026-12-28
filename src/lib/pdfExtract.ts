import * as pdfjs from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { linesFromPageItems } from "./pdfLines";
import type { PdfTextItemLike } from "./pdfLines";

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfTextResult {
  text: string;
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
      lines.push(...linesFromPageItems(content.items as PdfTextItemLike[]));
    }
    return { text: lines.join("\n") };
  } finally {
    try {
      await task.destroy();
    } catch {
      // ignore clean-up errors
    }
  }
}
