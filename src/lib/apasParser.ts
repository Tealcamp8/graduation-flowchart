import { apasTermToId, termIndex } from "./terms";
import type { TakenCourse } from "./types";

/**
 * Deterministic APAS text parser. It reads text from:
 * - APAS "Audit Results" PDFs printed from the web page (via pdf.js),
 * - text copied out of those PDFs or the APAS page,
 * - plain layout text from `pdftotext -layout`.
 *
 * No AI is used. The parser recognizes requirement headings, "Select from:"
 * course pools and course-table rows, then maps them to the same keys as the
 * bundled audit data.
 */

export type ReportKind = "major" | "minor";

export interface ParsedReport {
  kind: ReportKind;
  program: string;
  taken: TakenCourse[];
  pools: Record<string, string[]>;
  warnings: string[];
}

export type ParseOutcome =
  | { ok: true; reports: ParsedReport[] }
  | { ok: false; error: string };

/** Pool keys the web app reads for Computer Engineering BSCpE. */
export const REQUIRED_MAJOR_POOLS = [
  "ORALCOMM:0",
  "WRIT:0",
  "RACEJUST:0",
  "FINEARTS2:0",
  "FINEARTS2:1",
  "HUMAN:0",
  "SOCSCI:0",
  "NATSCI2:0",
  "NATSCILAB:0",
  "CULTDIV:0",
  "MCOR2CPE:0",
  "MCOR3CPE:0",
  "MCOR4CPE:0",
  "MCOR4CPE:1",
  "MCOR5CPE:0",
  "MFND4CPE:0",
  "MFND5CPE:0",
  "MFND6CPE:0",
  "MELE-CPE:0",
  "MELE-CPE:1",
  "MELE-CPE:2",
  "MADV-3130:0",
];

/** Pool keys the web app reads for the Arts in Media Minor. */
export const REQUIRED_MINOR_POOLS = ["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"];

/** Requirement heading (as printed in the audit) -> pool key prefix. */
export const TITLE_KEYS: Record<string, string> = {
  "Oral Communication and Languages": "ORALCOMM",
  "Writing and Information Literacy": "WRIT",
  "Theorizing Race, Power, and Justice": "RACEJUST",
  "Fine Arts": "FINEARTS2",
  Humanities: "HUMAN",
  "Social Sciences": "SOCSCI",
  "Natural Sciences": "NATSCI2",
  "Natural Sciences Lab": "NATSCILAB",
  "Global Perspectives": "GLOBAL",
  "Cultural Diversity in the United States": "CULTDIV",
  Sustainability: "SUSTAIN",
  "Introduction to Electrical and Computer Engineering": "MCOR1CPE",
  Foundations: "MCOR2CPE",
  "Calculus I and II": "MFND0CPE",
  "Physics Foundations": "MFND1CPE",
  "Advanced Mathematics and Statistics": "MFND4CPE",
  "Advanced Computer Science": "MCOR3CPE",
  "Economics Foundations": "MFND5CPE",
  "Engineering Core": "MCOR4CPE",
  Ethics: "MFND6CPE",
  "EE Electives": "MELE-CPE",
  "Advanced Writing": "MADV-3130",
  "Senior Design": "MCOR5CPE",
  Core: "NCOREARTM",
  "Interdisciplinary Electives": "NELE1ARTM",
  "Experiential Electives": "NELE2ARTM",
  "University of Minnesota Duluth Upper-Division Minor": "NRES-ARTM",
  "University of Minnesota Duluth Upper-Division Major": "NRES-CPE",
  "Degree-Applicable Program Credits": "NEEDTOTHR",
  "Minimum Degree Credits": "DEGCR124",
};

// Short or variant headings seen in some APAS layouts.
const TITLE_ALIASES: Record<string, string> = {
  "oral communication": "ORALCOMM",
  "writing & information literacy": "WRIT",
  "writing and information literacy": "WRIT",
  "theorizing race, power & justice": "RACEJUST",
  "theorizing race, power and justice": "RACEJUST",
  "cultural diversity in the u.s.": "CULTDIV",
  "cultural diversity in the us": "CULTDIV",
  "university of minnesota duluth upper-division minor credits completed": "NRES-ARTM",
  "arts in media minor core": "NCOREARTM",
};

