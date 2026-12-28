import { apasTermToId, termIndex } from "./terms";
import type { ParsedRequirement, Section as PlanSection, TakenCourse } from "./types";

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
  /** "curated" reports map to the bundled CE/Arts curriculum; "generic" reports carry their own requirement list. */
  format?: "curated" | "generic";
  requirements?: ParsedRequirement[];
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

  const curatedProgram = /Computer Engineering\s+BSCpE|Arts in Media Minor/i.test(text);
  const genericLayout = /Prepared On|(?:Major|Pre-Major|Minor)\s+Requirements\b/i.test(text) && !curatedProgram;
  if (!curatedProgram && genericLayout) {
    return parseGenericApas(text);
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

// ===========================================================================
// Generic APAS parser: any program layout
// ===========================================================================

const GENERIC_HEADINGS = [
  "Logic and Quantitative Reasoning",
  "Oral Communication and Languages",
  "Writing and Information Literacy",
  "Theorizing Race, Power, and Justice",
  "Cultural Diversity in the United States",
  "Natural Sciences Lab",
  "Natural Sciences",
  "Global Perspectives",
  "Social Sciences",
  "Fine Arts",
  "Humanities",
  "Sustainability",
  "Learning in Community",
  "Complete a Second Field of Study",
  "Second Field of Study",
  "University of Minnesota Duluth Upper-Division Major Credits Completed",
  "University of Minnesota Duluth Upper-Division Minor Credits Completed",
  "Major Credits and GPA",
  "Pre-Major Credits and GPA",
  "Major Admission Requirements",
  "Advanced Writing",
  "Biology Core",
  "Chemistry Core",
  "Life Science Core",
  "Life Science Foundations",
  "Communications in Biology",
  "Mathematics Foundations",
  "Statistics Foundations",
  "Lab Requirement Summary",
  "Electives",
  "Core",
  "Foundations",
  "Ethics",
  "EE Electives",
  "Senior Design",
  "Genetics",
  "Evolution",
  "Statistics",
  "Capstone",
  "Internship",
  "Writing Intensive",
  "Key Topics",
  "Summary",
  "Minimum Degree Credits",
].sort((a, b) => b.length - a.length);

const GENERIC_HEADING_LOWER = GENERIC_HEADINGS.map((h) => ({ heading: h, lower: h.toLowerCase() }));

const ROW_START_SOURCE = String.raw`(?:SP|SU|F)\s?\d{2}\s+[0-9]?[A-Z]{2,5}\s?\d{3,4}[A-Z]?\s+[0-9]+\.[0-9]+\s+(?:AF|IP|FT|[A-F][+-]?|T[0-9]|N[0-9]|W)\b`;
const ROW_START_AT_START_RE = new RegExp(`^${ROW_START_SOURCE}`);
const DENSE_SPLIT_RE = new RegExp(
  `Select from:|Needs:|Earned:|Term\\s+Course\\s+Credit\\s+Grade\\s+Title\\b|\\d+\\)\\s|In\\s+prog:|Open All Sections|Close All Sections|Part\\s+[IVX]+\\.|-----\\s*End of Report\\s*-----|University Credit and GPA Requirements|Liberal Education Core\\s*\\(20\\d\\d-20\\d\\d Catalog\\)|Minimum Degree Credits|Degree-Applicable Program Credits|Elective Credits:|Non-Applicable Elective Credits|Detail of Course Attempts|Support Resources|Liberal Education Knowledge Domain Possible Courses|${ROW_START_SOURCE}`,
);

const STOP_SECTION_RE =
  /\b(Elective Credits:|Non-Applicable Elective Credits|Degree-Applicable Program Credits|Detail of Course Attempts|Support Resources|Liberal Education Knowledge Domain Possible Courses)\b/i;
const SUMMARY_STOP_RE = /\bSummary\b(?=\s*(?:$|Select from:|Term\b))/i;

const SECTION_HEADING_RE =
  /[A-Z][A-Za-z&().' -]{2,90}?\s*(?:-\s*)?(Major|Pre-Major|Minor)\s+Requirements\b/;

function stripPageFurniture(line: string): boolean {
  return (
    !line ||
    /^Open All Sections$/i.test(line) ||
    /^Close All Sections$/i.test(line) ||
    /^Term\s+Course\s+Credit\s+Grade\s+Title$/i.test(line) ||
    /^-----\s*End of Report\s*-----$/i.test(line)
  );
}

/** Split dense single-line APAS exports into logical rows before parsing. */
function genericLines(text: string): string[] {
  const out: string[] = [];
  for (const rawLine of text.replace(/\r\n?/g, "\n").split("\n")) {
    let line = rawLine.replace(/\f/g, " ").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    let rest = line;
    while (rest.length > 0) {
      const tail = rest.slice(1);
      const match = DENSE_SPLIT_RE.exec(tail);
      if (!match) {
        out.push(rest);
        break;
      }
      const idx = match.index + 1;
      if (idx > 0) out.push(rest.slice(0, idx));
      rest = rest.slice(idx);
    }
  }
  return out.map((l) => l.trim()).filter((l) => !stripPageFurniture(l));
}

function extractProgramName(lines: string[], rawText: string): string {
  const preparedIdx = lines.findIndex((l) => /\bPrepared On\b/i.test(l));
  let candidate = "";
  if (preparedIdx > 0) {
    candidate = lines[preparedIdx - 1];
  } else if (preparedIdx === 0) {
    candidate = lines[0].slice(0, lines[0].indexOf("Prepared On"));
  }
  candidate = candidate
    .replace(/^.*?,\s*\S+\s+/, "")
    .replace(/\bAudit Results\b/i, "")
    .replace(/\bPrepared On\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (candidate.length >= 2 && candidate.length <= 100 && !/^\d/.test(candidate)) return candidate;

  const headingMatch = SECTION_HEADING_RE.exec(rawText.replace(/\s+/g, " "));
  if (headingMatch) {
    return headingMatch[0]
      .replace(/\s*(?:-\s*)?(?:Major|Pre-Major|Minor)\s+Requirements\b/i, "")
      .replace(/\.$/, "")
      .trim();
  }
  return "Uploaded APAS program";
}

function genericKind(program: string): ReportKind {
  return /\bminor\b/i.test(program) && !/\bmajor\b/i.test(program) ? "minor" : "major";
}

interface PoolSplit {
  codes: string[];
  rest: string;
}

/** Tokenize a pool and return the unused trailing text (usually the next heading). */
function splitPoolText(text: string): PoolSplit {
  const codes: string[] = [];
  const seen = new Set<string>();
  let lastDept = "";
  let pendingDept: string | null = null;
  let pendingStart = -1;
  let restStart: number | null = null;
  const tokenRe = /[A-Za-z0-9]+/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(text)) !== null) {
    const raw = m[0];
    const start = m.index;
    const upper = raw.toUpperCase();
    const lower = raw.toLowerCase();
    if (lower === "or" || lower === "and") {
      if (codes.length === 0 && pendingDept === null) {
        restStart = start;
        break;
      }
      continue;
    }
    if (/^[0-9]{3,4}[A-Z]?$/.test(upper)) {
      const dept = pendingDept || lastDept;
      if (!dept) {
        restStart = pendingStart >= 0 ? pendingStart : start;
        break;
      }
      if (dept !== "FAART") {
        const code = `${dept} ${normNumber(upper)}`;
        if (!seen.has(code)) {
          seen.add(code);
          codes.push(code);
        }
      }
      lastDept = dept;
      pendingDept = null;
      pendingStart = -1;
      continue;
    }
    const deptMatch = /^([0-9]?)([A-Z]{2,5})$/.exec(upper);
    if (deptMatch) {
      const dept = deptMatch[2];
      if (pendingDept === null) pendingStart = start;
      pendingDept = dept;
      lastDept = dept;
      continue;
    }
    // Single stray letters (the "H" in "FAART H") are ignored, as in curated pools.
    if (upper.length === 1) continue;
    restStart = pendingStart >= 0 ? pendingStart : start;
    break;
  }
  if (restStart === null) restStart = pendingStart >= 0 ? pendingStart : text.length;
  return { codes, rest: text.slice(restStart).trim() };
}

function findTrailingHeading(text: string): { heading: string; before: string; index: number } | null {
  const lower = text.toLowerCase();
  for (const item of GENERIC_HEADING_LOWER) {
    const idx = lower.lastIndexOf(item.lower);
    if (idx < 0 || idx + item.lower.length !== lower.length) continue;
    if (idx > 0 && /[A-Za-z]/.test(text[idx - 1])) continue;
    const before = text.slice(0, idx).trim();
    return { heading: text.slice(idx).trim(), before, index: idx };
  }
  return null;
}

function findLeadingHeading(text: string): { heading: string; rest: string } | null {
  const lower = text.toLowerCase();
  for (const item of GENERIC_HEADING_LOWER) {
    if (!lower.startsWith(item.lower)) continue;
    const next = text[item.lower.length];
    if (next && /[A-Za-z0-9]/.test(next)) continue;
    return { heading: text.slice(0, item.lower.length).trim(), rest: text.slice(item.lower.length).trim() };
  }
  return null;
}

function headingFromRest(rest: string, program: string): string | null {
  let text = rest.replace(/^[\s:;,.\-–—]+/, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  if (STOP_SECTION_RE.test(text) || SECTION_HEADING_RE.test(text) || /Liberal Education Core/i.test(text)) return null;
  const trailing = findTrailingHeading(text);
  if (trailing && !/^Summary$/i.test(trailing.heading)) return trailing.heading;
  const leading = findLeadingHeading(text);
  if (leading) {
    if (/^Summary$/i.test(leading.heading)) return null;
    return leading.heading;
  }
  text = text
    .replace(/\s+(?:You|This|Please|Before|BIOL\s+\d|Take|Includes|Review|Note)\b.*$/i, "")
    .replace(/\s+(?:All courses|A second|A course)\b.*$/i, "")
    .trim();
  if (text.length < 2 || text.length > 80) return null;
  if (/^(This|You|Please|A|An|The|Take|Includes?|Review|Note|Before|All|If|Students?)\b/i.test(text)) return null;
  if (/\d/.test(text)) return null;
  if (text.split(/\s+/).length > 10) return null;
  if (/repeatable|applicable/i.test(text)) return null;
  if (program && text.toLowerCase() === program.toLowerCase()) return null;
  return text;
}

function detectSectionHeading(
  text: string,
): { section: PlanSection; index: number; length: number } | null {
  const candidates: { section: PlanSection; index: number; length: number }[] = [];
  const lec = /Liberal Education(?: Core)?(?:\s*\([^)]*\))?/i.exec(text);
  if (lec) candidates.push({ section: "lided", index: lec.index, length: lec[0].length });
  const req = SECTION_HEADING_RE.exec(text);
  if (req) {
    const kind = req[1].toLowerCase();
    candidates.push({
      section: kind === "minor" ? "minor" : "major",
      index: req.index,
      length: req[0].length,
    });
  }
  const admission = /\bMajor Admission Requirements\b/.exec(text);
  if (admission) candidates.push({ section: "major", index: admission.index, length: admission[0].length });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.index - b.index);
  return candidates[0];
}

