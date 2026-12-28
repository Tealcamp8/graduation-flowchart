export interface PdfTextItemLike {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
}

interface LineItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Rebuild readable lines from pdf.js text items: group items that share a
 * baseline, order them left to right, and add a space where there is a visible
 * gap between items. This mirrors the visual rows of the APAS printout, so the
 * same text parser can read uploaded PDFs and pasted text.
 */
export function linesFromPageItems(items: PdfTextItemLike[]): string[] {
  const rows: { y: number; items: LineItem[] }[] = [];
  for (const item of items) {
    if (typeof item.str !== "string" || !item.str || !item.transform) continue;
    const h = item.height && item.height > 0 ? item.height : Math.abs(item.transform[3]) || 10;
    const entry: LineItem = {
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