const TITLE_LOOKUP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [title, key] of Object.entries(TITLE_KEYS)) map[title.toLowerCase()] = key;
  for (const [title, key] of Object.entries(TITLE_ALIASES)) map[title.toLowerCase()] = key;
  return map;
})();

// Headings that close the current requirement section. They do not start a
// section we read pools from.
const STOP_HEADING_RE =
  /^(summary$|elective credits\b|detail of course attempts\b|support resources\b|liberal education knowledge domain\b|non-applicable\b|university credit and gpa\b|computer engineering bscpe -|arts in media minor requirements\b|liberal education core\b|at least one requirement\b|open all sections\b|how to read this audit\b)/i;

const LIST_STOP_WORDS = new Set([
  "term",
  "course",
  "courses",
  "credit",
  "credits",
  "grade",
  "grades",
  "title",
  "status",
  "needs",
  "earned",
  "enrolled",
]);

// ---------------------------------------------------------------------------
// Line normalization
// ---------------------------------------------------------------------------
function cleanLine(raw: string): string {
  return raw
    .replace(/\f/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[0-9]{1,2}\)\s*/, "");
}

export function normalizeLines(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split("\n").map(cleanLine);
}

/** True if a line looks like part of a "Select from:" course list. */
export function isListLikeLine(line: string): boolean {
  const text = line.trim();
  if (!text || text.includes(":") || !/\d/.test(text)) return false;
  for (const raw of text.split(/\s+/)) {
    for (const piece of raw.split(",")) {
      const word = piece.replace(/^[;&()]+|[;&()]+$/g, "");
      if (!word) continue;
      if (word === "or" || word === "and" || word === "&") continue;
      if (LIST_STOP_WORDS.has(word.toLowerCase())) return false;
      // Department token ("3ART", "FAART", "1MU", "H") or course number ("1103", "1001").
      if (/^[0-9]?[A-Z]{1,5}[0-9]{0,4}$/.test(word)) continue;
      if (/^[0-9]{3,4}[A-Z]?$/.test(word)) continue;
      return false;
    }
  }
  return true;
}

