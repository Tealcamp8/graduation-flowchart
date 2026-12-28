import { describe, expect, test } from "bun:test";
import { linesFromPageItems } from "./pdfLines";
import type { PdfTextItemLike } from "./pdfLines";

function item(str: string, x: number, y: number, width = 20, height = 10): PdfTextItemLike {
  return { str, transform: [height, 0, 0, height, x, y], width, height };
}

describe("linesFromPageItems", () => {
  test("groups items by baseline, orders rows top-down and inserts spaces at visual gaps", () => {
    const lines = linesFromPageItems([
      item("World", 42, 100),
      item("Hello", 10, 100),
      item("SP27 3CS 1632", 10, 700),
      item("4.0 AF FT Data Structures", 120, 700),
    ]);
    expect(lines).toEqual(["SP27 3CS 1632 4.0 AF FT Data Structures", "Hello World"]);
  });

  test("joins touching items without a space and merges near-baseline items", () => {
    const lines = linesFromPageItems([
      item("MATH", 10, 200, 30),
      item("3280", 40, 200.8, 25),
      item("4.0", 75, 201.6, 18),
    ]);
    expect(lines).toEqual(["MATH3280 4.0"]);
  });

  test("ignores empty or incomplete items and trims whitespace", () => {
    const lines = linesFromPageItems([
      { str: "", transform: [10, 0, 0, 10, 0, 50], width: 0, height: 10 },
      { transform: [10, 0, 0, 10, 0, 40] },
      item("  Select   from:  ", 10, 30),
    ]);
    expect(lines).toEqual(["Select from:"]);
  });

  test("returns no lines for an empty page", () => {
    expect(linesFromPageItems([])).toEqual([]);
  });
});