function detectStopIndex(text: string): { index: number; length: number } | null {
  const m = STOP_SECTION_RE.exec(text) ?? SUMMARY_STOP_RE.exec(text);
  if (!m) return null;
  return { index: m.index, length: m[0].length };
}

function parseNeedsText(text: string): { count?: number; minCredits?: number; ignore: boolean } {
  const clean = text.replace(/^Needs:\s*/i, " ");
  if (/GPA\b|%/i.test(clean) || /\brequirements\b/i.test(clean) || /\bsub-req\b/i.test(clean)) {
    return { ignore: true };
  }
  const credits = /(\d+(?:\.\d+)?)\s*credits?\b/i.exec(clean);
  const courses = /(\d+)\s*courses?\b/i.exec(clean);
  const minCredits = credits ? Number(credits[1]) : undefined;
  const count = courses ? Number(courses[1]) : undefined;
  if (minCredits === undefined && count === undefined) return { ignore: true };
  return { ignore: false, count, minCredits };
}

function extractSubheading(content: string): string | null {
  let text = content.replace(/^\d+\)\s*/, "").trim();
  if (!text) return null;
  if (/^(Take|You|The |A |An |This |If |Please|Includes?|Review|Before|All |Students?|Successful|Some |First|Elective|Note|Complete|At least)\b/i.test(text)) return null;
  text = text
    .replace(/\s+(?:BIOL\s+\d|All courses|You may|Before|Take|Please|This|A second|A course|Students?)\b.*$/i, "")
    .replace(/[.;:,]+$/, "")
    .trim();
  if (!text || text.length > 70 || text.split(/\s+/).length > 10) return null;
  if (/\d/.test(text)) return null;
  if (/^(Applicable repeatable courses?|General\d)/i.test(text)) return null;
  return text;
}