function isPoolFiller(line: string): boolean {
  if (!line) return true;
  if (/^(needs|earned|in progress|in prog)\b/i.test(line)) return true;
  if (/^\(?\s*\d+(\.\d+)?\s*credits?\b/i.test(line)) return true;
  if (/^\d+\s+(course|courses|requirement|requirements|group|groups)\b/i.test(line)) return true;
  if (/^(term|course|credit|grade|title|status)$/i.test(line)) return true;
  if (/^term\s+course\b/i.test(line) || /^course\s+credit\b/i.test(line)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Pool tokenizer: "3AMIN 1103,1104 3COMM 1112 3EE 4746 or 4745" -> codes
// ---------------------------------------------------------------------------
function normNumber(num: string): string {
  const upper = num.toUpperCase();
  return upper.length === 3 ? `1${upper}` : upper;
}

export function tokenizePool(text: string): string[] {
  const codes: string[] = [];
  const seen = new Set<string>();
  let lastDept = "";
  let pendingDept = "";
  const add = (dept: string, num: string) => {
    if (!dept || dept === "FAART") return;
    const code = `${dept} ${normNumber(num)}`;
    if (!seen.has(code)) {
      seen.add(code);
      codes.push(code);
    }
  };

  for (const raw of text.split(/\s+/)) {
    const word = raw.replace(/^[,;]+|[,;]+$/g, "");
    if (!word || word === "or" || word === "and" || word === "&") continue;
    if (/^[0-9]{3,4}[A-Z]?$/.test(word)) {
      const dept = pendingDept || lastDept;
      pendingDept = "";
      add(dept, word);
      continue;
    }
    const deptMatch = /^([0-9]?)([A-Z]{2,5})$/.exec(word);
    if (deptMatch) {
      lastDept = deptMatch[2];
      pendingDept = lastDept;
      continue;
    }
    const parts = word.split(/[,&]/).filter(Boolean);
    if (parts.length > 1) {
      for (const part of parts) {
        if (/^[0-9]{3,4}[A-Z]?$/.test(part)) {
          const dept = pendingDept || lastDept;
          pendingDept = "";
          add(dept, part);
        }
      }
      continue;
    }
    // Unknown token (for example the "H" in "FAART H"): drop bare-number context.
    pendingDept = "";
    lastDept = "";
  }
  return codes;
}

// ---------------------------------------------------------------------------
// Requirement sections
// ---------------------------------------------------------------------------
interface Section {
  key: string;
  title: string;
  start: number;
  end: number;
}

function headingKey(clean: string): string | null {
  const found = TITLE_LOOKUP[clean.toLowerCase()];
  if (found) return found;
  return null;
}

function findSections(lines: string[]): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const key = headingKey(line);
    if (key) {
      if (current) current.end = i - 1;
      current = { key, title: line, start: i, end: i };
      sections.push(current);
      continue;
    }
    if (STOP_HEADING_RE.test(line)) {
      if (current) {
        current.end = i - 1;
        current = null;
      }
      continue;
    }
    if (current) current.end = i;
  }
  return sections;
}

function extractPools(lines: string[], section: Section): string[][] {
  const pools: string[][] = [];
  let i = section.start;
  while (i <= section.end) {
    const line = lines[i];
    const pos = line.indexOf("Select from:");
    if (pos === -1) {
      i += 1;
      continue;
    }
    const parts: string[] = [];
    const rest = line.slice(pos + "Select from:".length).trim();
    if (rest) parts.push(rest);
    let j = i + 1;
    while (j <= section.end) {
      const t = lines[j];
      if (!t) {
        j += 1;
        continue;
      }
      if (t.includes("Select from:")) break;
      if (isListLikeLine(t)) {
        parts.push(t);
        j += 1;
        continue;
      }
      if (isPoolFiller(t)) {
        j += 1;
        continue;
      }
      // Text extracted without layout can interleave table cell fragments
      // between "Select from:" and the list. Skip them until the list starts.
      if (parts.length === 0) {
        j += 1;
        continue;
      }
      break;
    }
    const codes = tokenizePool(parts.join(" "));
    if (codes.length > 0) pools.push(codes);
    i = Math.max(j, i + 1);
  }
  return pools;
}

// ---------------------------------------------------------------------------
// Taken course rows
// ---------------------------------------------------------------------------
const COURSE_ROW_RE =
  /\b(SP|SU|F)\s?(\d{2})\s+([0-9]?)([A-Z]{2,5})\s?([0-9]{3,4}[A-Z]?)\s+([0-9]+\.[0-9]+)\s+(AF|IP|FT|[A-F][+-]?|T[0-9]|N[0-9]|W)(?![A-Za-z0-9])([^\n]*)/g;

function termOrderValue(term: string): number {
  const id = apasTermToId(term);
  if (!id) return -1;
  return termIndex(id);
}

export function parseCourseRowsFromText(text: string): TakenCourse[] {
  const byCode = new Map<string, TakenCourse>();
  COURSE_ROW_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COURSE_ROW_RE.exec(text)) !== null) {
    const [, prefix, year, , dept, number, creditText, gradeRaw, restRaw] = match;
    const grade = gradeRaw.toUpperCase();
    const rest = (restRaw ?? "").trim();
    const flagMatch = /\b(FT|IP)\b/.exec(rest);
    const flags = flagMatch ? flagMatch[1] : "";
    const term = prefix === "F" ? `F ${year}` : `${prefix}${year}`;
    let title = rest.replace(/^(FT|IP|AF)\b\s*/i, "").trim();
    // A wrapped cell may leave a short fragment that is not a title.
    if (title.length < 2 || /^(AP|IB|FT|IP)\b/i.test(title) || !/[A-Za-z]{2}/.test(title)) title = "";
    if (title.length > 90) title = title.slice(0, 90).trim();
    const inProgress = grade === "AF" || grade === "IP" || grade === "FT" || flags.length > 0;
    const row: TakenCourse = {
      code: `${dept} ${number.toUpperCase()}`,
      term,
      credits: Number(creditText),
      grade,
      inProgress,
      title,
    };
    const prev = byCode.get(row.code);
    if (!prev) {
      byCode.set(row.code, row);
    } else if (prev.grade === "W" && grade !== "W") {
      byCode.set(row.code, row);
    }
  }
  return [...byCode.values()]
    .filter((row) => row.grade !== "W")
    .sort((a, b) => termOrderValue(a.term) - termOrderValue(b.term) || a.code.localeCompare(b.code));
}