function isInstructionLine(line: string): boolean {
  return /^(Take|You|The |A |An |This |If |Please|Includes?|Review|Before|All |Students?|Successful|Some |First|Elective|Note|Complete|At least|General\s+Chemistry|Cell\s+biology|Anatomy|Diversity|Ecology|Supplemental|Term\s+Course|In\s+prog|Earned:|Needs:)\b/i.test(
    line,
  );
}

interface MutableRequirement {
  baseHeading: string;
  subheading: string;
  section: PlanSection;
  pools: string[][];
  count?: number;
  minCredits?: number;
  notes: string[];
}

function parseGenericApas(text: string): ParseOutcome {
  const lines = genericLines(text);
  if (lines.every((l) => !l)) {
    return { ok: false, error: "No readable text was found. A scanned PDF cannot be read. Copy and paste the text instead." };
  }
  const program = extractProgramName(lines, text);
  const kind = genericKind(program);

  // Taken rows: ignore the attempt-history appendix, keep all other tables.
  const joined = lines.join("\n");
  const detailIdx = joined.search(/\n?\s*Detail of Course Attempts\b/i);
  const takenText = detailIdx >= 0 ? joined.slice(0, detailIdx) : joined;
  const taken = parseCourseRowsFromText(takenText).map((row) => {
    let title = row.title;
    for (let guard = 0; guard < 3; guard += 1) {
      const trailing = findTrailingHeading(title);
      if (!trailing) break;
      title = trailing.before;
    }
    title = title.replace(/\s+/g, " ").trim();
    if (title.length > 90) title = title.slice(0, 90).trim();
    return { ...row, title };
  });

  const pools: Record<string, string[]> = {};
  const requirements: ParsedRequirement[] = [];
  let section: PlanSection = kind === "minor" ? "minor" : "lided";
  let pendingHeading: string | null = null;
  let pendingSubheading: string | null = null;
  let pendingNeeds: { count?: number; minCredits?: number } | null = null;
  let pendingNumberedBreak = false;
  let pendingSectionAfter: PlanSection | null = null;
  let current: MutableRequirement | null = null;
  const getCurrent = (): MutableRequirement | null => current;
  let stopped = false;
  let stopAfterCurrentPool = false;

  const applyPendingSection = () => {
    if (pendingSectionAfter) {
      section = pendingSectionAfter;
      pendingSectionAfter = null;
    }
  };

  const emitLabel = (raw: string): string => {
    let label = raw.replace(/\s+/g, " ").replace(/^[\s:;,.\-]+|[\s:;,]+$/g, "").trim();
    if (!label) label = `Requirement ${requirements.length + 1}`;
    if (label.length > 72) label = label.slice(0, 72).trim();
    const existing = new Set(requirements.map((r) => r.label.toLowerCase()));
    if (existing.has(label.toLowerCase())) {
      let n = 2;
      while (existing.has(`${label} (${n})`.toLowerCase())) n += 1;
      label = `${label} (${n})`;
    }
    return label;
  };

  const emitCurrent = () => {
    if (!current) {
      applyPendingSection();
      if (stopAfterCurrentPool) {
        stopped = true;
        stopAfterCurrentPool = false;
      }
      return;
    }
    if (current.pools.length > 0) {
      const id = `gen-${requirements.length + 1}`;
      const poolKeys = current.pools.map((codes, idx) => {
        const key = `${id}:${idx}`;
        pools[key] = codes;
        return key;
      });
      const base = current.baseHeading || current.subheading || `Requirement ${requirements.length + 1}`;
      const label = emitLabel(base);
      const bits: string[] = [];
      if (current.count !== undefined) bits.push(`Needs ${current.count} course${current.count === 1 ? "" : "s"}.`);
      else if (current.minCredits !== undefined) bits.push(`Needs ${current.minCredits} credits.`);
      else bits.push("Needs 1 course.");
      if (current.minCredits !== undefined && current.count !== undefined) {
        bits.push(`At least ${current.minCredits} credits.`);
      }
      if (current.subheading && current.subheading.toLowerCase() !== base.toLowerCase()) {
        bits.push(current.subheading + ".");
      }
      if (current.notes.length > 0) bits.push(current.notes[current.notes.length - 1]);
      requirements.push({
        id,
        label,
        section: current.section,
        poolKeys,
        count: current.count,
        minCredits: current.minCredits,
        description: bits.join(" "),
      });
    }
    current = null;
    applyPendingSection();
    if (stopAfterCurrentPool) {
      stopped = true;
      stopAfterCurrentPool = false;
    }
  };

  const startRequirement = (needs?: { count?: number; minCredits?: number } | null): MutableRequirement => {
    const heading = pendingHeading ?? "";
    const subheading = pendingSubheading ?? "";
    const req: MutableRequirement = {
      baseHeading: heading,
      subheading,
      section,
      pools: [],
      count: needs?.count,
      minCredits: needs?.minCredits,
      notes: [],
    };
    pendingHeading = null;
    pendingSubheading = null;
    pendingNeeds = null;
    pendingNumberedBreak = false;
    current = req;
    return req;
  };

  const applyNeeds = (needs: { count?: number; minCredits?: number; ignore: boolean }, allowNew: boolean) => {
    if (needs.ignore) return;
    const payload = { count: needs.count, minCredits: needs.minCredits };
    const cur = getCurrent();
    if (!cur) {
      if (allowNew && (pendingHeading || pendingSubheading)) {
        startRequirement(payload);
      } else {
        pendingNeeds = payload;
      }
      return;
    }
    if (cur.minCredits !== undefined && cur.count === undefined) {
      // Sub-category needs inside a credit-total requirement (for example electives).
      return;
    }
    if (cur.pools.length === 0) {
      if (cur.count === undefined) cur.count = payload.count;
      if (cur.minCredits === undefined) cur.minCredits = payload.minCredits;
      return;
    }
    if (pendingNumberedBreak) {
      const reuseHeading = cur.baseHeading;
      emitCurrent();
      pendingHeading = reuseHeading || null;
      pendingSubheading = null;
      startRequirement(payload);
    }
  };

  for (let i = 0; i < lines.length && !stopped; i += 1) {
    const rawLine = lines[i];
    let line = rawLine.trim();
    if (!line) continue;

    // ---- Taken course row: pull a heading glued onto the end of its title ----
    if (ROW_START_AT_START_RE.test(line)) {
      const trailing = findTrailingHeading(line);
      if (trailing && trailing.heading.toLowerCase() !== "summary") {
        emitCurrent();
        pendingHeading = trailing.heading;
        pendingSubheading = null;
        pendingNumberedBreak = false;
      } else if (trailing && /^Summary$/i.test(trailing.heading)) {
        emitCurrent();
        stopped = true;
      }
      continue;
    }

    // ---- Section / stop markers on a standalone line -----------------------
    const stopEarly = detectStopIndex(line);
    if (stopEarly && stopEarly.index === 0) {
      if (/^Summary$/i.test(line)) {
        // A bare "Summary" after a requirement's Needs still keeps that requirement's pool.
        const cur = getCurrent();
        if (cur && cur.pools.length === 0) stopAfterCurrentPool = true;
        else stopped = true;
      } else {
        emitCurrent();
        stopped = true;
      }
      continue;
    }

    const secStandalone = detectSectionHeading(line);
    if (secStandalone) {
      const before = line.slice(0, secStandalone.index).trim();
      const after = line.slice(secStandalone.index + secStandalone.length).trim();
      if (before && /Needs:|Select from:/i.test(before)) {
        // Handled with the structural line below (rare).
      } else {
        const cur = getCurrent();
        if (cur && cur.pools.length === 0) {
          // A page header can sit between a requirement's Needs and its Select from list.
          pendingSectionAfter = secStandalone.section;
        } else {
          emitCurrent();
          if (pendingHeading || pendingSubheading) pendingSectionAfter = secStandalone.section;
          else section = secStandalone.section;
          if (after) lines.splice(i + 1, 0, after);
        }
        continue;
      }
    }

    // ---- Needs line --------------------------------------------------------
    const needsPos = line.search(/\bNeeds:/i);
    if (needsPos >= 0) {
      let needsText = line.slice(needsPos + "Needs:".length).trim();
      // Trailing heading / section / stop markers after the numbers.
      let trailHeading: string | null = null;
      let trailStop: { index: number; length: number } | null = null;
      let trailSection: { section: PlanSection; index: number; length: number } | null = null;
      const th = findTrailingHeading(needsText);
      if (th) {
        trailHeading = th.heading;
        needsText = needsText.slice(0, th.index).trim();
      }
      let stopWord = "";
      const ts = detectStopIndex(needsText);
      if (ts) {
        trailStop = ts;
        stopWord = needsText.slice(ts.index, ts.index + ts.length);
        needsText = needsText.slice(0, ts.index).trim();
      }
      const tsec = detectSectionHeading(needsText);
      if (tsec) {
        trailSection = tsec;
        needsText = needsText.slice(0, tsec.index).trim();
      }
      // Also look for headings after section text (e.g. "... Major Requirements" then nothing).
      const needs = parseNeedsText(needsText);

      if (trailSection) {
        if (!getCurrent() && (pendingHeading || pendingSubheading)) {
          startRequirement(needs.ignore ? pendingNeeds : needs);
        } else if (!getCurrent()) {
          section = trailSection.section;
        }
        pendingSectionAfter = trailSection.section;
        if (trailStop && !stopAfterCurrentPool) stopAfterCurrentPool = false;
        continue;
      }
      if (trailStop) {
        applyNeeds(needs, true);
        if (!getCurrent() && (pendingHeading || pendingSubheading)) {
          startRequirement(needs.ignore ? pendingNeeds : needs);
        }
        const cur = getCurrent();
        if (/^Summary$/i.test(stopWord) || (cur && cur.pools.length === 0)) {
          stopAfterCurrentPool = true;
        } else {
          emitCurrent();
          stopped = true;
        }
        continue;
      }
      if (trailHeading) {
        const cur = getCurrent();
        if (!needs.ignore && cur && cur.pools.length === 0 && cur.count === undefined && cur.minCredits === undefined) {
          cur.count = needs.count;
          cur.minCredits = needs.minCredits;
        }
        emitCurrent();
        pendingHeading = trailHeading;
        pendingSubheading = null;
        pendingNumberedBreak = false;
        continue;
      }

      if (!getCurrent() && pendingNeeds) {
        const combined = { ...(pendingNeeds as { count?: number; minCredits?: number }) };
        if (needs.count !== undefined) combined.count = needs.count;
        if (needs.minCredits !== undefined) combined.minCredits = needs.minCredits;
        pendingNeeds = null;
        applyNeeds({ ...combined, ignore: false }, true);
      } else {
        applyNeeds(needs, true);
      }
      continue;
    }

    // ---- Select from line --------------------------------------------------
    const selectPos = line.indexOf("Select from:");
    if (selectPos >= 0) {
      let poolText = line.slice(selectPos + "Select from:".length).trim();
      // Clean layouts wrap a long pool list across several lines.
      let j = i + 1;
      while (j < lines.length) {
        const candidate = lines[j];
        if (!candidate || /Select from:|Needs:|Earned:/i.test(candidate)) break;
        if (!isListLikeLine(candidate)) break;
        poolText += ` ${candidate}`;
        j += 1;
      }
      i = j - 1;
      const { codes, rest } = splitPoolText(poolText);
      if (codes.length > 0) {
        if (!getCurrent()) startRequirement(pendingNeeds);
        const req = getCurrent();
        if (req) {
          req.pools.push(codes);
          if (rest) {
            const sec = detectSectionHeading(rest);
            const stop = detectStopIndex(rest);
            if (sec && (!stop || sec.index <= stop.index)) {
              emitCurrent();
              pendingSectionAfter = sec.section;
              applyPendingSection();
              pendingHeading = null;
              pendingSubheading = null;
              pendingNeeds = null;
              pendingNumberedBreak = false;
            } else if (stop) {
              emitCurrent();
              stopped = true;
            } else {
              const nextHeading = headingFromRest(rest, program);
              if (nextHeading) {
                emitCurrent();
                pendingHeading = nextHeading;
                pendingSubheading = null;
                pendingNumberedBreak = false;
              } else if (/^Summary$/i.test(rest.trim())) {
                emitCurrent();
                stopped = true;
              }
            }
          }
        }
      } else if (rest) {
        const sec = detectSectionHeading(rest);
        if (sec) {
          emitCurrent();
          pendingSectionAfter = sec.section;
          applyPendingSection();
        }
      }
      continue;
    }

    // ---- Notes / Earned / In prog ------------------------------------------
    if (/^(?:Earned:|In\s+prog:)/i.test(line)) continue;
    if (/^In\s+prog:/i.test(line)) continue;

    // ---- Numbered subheading or numbered note ------------------------------
    const numbered = /^(\d+)\)\s*(.*)$/.exec(line);
    if (numbered) {
      const content = numbered[2] ?? "";
      if (!content.trim()) {
        pendingNumberedBreak = true;
        continue;
      }
      const sub = extractSubheading(content);
      const cur = getCurrent();
      if (sub) {
        if (!cur) {
          pendingSubheading = sub;
          pendingNumberedBreak = false;
        } else if (cur.pools.length === 0 && !cur.subheading) {
          cur.subheading = sub;
        } else {
          pendingSubheading = sub;
          pendingNumberedBreak = false;
        }
      } else {
        if (cur) {
          cur.notes.push(content.slice(0, 180));
          if (cur.notes.length > 3) cur.notes.shift();
          const take = /Take\s+(\d+)\s+courses?/i.exec(content);
          if (take && cur.count === undefined && cur.minCredits === undefined) {
            cur.count = Number(take[1]);
          }
        }
      }
      continue;
    }

    // ---- Standalone heading -----------------------------------------------
    const exactHeading = GENERIC_HEADINGS.find((h) => h.toLowerCase() === line.toLowerCase());
    const titleLike =
      line.length >= 3 &&
      line.length <= 75 &&
      line.split(/\s+/).length <= 10 &&
      /^[A-Z]/.test(line) &&
      !/[.!?]$/.test(line) &&
      !/\d/.test(line) &&
      !/:/.test(line) &&
      !isInstructionLine(line) &&
      !/repeatable|applicable|credit|credits|course|requirement|program|college|degree|minor|major|coursework|gpa|waived|advisor|undergraduate/i.test(
        line,
      );
    if (exactHeading || titleLike) {
      emitCurrent();
      pendingHeading = exactHeading ?? line;
      pendingSubheading = null;
      pendingNumberedBreak = false;
      continue;
    }

    const finalCur = getCurrent();
    if (finalCur) {
      finalCur.notes.push(line.slice(0, 180));
      if (finalCur.notes.length > 3) finalCur.notes.shift();
    }
  }
  emitCurrent();

  if (requirements.length === 0) {
    return {
      ok: false,
      error:
        "No APAS requirement lists were found in this text. Use the Audit Results page or PDF for any degree program, including \"Select from:\" course lists.",
    };
  }

  const warnings: string[] = [];
  if (taken.length === 0) warnings.push("No taken courses were found in the report.");
  if (requirements.length > 0 && Object.keys(pools).length === 0) {
    warnings.push("No requirement course lists were found.");
  }

  const report: ParsedReport = {
    kind,
    program,
    taken,
    pools,
    warnings,
    format: "generic",
    requirements,
  };
  return { ok: true, reports: [report] };
}