// ---------------------------------------------------------------------------
// Public parser
// ---------------------------------------------------------------------------
function uniqueCodes(codes: string[]): string[] {
  return [...new Set(codes)];
}

export function parseApasText(text: string): ParseOutcome {
  if (!text || !text.trim()) {
    return { ok: false, error: "There is no text to parse. Paste the report text or choose a PDF." };
  }
  const lines = normalizeLines(text);
  if (lines.every((l) => !l)) {
    return { ok: false, error: "No readable text was found. A scanned PDF cannot be read. Copy and paste the text instead." };
  }

  const sections = findSections(lines);
  const pools: Record<string, string[]> = {};
  for (const section of sections) {
    const found = extractPools(lines, section);
    found.forEach((codes, idx) => {
      const key = `${section.key}:${idx}`;
      const prev = pools[key];
      pools[key] = prev ? uniqueCodes([...prev, ...codes]) : codes;
    });
  }

  const presentMajor = REQUIRED_MAJOR_POOLS.filter((key) => (pools[key]?.length ?? 0) > 0);
  const presentMinor = REQUIRED_MINOR_POOLS.filter((key) => (pools[key]?.length ?? 0) > 0);

  if (presentMajor.length === 0 && presentMinor.length === 0) {
    return {
      ok: false,
      error:
        "No APAS requirement lists were found in this text. Use the Audit Results page or PDF for Computer Engineering BSCpE or the Arts in Media Minor.",
    };
  }
  if (presentMajor.length > 0 && presentMajor.length < REQUIRED_MAJOR_POOLS.length) {
    const missing = REQUIRED_MAJOR_POOLS.filter((key) => !presentMajor.includes(key));
    return {
      ok: false,
      error: `The Computer Engineering BSCpE report looks incomplete. Missing course lists: ${missing.join(", ")}. Use the full Audit Results page or PDF.`,
    };
  }
  if (presentMinor.length > 0 && presentMinor.length < REQUIRED_MINOR_POOLS.length) {
    const missing = REQUIRED_MINOR_POOLS.filter((key) => !presentMinor.includes(key));
    return {
      ok: false,
      error: `The Arts in Media Minor report looks incomplete. Missing course lists: ${missing.join(", ")}. Use the full Audit Results page or PDF.`,
    };
  }

  const rowsFor = (key: string): TakenCourse[] => {
    const rows: TakenCourse[] = [];
    const seen = new Set<string>();
    for (const section of sections.filter((s) => s.key === key)) {
      const sectionText = lines.slice(section.start, Math.max(section.start, section.end) + 1).join("\n");
      for (const row of parseCourseRowsFromText(sectionText)) {
        if (seen.has(row.code)) continue;
        seen.add(row.code);
        rows.push(row);
      }
    }
    return rows.sort(
      (a, b) => termOrderValue(a.term) - termOrderValue(b.term) || a.code.localeCompare(b.code),
    );
  };

  const reports: ParsedReport[] = [];
  if (presentMajor.length === REQUIRED_MAJOR_POOLS.length) {
    const majorPools: Record<string, string[]> = {};
    for (const key of REQUIRED_MAJOR_POOLS) majorPools[key] = pools[key];
    const taken = rowsFor("NEEDTOTHR");
    const warnings: string[] = [];
    if (taken.length === 0) {
      warnings.push("No taken courses were found in the Degree-Applicable Program Credits table.");
    }
    reports.push({
      kind: "major",
      program: "Computer Engineering BSCpE",
      taken,
      pools: majorPools,
      warnings,
    });
  }
  if (presentMinor.length === REQUIRED_MINOR_POOLS.length) {
    const minorPools: Record<string, string[]> = {};
    for (const key of REQUIRED_MINOR_POOLS) minorPools[key] = pools[key];
    const taken = rowsFor("NCOREARTM");
    const warnings: string[] = [];
    if (taken.length === 0) {
      warnings.push("No taken courses were found in the minor Core table.");
    }
    reports.push({
      kind: "minor",
      program: "Arts in Media Minor",
      taken,
      pools: minorPools,
      warnings,
    });
  }
  return { ok: true, reports };
}
