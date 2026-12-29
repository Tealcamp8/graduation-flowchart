import auditJson from "../data/audit.json";
import { findSamplePlan } from "./samplePlans";
import type { SamplePlanSeason, SamplePlanTerm, UmdSamplePlan } from "./samplePlans";
import { apasTermToId, parseTerm, termIndex, termsBetween } from "./terms";
import type { AuditData, ExtraCourse, ParsedRequirement, PlanInputs, Section, TakenCourse } from "./types";

/** Data extracted from the APAS reports and catalog export by scripts/build-data.py. */
export const AUDIT = auditJson as unknown as AuditData;

export const TRANSFER_COLUMN = "TRANSFER";

/** First editable term (Spring 2027 is in progress, so planning starts in Summer 2027). */
export const FIRST_PLAN_TERM = "SU2027";
export const CURRENT_TERM = "SP2027";
/** History columns shown on the left of the board. */
export const HISTORY_TERM_COLUMNS = ["F2025", "SP2026", "F2026", "SP2027"];
/** A short label for each history term. */
export const HISTORY_LABELS: Record<string, string> = {
  TRANSFER: "Transfer & AP",
  F2025: "Fall 2025",
  SP2026: "Spring 2026",
  F2026: "Fall 2026",
  SP2027: "Spring 2027",
};

export const DEFAULT_INPUTS: PlanInputs = {
  expectedFinal: "F2030",
  maxCredits: 15,
  includeSummer: false,
};

/** Earliest sensible graduation target is Spring 2028 (after the in-progress term). */
export const EXPECTED_FINAL_OPTIONS = [
  "SP2028",
  "F2028",
  "SP2029",
  "F2029",
  "SP2030",
  "F2030",
  "SP2031",
  "F2031",
  "SP2032",
  "F2032",
];

/** The board always shows at least through Fall 2030 so there is room to drag courses. */
export const BOARD_END_FLOOR = "F2030";

export const SECTION_META: Record<Section, { label: string; blurb: string }> = {
  lided: { label: "Lib Ed", blurb: "Liberal education requirements" },
  major: { label: "Major", blurb: "Computer Engineering BSCpE" },
  minor: { label: "Minor", blurb: "Arts in Media minor" },
  support: { label: "Support", blurb: "Prerequisite / free elective" },
};

// ---------------------------------------------------------------------------
// Requirement definitions (evaluated globally by the logic engine)
// ---------------------------------------------------------------------------
export type RequirementKind = "pool" | "kdTotal" | "eeElectives" | "seniorDesign" | "minorUpper";

export interface RequirementDef {
  id: string;
  section: Section;
  label: string;
  description: string;
  kind: RequirementKind;
  /** APAS "Select from" pool keys. */
  poolKeys?: string[];
  /** Fixed course list (used when the requirement is a single named course). */
  codes?: string[];
  /** Number of courses needed from the pool. */
  count?: number;
  /** Subjects that cannot count here (course must come from a different subject). */
  excludeSubjects?: string[];
  /** Minimum credits needed from the allowed courses (used by uploaded APAS requirements). */
  minCredits?: number;
}

export const REQUIREMENTS: RequirementDef[] = [
  // --- Liberal education --------------------------------------------------
  {
    id: "oral",
    section: "lided",
    label: "Oral Communication",
    description: "Oral Communication and Languages: 1 course (3 cr) from the APAS list.",
    kind: "pool",
    poolKeys: ["ORALCOMM:0"],
    count: 1,
  },
  {
    id: "writing",
    section: "lided",
    label: "Writing & Information Literacy",
    description: "Writing and Information Literacy: WRIT 1120.",
    kind: "pool",
    codes: ["WRIT 1120"],
    count: 1,
  },
  {
    id: "race",
    section: "lided",
    label: "Theorizing Race, Power & Justice",
    description: "Key Topics: 1 course from the APAS Theorizing Race, Power, and Justice list.",
    kind: "pool",
    poolKeys: ["RACEJUST:0"],
    count: 1,
  },
  {
    id: "fineArts",
    section: "lided",
    label: "Fine Arts",
    description:
      "Knowledge Domain · Fine Arts: 1 course (3 cr) from the Fine Arts list (including repeatable studio courses).",
    kind: "pool",
    poolKeys: ["FINEARTS2:0", "FINEARTS2:1"],
    count: 1,
  },
  {
    id: "humanities",
    section: "lided",
    label: "Humanities",
    description: "Knowledge Domain · Humanities: 1 course (3 cr) from the Humanities list.",
    kind: "pool",
    poolKeys: ["HUMAN:0"],
    count: 1,
  },
  {
    id: "socSci2",
    section: "lided",
    label: "2nd Social Sciences",
    description:
      "Knowledge Domain · Social Sciences: POL 1011 already counts as one course. Add a second course from a different subject (not POL).",
    kind: "pool",
    poolKeys: ["SOCSCI:0"],
    count: 1,
    excludeSubjects: ["POL"],
  },
  {
    id: "cultDiv",
    section: "lided",
    label: "Cultural Diversity in the U.S.",
    description: "Cultural Diversity in the United States: 1 course from the APAS list.",
    kind: "pool",
    poolKeys: ["CULTDIV:0"],
    count: 1,
  },
  {
    id: "kdTotal",
    section: "lided",
    label: "Knowledge Domain total",
    description:
      "6 courses / 18 credits across Fine Arts, Humanities, Natural Sciences and Social Sciences. Max 2 courses per category, and two courses in one category need different subjects. BIOL 1001, EES 1130 and POL 1011 already count for 11 credits.",
    kind: "kdTotal",
  },

  // --- Major ---------------------------------------------------------------
  {
    id: "foundations",
    section: "major",
    label: "Foundations",
    description: "Major · Foundations: EE 2006 Electrical Circuit Analysis.",
    kind: "pool",
    poolKeys: ["MCOR2CPE:0"],
    count: 1,
  },
  {
    id: "core1",
    section: "major",
    label: "Engineering Core I",
    description: "Engineering Core I: EE 2111, EE 2212 and EE 2325 (12 credits).",
    kind: "pool",
    poolKeys: ["MCOR4CPE:0"],
    count: 3,
  },
  {
    id: "core2",
    section: "major",
    label: "Engineering Core II",
    description: "Engineering Core II: EE 3325 and EE 4305 (8 credits).",
    kind: "pool",
    poolKeys: ["MCOR4CPE:1"],
    count: 2,
  },
  {
    id: "advMath",
    section: "major",
    label: "Advanced Math & Statistics",
    description: "Advanced Mathematics and Statistics: MATH 3355 and STAT 3611 (8 credits).",
    kind: "pool",
    poolKeys: ["MFND4CPE:0"],
    count: 2,
  },
  {
    id: "advCS",
    section: "major",
    label: "Advanced Computer Science",
    description: "Advanced Computer Science: CS 4312 Operating Systems (4 credits).",
    kind: "pool",
    poolKeys: ["MCOR3CPE:0"],
    count: 1,
  },
  {
    id: "econ",
    section: "major",
    label: "Economics Foundations",
    description: "Economics Foundations: ECON 1022 or ECON 1023 (3 credits).",
    kind: "pool",
    poolKeys: ["MFND5CPE:0"],
    count: 1,
  },
  {
    id: "ethics",
    section: "major",
    label: "Ethics",
    description: "Ethics: CS 3111 (4 cr), PHIL 3222 (4 cr), PHIL 3242 (3 cr) or PHIL 3325 (4 cr).",
    kind: "pool",
    poolKeys: ["MFND6CPE:0"],
    count: 1,
  },
  {
    id: "eeElectives",
    section: "major",
    label: "EE Electives",
    description:
      "EE Electives: 19 credits total, including at least 6 credits from Category 1 and at least 6 credits from Category 2 (Category 3 fills the rest).",
    kind: "eeElectives",
  },
  {
    id: "advWriting",
    section: "major",
    label: "Advanced Writing: Engineering",
    description: "Advanced Writing: WRIT 3130 (3 credits). Prerequisite: WRIT 1120 and 60 credits.",
    kind: "pool",
    codes: ["WRIT 3130"],
    count: 1,
  },
  {
    id: "srDesign",
    section: "major",
    label: "Senior Design",
    description: "Senior Design: EE 4899 (1 cr) + EE 4999 (3 cr), or EE 4951 Design Workshop (4 cr).",
    kind: "seniorDesign",
  },

  // --- Minor ---------------------------------------------------------------
  {
    id: "minorCore",
    section: "minor",
    label: "Core",
    description: "Arts in Media minor · Core: 2 courses from ART 1900, ART 2600 or ART 1605.",
    kind: "pool",
    poolKeys: ["NCOREARTM:0"],
    count: 2,
  },
  {
    id: "minorInter",
    section: "minor",
    label: "Interdisciplinary Electives",
    description: "Arts in Media minor · Interdisciplinary Electives: 2 courses from the APAS list.",
    kind: "pool",
    poolKeys: ["NELE1ARTM:0"],
    count: 2,
  },
  {
    id: "minorExp",
    section: "minor",
    label: "Experiential Electives",
    description: "Arts in Media minor · Experiential Electives: 3 courses from the APAS list.",
    kind: "pool",
    poolKeys: ["NELE2ARTM:0"],
    count: 3,
  },
  {
    id: "minorUpper",
    section: "minor",
    label: "Upper-Division Minor Credits",
    description: "At least 3 credits of upper-division (3xxx/4xxx) coursework in the minor.",
    kind: "minorUpper",
  },

  // --- Support (not a degree requirement) ----------------------------------
  {
    id: "supportCs2521",
    section: "support",
    label: "CS 4312 Prerequisite",
    description:
      "CS 2521 Computer Organization is not a degree requirement, but it is required before CS 4312. It counts as a free elective.",
    kind: "pool",
    codes: ["CS 2521"],
    count: 1,
  },
];

export const REQUIREMENT_BY_ID: Record<string, RequirementDef> = Object.fromEntries(
  REQUIREMENTS.map((r) => [r.id, r]),
);

// ---------------------------------------------------------------------------
// Template slots: one card per course in the recommended 7-semester plan.
// The outer box shows the requirement the course is planned for.
// ---------------------------------------------------------------------------
export interface SlotDef {
  id: string;
  requirementId: string;
  section: Section;
  /** Legend text after the section name, e.g. "Engineering Core I". */
  boxLabel: string;
  /** Allowed APAS pools for the picker. */
  poolKeys: string[];
  /** Direct list of allowed codes (used when no APAS pool applies). */
  codes?: string[];
  /** Courses in these subjects are not offered in this slot's picker. */
  excludeSubjects?: string[];
  defaultCourse: string | null;
  defaultTerm: string;
  /** Small helper line shown in the picker / empty box. */
  note?: string;
  /** Slots that share a special rule (currently the two senior-design slots). */
  group?: "srdes";
  /** Order inside a semester column. */
  order: number;
  /** On-demand box: starts hidden and appears when its requirement is dragged into a term. */
  optional?: boolean;
  /** Minimum course number level allowed in this slot's picker. */
  minLevel?: number;
}

export const SLOT_DEFS: SlotDef[] = [
  // Fall 2027
  {
    id: "found-ee2006",
    requirementId: "foundations",
    section: "major",
    boxLabel: "Foundations",
    poolKeys: ["MCOR2CPE:0"],
    defaultCourse: "EE 2006",
    defaultTerm: "F2027",
    order: 1,
  },
  {
    id: "core1-ee2325",
    requirementId: "core1",
    section: "major",
    boxLabel: "Engineering Core I",
    poolKeys: ["MCOR4CPE:0"],
    defaultCourse: "EE 2325",
    defaultTerm: "F2027",
    order: 2,
  },
  {
    id: "amath-math3355",
    requirementId: "advMath",
    section: "major",
    boxLabel: "Advanced Math & Statistics",
    poolKeys: ["MFND4CPE:0"],
    defaultCourse: "MATH 3355",
    defaultTerm: "F2027",
    order: 3,
  },
  {
    id: "writ1120",
    requirementId: "writing",
    section: "lided",
    boxLabel: "Writing & Information Literacy",
    poolKeys: ["WRIT:0"],
    defaultCourse: "WRIT 1120",
    defaultTerm: "F2027",
    order: 4,
  },
  // Spring 2028
  {
    id: "core1-ee2111",
    requirementId: "core1",
    section: "major",
    boxLabel: "Engineering Core I",
    poolKeys: ["MCOR4CPE:0"],
    defaultCourse: "EE 2111",
    defaultTerm: "SP2028",
    order: 1,
  },
  {
    id: "core1-ee2212",
    requirementId: "core1",
    section: "major",
    boxLabel: "Engineering Core I",
    poolKeys: ["MCOR4CPE:0"],
    defaultCourse: "EE 2212",
    defaultTerm: "SP2028",
    order: 2,
  },
  {
    id: "core2-ee3325",
    requirementId: "core2",
    section: "major",
    boxLabel: "Engineering Core II",
    poolKeys: ["MCOR4CPE:1"],
    defaultCourse: "EE 3325",
    defaultTerm: "SP2028",
    order: 3,
  },
  {
    id: "writ3130",
    requirementId: "advWriting",
    section: "major",
    boxLabel: "Advanced Writing: Engineering",
    poolKeys: ["MADV-3130:0"],
    defaultCourse: "WRIT 3130",
    defaultTerm: "SP2028",
    order: 4,
  },
  // Fall 2028
  {
    id: "ee1-ee4311",
    requirementId: "eeElectives",
    section: "major",
    boxLabel: "EE Elective · Category 1",
    poolKeys: ["MELE-CPE:0"],
    defaultCourse: "EE 4311",
    defaultTerm: "F2028",
    order: 1,
  },
  {
    id: "ee1-ee4321",
    requirementId: "eeElectives",
    section: "major",
    boxLabel: "EE Elective · Category 1",
    poolKeys: ["MELE-CPE:0"],
    defaultCourse: "EE 4321",
    defaultTerm: "F2028",
    order: 2,
  },
  {
    id: "ee2-ee4742",
    requirementId: "eeElectives",
    section: "major",
    boxLabel: "EE Elective · Category 2",
    poolKeys: ["MELE-CPE:1"],
    defaultCourse: "EE 4742",
    defaultTerm: "F2028",
    order: 3,
  },
  {
    id: "ee3-ee4746",
    requirementId: "eeElectives",
    section: "major",
    boxLabel: "EE Elective · Category 3",
    poolKeys: ["MELE-CPE:2"],
    defaultCourse: "EE 4746",
    defaultTerm: "F2028",
    order: 4,
  },
  // Spring 2029
  {
    id: "core2-ee4305",
    requirementId: "core2",
    section: "major",
    boxLabel: "Engineering Core II",
    poolKeys: ["MCOR4CPE:1"],
    defaultCourse: "EE 4305",
    defaultTerm: "SP2029",
    order: 1,
  },
  {
    id: "support-cs2521",
    requirementId: "supportCs2521",
    section: "support",
    boxLabel: "CS 4312 Prerequisite",
    poolKeys: [],
    codes: ["CS 2521"],
    defaultCourse: "CS 2521",
    defaultTerm: "SP2029",
    note: "Not a degree requirement. CS 2521 is a prerequisite for CS 4312 and counts as a free elective.",
    order: 2,
  },
  {
    id: "amath-stat3611",
    requirementId: "advMath",
    section: "major",
    boxLabel: "Advanced Math & Statistics",
    poolKeys: ["MFND4CPE:0"],
    defaultCourse: "STAT 3611",
    defaultTerm: "SP2029",
    order: 3,
  },
  {
    id: "minor-inter-arth3150",
    requirementId: "minorInter",
    section: "minor",
    boxLabel: "Interdisciplinary Elective",
    poolKeys: ["NELE1ARTM:0"],
    defaultCourse: "ARTH 3150",
    defaultTerm: "SP2029",
    order: 4,
  },
  // Fall 2029
  {
    id: "advcs-cs4312",
    requirementId: "advCS",
    section: "major",
    boxLabel: "Advanced Computer Science",
    poolKeys: ["MCOR3CPE:0"],
    defaultCourse: "CS 4312",
    defaultTerm: "F2029",
    order: 1,
  },
  {
    id: "ee2-cs4232",
    requirementId: "eeElectives",
    section: "major",
    boxLabel: "EE Elective · Category 2",
    poolKeys: ["MELE-CPE:1"],
    defaultCourse: "CS 4232",
    defaultTerm: "F2029",
    order: 2,
  },
  {
    id: "srdes-1",
    requirementId: "srDesign",
    section: "major",
    boxLabel: "Senior Design I",
    poolKeys: ["MCOR5CPE:0"],
    defaultCourse: "EE 4899",
    defaultTerm: "F2029",
    group: "srdes",
    note: "EE 4899 (1 cr) or EE 4951 Design Workshop (4 cr, Spring only). Picking EE 4951 replaces both senior design boxes.",
    order: 3,
  },
  {
    id: "le-race",
    requirementId: "race",
    section: "lided",
    boxLabel: "Theorizing Race, Power & Justice",
    poolKeys: ["RACEJUST:0"],
    defaultCourse: "ARTH 2390",
    defaultTerm: "F2029",
    order: 4,
  },
  {
    id: "econ",
    requirementId: "econ",
    section: "major",
    boxLabel: "Economics Foundations",
    poolKeys: ["MFND5CPE:0"],
    defaultCourse: "ECON 1022",
    defaultTerm: "F2029",
    order: 5,
  },
  // Spring 2030
  {
    id: "srdes-2",
    requirementId: "srDesign",
    section: "major",
    boxLabel: "Senior Design II",
    poolKeys: ["MCOR5CPE:0"],
    defaultCourse: "EE 4999",
    defaultTerm: "SP2030",
    group: "srdes",
    order: 1,
  },
  {
    id: "minor-exp-art2014",
    requirementId: "minorExp",
    section: "minor",
    boxLabel: "Experiential Elective",
    poolKeys: ["NELE2ARTM:0"],
    defaultCourse: "ART 2014",
    defaultTerm: "SP2030",
    order: 2,
  },
  {
    id: "minor-exp-art3214",
    requirementId: "minorExp",
    section: "minor",
    boxLabel: "Experiential Elective",
    poolKeys: ["NELE2ARTM:0"],
    defaultCourse: "ART 3214",
    defaultTerm: "SP2030",
    order: 3,
  },
  {
    id: "minor-core-art1900",
    requirementId: "minorCore",
    section: "minor",
    boxLabel: "Core",
    poolKeys: ["NCOREARTM:0"],
    defaultCourse: "ART 1900",
    defaultTerm: "SP2030",
    order: 4,
  },
  {
    id: "le-cult",
    requirementId: "cultDiv",
    section: "lided",
    boxLabel: "Cultural Diversity in the U.S.",
    poolKeys: ["CULTDIV:0"],
    defaultCourse: "EDUC 1100",
    defaultTerm: "SP2030",
    order: 5,
  },
  // Fall 2030
  {
    id: "le-oral",
    requirementId: "oral",
    section: "lided",
    boxLabel: "Oral Communication",
    poolKeys: ["ORALCOMM:0"],
    defaultCourse: "COMM 1112",
    defaultTerm: "F2030",
    order: 1,
  },
  {
    id: "ethics",
    requirementId: "ethics",
    section: "major",
    boxLabel: "Ethics",
    poolKeys: ["MFND6CPE:0"],
    defaultCourse: "PHIL 3242",
    defaultTerm: "F2030",
    order: 2,
  },
  {
    id: "minor-core-art2600",
    requirementId: "minorCore",
    section: "minor",
    boxLabel: "Core",
    poolKeys: ["NCOREARTM:0"],
    defaultCourse: "ART 2600",
    defaultTerm: "F2030",
    order: 3,
  },
  {
    id: "minor-inter-comm3520",
    requirementId: "minorInter",
    section: "minor",
    boxLabel: "Interdisciplinary Elective",
    poolKeys: ["NELE1ARTM:0"],
    defaultCourse: "COMM 3520",
    defaultTerm: "F2030",
    order: 4,
  },
  {
    id: "minor-exp-art4016",
    requirementId: "minorExp",
    section: "minor",
    boxLabel: "Experiential Elective",
    poolKeys: ["NELE2ARTM:0"],
    defaultCourse: "ART 4016",
    defaultTerm: "F2030",
    order: 5,
  },
  // Optional requirement boxes. They start hidden and appear only when the
  // student drags that requirement from the bank into a term.
  {
    id: "free-finearts",
    requirementId: "fineArts",
    section: "lided",
    boxLabel: "Fine Arts",
    poolKeys: ["FINEARTS2:0", "FINEARTS2:1"],
    defaultCourse: null,
    defaultTerm: "F2030",
    order: 90,
    optional: true,
  },
  {
    id: "free-humanities",
    requirementId: "humanities",
    section: "lided",
    boxLabel: "Humanities",
    poolKeys: ["HUMAN:0"],
    defaultCourse: null,
    defaultTerm: "F2030",
    order: 91,
    optional: true,
  },
  {
    id: "free-socsci2",
    requirementId: "socSci2",
    section: "lided",
    boxLabel: "2nd Social Sciences",
    poolKeys: ["SOCSCI:0"],
    excludeSubjects: ["POL"],
    defaultCourse: null,
    defaultTerm: "F2030",
    order: 92,
    optional: true,
  },
  {
    id: "free-kdtotal",
    requirementId: "kdTotal",
    section: "lided",
    boxLabel: "Knowledge Domain total",
    poolKeys: ["FINEARTS2:0", "FINEARTS2:1", "HUMAN:0", "SOCSCI:0", "NATSCI2:0", "NATSCILAB:0"],
    defaultCourse: null,
    defaultTerm: "F2030",
    order: 93,
    optional: true,
  },
  {
    id: "free-minorupper",
    requirementId: "minorUpper",
    section: "minor",
    boxLabel: "Upper-Division Minor Credits",
    poolKeys: ["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"],
    minLevel: 3000,
    defaultCourse: null,
    defaultTerm: "F2030",
    order: 94,
    optional: true,
  },
];

export const SLOT_BY_ID: Record<string, SlotDef> = Object.fromEntries(SLOT_DEFS.map((s) => [s.id, s]));

// ---------------------------------------------------------------------------
// Taken (locked) course labels
// ---------------------------------------------------------------------------
export interface LabelInfo {
  text: string;
  section: Section;
}

export const TAKEN_LABELS: Record<string, LabelInfo[]> = {
  "BIOL 1001": [{ text: "Natural Sciences", section: "lided" }],
  "POL 1011": [{ text: "Social Sciences", section: "lided" }],
  "EES 1130": [{ text: "Natural Sciences + Lab", section: "lided" }],
  "MATH 1250": [{ text: "Logic & Quantitative Reasoning", section: "lided" }],
  "ES 1000": [{ text: "Global Perspectives", section: "lided" }],
  "CS 1612": [{ text: "Computer Science Foundations", section: "major" }],
  "CS 1622": [{ text: "Computer Science Foundations", section: "major" }],
  "CS 1632": [{ text: "Computer Science Foundations", section: "major" }],
  "MATH 1296": [{ text: "Calculus I & II", section: "major" }],
  "MATH 1297": [{ text: "Calculus I & II", section: "major" }],
  "MATH 3280": [{ text: "Math Foundations · Differential Equations", section: "major" }],
  "EE 1001": [{ text: "Intro to Electrical & Computer Engineering", section: "major" }],
  "EE 1315": [{ text: "Foundations · Digital Logic", section: "major" }],
  "PHYS 2013": [{ text: "Physics Foundations", section: "major" }],
  "PHYS 2014": [{ text: "Physics Foundations", section: "major" }],
  "PHYS 2015": [{ text: "Physics Foundations", section: "major" }],
  "PHYS 2016": [{ text: "Physics Foundations", section: "major" }],
  "ART 1013": [{ text: "Core", section: "minor" }],
  "ART 2016": [{ text: "Core", section: "minor" }],
  "ART 2030": [{ text: "Core", section: "minor" }],
};

export function takenLabels(code: string): LabelInfo[] {
  return TAKEN_LABELS[code] ?? [{ text: "Prior credit", section: "support" }];
}

// ---------------------------------------------------------------------------
// Catalog / pool helpers
// ---------------------------------------------------------------------------
export function poolCodes(poolKey: string, audit: AuditData = AUDIT): string[] {
  return audit.pools[poolKey] ?? [];
}

/** Union of several pools, keeping the APAS order and removing duplicates. */
export function unionPools(poolKeys: string[], audit: AuditData = AUDIT): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const key of poolKeys) {
    for (const code of poolCodes(key, audit)) {
      if (!seen.has(code)) {
        seen.add(code);
        out.push(code);
      }
    }
  }
  return out;
}

export function subjectOf(code: string): string {
  return code.trim().split(/\s+/)[0] ?? "";
}

export function numberLevel(code: string): number {
  const num = code.trim().split(/\s+/)[1] ?? "";
  const n = parseInt(num.replace(/[^0-9]/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
}

export interface CourseInfo {
  code: string;
  title: string;
  credits: number | null;
  offered: string;
  known: boolean;
}

export function courseInfo(code: string, audit: AuditData = AUDIT): CourseInfo {
  const cat = audit.catalog[code];
  const taken = audit.taken.find((t) => t.code === code);
  const title =
    (cat?.title && cat.title.trim()) || (taken?.title ? toTitleCase(taken.title) : "") || "Course title not in export";
  const credits = cat && typeof cat.credits === "number" ? cat.credits : taken ? taken.credits : null;
  const offered = cat?.offered || (taken ? "Already completed" : "Offering not in export");
  return {
    code,
    title,
    credits,
    offered,
    known: Boolean(cat && typeof cat.credits === "number" && cat.title),
  };
}

function toTitleCase(value: string): string {
  // APAS stores titles in all caps; keep it readable without breaking acronyms.
  if (value !== value.toUpperCase()) return value;
  const small = new Set(["and", "or", "the", "of", "to", "in", "for", "a", "an", "with"]);
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && small.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ")
    .replace(/\bUs\b/g, "US");
}

export function creditsOf(code: string, audit: AuditData = AUDIT): number {
  const cat = audit.catalog[code];
  if (cat && typeof cat.credits === "number") return cat.credits;
  const taken = audit.taken.find((t) => t.code === code);
  return taken ? taken.credits : 0;
}

export function sumCredits(codes: string[], audit: AuditData = AUDIT): number {
  return codes.reduce((sum, code) => sum + creditsOf(code, audit), 0);
}

/** Codes allowed in a slot's picker (pools + fixed codes, minus excluded subjects). */
export function slotAllowedCodes(slot: SlotDef, audit: AuditData = AUDIT): string[] {
  const base = slot.poolKeys.length > 0 ? unionPools(slot.poolKeys, audit) : [];
  const all = [...base, ...(slot.codes ?? [])];
  const seen = new Set<string>();
  return all.filter((code) => {
    if (seen.has(code)) return false;
    if (slot.excludeSubjects?.includes(subjectOf(code))) return false;
    if (slot.minLevel !== undefined && numberLevel(code) < slot.minLevel) return false;
    seen.add(code);
    return true;
  });
}

/** Which term column a taken course belongs to on the board. */
export function columnForTakenTerm(apasTerm: string): string {
  const id = apasTermToId(apasTerm);
  if (!id) return TRANSFER_COLUMN;
  if (termIndex(id) < termIndex("F2025")) return TRANSFER_COLUMN;
  return id;
}

export function formatTerm(term: string): string {
  if (term === TRANSFER_COLUMN) return "Transfer & AP";
  return HISTORY_LABELS[term] ?? term;
}

/** True if the slot currently counts as an open choice box for its requirement. */
export function slotNeedsChoice(requirementId: string): number {
  return REQUIREMENT_BY_ID[requirementId]?.count ?? 1;
}

/**
 * Requirement labels a course can satisfy (used in the picker to show which
 * boxes a course fills, including double-duty courses).
 */
export function courseRequirementTags(code: string, audit: AuditData = AUDIT): string[] {
  const tags: string[] = [];
  const subjects = new Set<string>();
  for (const req of REQUIREMENTS) {
    if (req.kind === "pool") {
      const allowed = [...(req.poolKeys ? unionPools(req.poolKeys, audit) : []), ...(req.codes ?? [])];
      if (!allowed.includes(code)) continue;
      if (req.excludeSubjects?.includes(subjectOf(code))) continue;
      tags.push(req.label);
    } else if (req.kind === "eeElectives") {
      if (poolCodes("MELE-CPE:0", audit).includes(code)) tags.push("EE Elective · Category 1");
      else if (poolCodes("MELE-CPE:1", audit).includes(code)) tags.push("EE Elective · Category 2");
      else if (poolCodes("MELE-CPE:2", audit).includes(code)) tags.push("EE Elective · Category 3");
    } else if (req.kind === "seniorDesign") {
      if (poolCodes("MCOR5CPE:0", audit).includes(code)) tags.push("Senior Design");
    } else if (req.kind === "minorUpper") {
      const minorSet = unionPools(["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"], audit);
      if (minorSet.includes(code) && numberLevel(code) >= 3000) subjects.add("Upper-Division Minor Credits");
    }
  }
  for (const s of subjects) tags.push(s);
  return tags;
}

// ===========================================================================
// Runtime curriculum: bundled CE/Arts defaults or an uploaded generic APAS
// ===========================================================================

const BUNDLED_SNAPSHOT = {
  requirements: JSON.parse(JSON.stringify(REQUIREMENTS)) as RequirementDef[],
  slots: JSON.parse(JSON.stringify(SLOT_DEFS)) as SlotDef[],
  takenLabels: JSON.parse(JSON.stringify(TAKEN_LABELS)) as Record<string, LabelInfo[]>,
  sectionMeta: JSON.parse(JSON.stringify(SECTION_META)) as Record<Section, { label: string; blurb: string }>,
};

let activeGenericProgram: string | null = null;
let activeGenericMinorProgram: string | null = null;
let activeUmdSamplePlan: UmdSamplePlan | null = null;
let genericSampleExtras: ExtraCourse[] = [];
let genericSampleFinalTerm: string | null = null;
let genericSampleUsesSummer = false;

/** Identifier for the active requirement layout; changes trigger a plan reset. */
export function curriculumSignature(): string {
  return activeGenericProgram
    ? `generic:${activeGenericProgram}${activeGenericMinorProgram ? `+${activeGenericMinorProgram}` : ""}`
    : "bundled";
}

export function isGenericCurriculum(): boolean {
  return activeGenericProgram !== null;
}

export function activeProgramName(): string | null {
  return activeGenericProgram;
}

/** Official UMD sample plan matched to the active generic APAS program, if any. */
export function activeSamplePlan(): UmdSamplePlan | null {
  return activeUmdSamplePlan;
}

/** Last term used by the loaded sample plan (suggested expected final semester). */
export function activeSamplePlanFinalTerm(): string | null {
  return genericSampleFinalTerm;
}

export function activeSamplePlanUsesSummer(): boolean {
  return genericSampleUsesSummer;
}

/** Extra (non-requirement) sample-plan courses that reset/create-default should load. */
export function defaultExtraCourses(): ExtraCourse[] {
  return genericSampleExtras.map((extra) => ({ ...extra }));
}

function genericCreditFor(code: string, taken: TakenCourse[], audit: AuditData = AUDIT): number {
  const cat = audit.catalog[code];
  if (cat && typeof cat.credits === "number") return cat.credits;
  const row = taken.find((t) => t.code === code);
  return row ? row.credits : 0;
}

/** Remaining empty boxes a requirement needs given the courses already counted. */
function genericNeed(
  def: RequirementDef,
  codes: Set<string>,
  taken: TakenCourse[],
  allowed: Set<string>,
  audit: AuditData = AUDIT,
): number {
  const matched = [...codes].filter((code) => allowed.has(code));
  const credits = matched.reduce((sum, code) => sum + genericCreditFor(code, taken, audit), 0);
  const allKnown = matched.every((code) => {
    const cat = audit.catalog[code];
    return Boolean(cat && typeof cat.credits === "number") || taken.some((t) => t.code === code);
  });
  const countMet = def.count === undefined || matched.length >= def.count;
  const creditsMet =
    def.minCredits === undefined ||
    credits >= def.minCredits ||
    (!allKnown && matched.length > 0 && def.count !== undefined);
  let remaining = 0;
  if (def.count !== undefined) {
    if (!countMet) remaining = def.count - matched.length;
    else if (!creditsMet) remaining = 1;
  } else if (def.minCredits !== undefined) {
    if (!creditsMet) remaining = Math.max(1, Math.ceil((def.minCredits - credits) / 3));
  } else {
    remaining = matched.length > 0 ? 0 : 1;
  }
  return Math.max(0, Math.min(remaining, 20));
}

interface DraftSlot {
  requirementId: string;
  section: Section;
  boxLabel: string;
  poolKeys: string[];
  codes?: string[];
  excludeSubjects?: string[];
  defaultCourse: string | null;
  defaultTerm: string;
  order: number;
}

interface PendingExtra {
  code: string;
  term: string;
}

const SAMPLE_PLAN_CALENDAR = termsBetween(FIRST_PLAN_TERM, "F2040");

function nextSampleTerm(previous: string | null, season: SamplePlanSeason): string {
  const code = season === "fall" ? "F" : season === "spring" ? "SP" : "SU";
  const previousIndex = previous ? termIndex(previous) : -Infinity;
  const match = SAMPLE_PLAN_CALENDAR.find(
    (term) => termIndex(term) > previousIndex && parseTerm(term).season === code,
  );
  return match ?? SAMPLE_PLAN_CALENDAR[SAMPLE_PLAN_CALENDAR.length - 1] ?? FIRST_PLAN_TERM;
}

function normalizedWords(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isPureElectivePlaceholder(label: string): boolean {
  const lower = label.toLowerCase().replace(/\s+/g, " ").trim();
  if (/^(elective|elective course)$/.test(lower)) return true;
  if (/minor\s*\/?\s*elective|minor or second major|course for minor/.test(lower)) return true;
  return false;
}

/** Score a sample-plan placeholder row against a parsed APAS requirement. */
function placeholderMatchScore(def: RequirementDef, label: string, le: string): number {
  if (isPureElectivePlaceholder(label)) return 0;
  const text = label.toLowerCase();
  const leUpper = le.toUpperCase();
  const dl = def.label.toLowerCase();
  const lided = def.section === "lided";
  let score = 0;
  const add = (value: number) => {
    if (value > score) score = value;
  };

  if (/\boral\b|oral communication|public speaking/.test(text) && /oral/.test(dl) && lided) add(120);
  if (/\bwrit|writing/.test(text) && /writing/.test(dl) && lided) add(120);
  if (/theoriz|race,? power|racial/.test(text) && /race|theoriz/.test(dl) && lided) add(120);
  if (/fine art/.test(text) && /fine art/.test(dl) && lided) add(120);
  if (/humanit/.test(text) && /humanit/.test(dl) && lided) add(120);
  if (/social scien/.test(text) && /social scien/.test(dl) && lided) add(120);
  if (/natural scien/.test(text) && /natural scien/.test(dl) && lided) add(120);
  if (/cultural divers/.test(text) && /cultural divers/.test(dl) && lided) add(120);
  if (/global persp/.test(text) && /global persp/.test(dl) && lided) add(120);
  if (/\bstat/.test(text) && /statistic/.test(dl)) add(100);
  if (/\bmath|logic|quantitative/.test(text) && /math|statistic/.test(dl)) add(90);
  if (/bio elective|biology elective|major elective/.test(text) && /elective/.test(dl)) add(100);

  if (/\bOCL\b/.test(leUpper) && /oral/.test(dl) && lided) add(130);
  if (/\bWIL\b/.test(leUpper) && /writing/.test(dl) && lided) add(130);
  if (/\bRPJ\b/.test(leUpper) && /race|theoriz/.test(dl) && lided) add(130);
  if (/\bFA\b/.test(leUpper) && /fine art/.test(dl) && lided) add(130);
  if (/\bHUM\b/.test(leUpper) && /humanit/.test(dl) && lided) add(130);
  if (/\bSS\b/.test(leUpper) && /social scien/.test(dl) && lided) add(130);
  if (/\bNS\b/.test(leUpper) && /natural scien/.test(dl) && lided) add(130);
  if (/\bCD\b/.test(leUpper) && /cultural divers/.test(dl) && lided) add(130);
  if (/\bGP\b/.test(leUpper) && /global persp/.test(dl) && lided) add(130);
  if (/\bLQR\b/.test(leUpper) && /math|statistic|logic/.test(dl)) add(100);

  const stopWords = new Set([
    "le", "requirement", "choose", "from", "list", "of", "approved", "courses", "course",
    "and", "or", "the", "with", "a", "in", "to", "for", "lab",
  ]);
  const placeholderWords = normalizedWords(label).filter((w) => !stopWords.has(w) && w.length > 2);
  const defWords = normalizedWords(def.label).filter((w) => !stopWords.has(w) && w.length > 2);
  const common = placeholderWords.filter((w) => defWords.includes(w)).length;
  if (common > 0) score += common * 15;
  return score;
}

function blankDraft(def: RequirementDef, course: string | null): DraftSlot {
  return {
    requirementId: def.id,
    section: def.section,
    boxLabel: def.label,
    poolKeys: [...(def.poolKeys ?? [])],
    ...(def.codes ? { codes: [...def.codes] } : {}),
    ...(def.excludeSubjects ? { excludeSubjects: [...def.excludeSubjects] } : {}),
    defaultCourse: course,
    defaultTerm: "",
    order: 0,
  };
}

function finalizeSlots(drafts: DraftSlot[]): SlotDef[] {
  return drafts.map((draft, index) => ({
    id: `gen-slot-${index + 1}`,
    requirementId: draft.requirementId,
    section: draft.section,
    boxLabel: draft.boxLabel,
    poolKeys: [...draft.poolKeys],
    ...(draft.codes ? { codes: [...draft.codes] } : {}),
    ...(draft.excludeSubjects ? { excludeSubjects: [...draft.excludeSubjects] } : {}),
    defaultCourse: draft.defaultCourse,
    defaultTerm: draft.defaultTerm,
    order: draft.order,
  }));
}

function buildGenericSlots(
  defs: RequirementDef[],
  taken: TakenCourse[],
  samplePlan: UmdSamplePlan | null,
  audit: AuditData = AUDIT,
): { slots: SlotDef[]; extras: ExtraCourse[]; finalTerm: string | null; usesSummer: boolean; matchedSample: boolean } {
  const takenCodes = new Set(taken.map((t) => t.code));
  const allowedByDef = new Map<string, Set<string>>();
  const initialNeed = new Map<string, number>();
  for (const def of defs) {
    const allowed = new Set([...unionPools(def.poolKeys ?? [], audit), ...(def.codes ?? [])]);
    for (const code of [...allowed]) {
      if (def.excludeSubjects?.includes(subjectOf(code))) allowed.delete(code);
    }
    allowedByDef.set(def.id, allowed);
    initialNeed.set(def.id, genericNeed(def, takenCodes, taken, allowed, audit));
  }

  if (!samplePlan) {
    const pending: RequirementDef[] = [];
    for (const def of defs) {
      for (let n = 0; n < (initialNeed.get(def.id) ?? 0); n += 1) pending.push(def);
    }
    const terms = termsBetween(FIRST_PLAN_TERM, BOARD_END_FLOOR).filter((term) => parseTerm(term).season !== "SU");
    const perTerm = Math.max(1, Math.ceil(pending.length / terms.length));
    const termOrder = new Map<string, number>();
    const drafts: DraftSlot[] = pending.map((def, index) => {
      const term = terms[Math.min(terms.length - 1, Math.floor(index / Math.max(1, perTerm)))] ?? FIRST_PLAN_TERM;
      const order = (termOrder.get(term) ?? 0) + 1;
      termOrder.set(term, order);
      const draft = blankDraft(def, null);
      draft.defaultTerm = term;
      draft.order = order;
      return draft;
    });
    return { slots: finalizeSlots(drafts), extras: [], finalTerm: null, usesSummer: false, matchedSample: false };
  }

  // 1. Match concrete sample-plan courses to unmet requirement boxes (or to
  //    free-course extras when no requirement needs them).
  const budget = new Map(initialNeed);
  const concreteDrafts: DraftSlot[] = [];
  const concreteCodes = new Set<string>();
  const usedCodes = new Set(takenCodes);
  const assignments = new Map<string, { drafts: DraftSlot[]; extras: PendingExtra[] }>();
  const bucketFor = (key: string) => {
    let bucket = assignments.get(key);
    if (!bucket) {
      bucket = { drafts: [], extras: [] };
      assignments.set(key, bucket);
    }
    return bucket;
  };
  const keyFor = (term: SamplePlanTerm) => `${term.year}:${term.season}`;

  for (const term of samplePlan.terms) {
    for (const row of term.courses) {
      if (!row.code) continue;
      const code = row.code;
      if (usedCodes.has(code)) continue;
      let owner: RequirementDef | null = null;
      for (const def of defs) {
        if ((budget.get(def.id) ?? 0) <= 0) continue;
        if (!allowedByDef.get(def.id)?.has(code)) continue;
        owner = def;
        break;
      }
      if (owner) {
        budget.set(owner.id, (budget.get(owner.id) ?? 0) - 1);
        const draft = blankDraft(owner, code);
        concreteDrafts.push(draft);
        bucketFor(keyFor(term)).drafts.push(draft);
        usedCodes.add(code);
        concreteCodes.add(code);
      } else {
        const info = audit.catalog[code];
        if (!info || typeof info.credits !== "number") continue;
        bucketFor(keyFor(term)).extras.push({ code, term: "" });
        usedCodes.add(code);
        concreteCodes.add(code);
      }
    }
  }

  // 2. Recompute what each requirement still needs after both taken courses
  //    and the sample plan's concrete courses (global coverage).
  const coveredCodes = new Set([...takenCodes, ...concreteCodes]);
  const needs = new Map<string, number>();
  for (const def of defs) {
    needs.set(def.id, genericNeed(def, coveredCodes, taken, allowedByDef.get(def.id) ?? new Set(), audit));
  }

  // 3. Walk the sample plan in order. Placeholders become dotted choice
  //    boxes; terms with no usable row are skipped (compacting the schedule).
  const placeholderDrafts: DraftSlot[] = [];
  const extras: PendingExtra[] = [];
  const termOrder = new Map<string, number>();
  const assignDraftTerm = (draft: DraftSlot, term: string) => {
    const order = (termOrder.get(term) ?? 0) + 1;
    termOrder.set(term, order);
    draft.defaultTerm = term;
    draft.order = order;
  };
  let lastAssignedTerm: string | null = null;
  let usesSummer = false;

  for (const term of samplePlan.terms) {
    const bucket = assignments.get(keyFor(term));
    const ordinaryDrafts = bucket?.drafts ?? [];
    const ordinaryExtras = bucket?.extras ?? [];
    const newPlaceholders: DraftSlot[] = [];

    for (const row of term.courses) {
      if (row.code) continue;
      if (isPureElectivePlaceholder(row.label)) continue;
      let bestDef: RequirementDef | null = null;
      let bestScore = 0;
      for (const def of defs) {
        if ((needs.get(def.id) ?? 0) <= 0) continue;
        const score = placeholderMatchScore(def, row.label, row.le);
        if (score > bestScore) {
          bestScore = score;
          bestDef = def;
        }
      }
      if (!bestDef || bestScore < 10) continue;
      needs.set(bestDef.id, (needs.get(bestDef.id) ?? 0) - 1);
      const draft = blankDraft(bestDef, null);
      newPlaceholders.push(draft);
    }

    if (ordinaryDrafts.length === 0 && ordinaryExtras.length === 0 && newPlaceholders.length === 0) continue;
    const target = nextSampleTerm(lastAssignedTerm, term.season);
    lastAssignedTerm = target;
    if (parseTerm(target).season === "SU") usesSummer = true;
    for (const draft of ordinaryDrafts) assignDraftTerm(draft, target);
    for (const draft of newPlaceholders) {
      assignDraftTerm(draft, target);
      placeholderDrafts.push(draft);
    }
    for (const extra of ordinaryExtras) {
      extra.term = target;
      extras.push(extra);
    }
  }

  // 4. Requirements the sample plan did not cover still get their open boxes,
  //    spread across the terms with the fewest planned slots.
  const leftoverDrafts: DraftSlot[] = [];
  for (const def of defs) {
    const count = Math.max(0, needs.get(def.id) ?? 0);
    for (let n = 0; n < count; n += 1) leftoverDrafts.push(blankDraft(def, null));
  }

  const allPlacedDrafts = [...concreteDrafts, ...placeholderDrafts];
  const loadByTerm = new Map<string, number>();
  for (const draft of allPlacedDrafts) {
    loadByTerm.set(draft.defaultTerm, (loadByTerm.get(draft.defaultTerm) ?? 0) + 1);
  }
  for (const extra of extras) {
    loadByTerm.set(extra.term, (loadByTerm.get(extra.term) ?? 0) + 1);
  }
  const endTerm =
    lastAssignedTerm && termIndex(lastAssignedTerm) > termIndex(BOARD_END_FLOOR)
      ? lastAssignedTerm
      : BOARD_END_FLOOR;
  const spreadTerms = termsBetween(FIRST_PLAN_TERM, endTerm).filter((term) => parseTerm(term).season !== "SU");
  for (const draft of leftoverDrafts) {
    let bestTerm = spreadTerms[0] ?? FIRST_PLAN_TERM;
    for (const term of spreadTerms) {
      if ((loadByTerm.get(term) ?? 0) < (loadByTerm.get(bestTerm) ?? 0)) bestTerm = term;
    }
    assignDraftTerm(draft, bestTerm);
    loadByTerm.set(bestTerm, (loadByTerm.get(bestTerm) ?? 0) + 1);
  }

  const drafts = [...concreteDrafts, ...placeholderDrafts, ...leftoverDrafts];
  const slots = finalizeSlots(drafts);
  const finalExtras: ExtraCourse[] = extras.map((extra, index) => ({
    id: `x${index + 1}`,
    code: extra.code,
    term: extra.term,
  }));

  let finalTerm: string | null = null;
  let finalIndex = -Infinity;
  for (const slot of slots) {
    const idx = termIndex(slot.defaultTerm);
    if (idx > finalIndex) {
      finalIndex = idx;
      finalTerm = slot.defaultTerm;
    }
  }
  for (const extra of finalExtras) {
    const idx = termIndex(extra.term);
    if (idx > finalIndex) {
      finalIndex = idx;
      finalTerm = extra.term;
    }
  }

  return { slots, extras: finalExtras, finalTerm, usesSummer, matchedSample: true };
}

function genericRequirementDefs(parsed: ParsedRequirement[]): RequirementDef[] {
  return parsed.map((req, index) => {
    const def: RequirementDef = {
      id: req.id || `gen-${index + 1}`,
      section: req.section,
      label: req.label,
      description: req.description || `Uploaded APAS requirement: ${req.label}.`,
      kind: req.kind ?? "pool",
      poolKeys: [...req.poolKeys],
    };
    if (req.count !== undefined) def.count = req.count;
    if (req.minCredits !== undefined) def.minCredits = req.minCredits;
    if (req.codes) def.codes = [...req.codes];
    if (req.excludeSubjects) def.excludeSubjects = [...req.excludeSubjects];
    return def;
  });
}

/**
 * Build the slot layout for a saved generic APAS override without changing
 * the active curriculum. Used when decoding seed codes and plan files that
 * carry their own APAS major/minor data.
 */
export function genericSlotDefsFor(
  parsed: ParsedRequirement[],
  taken: TakenCourse[],
  pools: Record<string, string[]>,
): SlotDef[] {
  const defs = genericRequirementDefs(parsed);
  const audit: AuditData = { ...AUDIT, taken, pools };
  return buildGenericSlots(defs, taken, null, audit).slots;
}

/**
 * Slot layout for a curated major paired with a generic minor: the bundled
 * major/Lib Ed/support boxes stay, and the minor's boxes are generated.
 */
export function curatedMajorSlotDefsFor(
  parsed: ParsedRequirement[],
  taken: TakenCourse[],
  pools: Record<string, string[]>,
): SlotDef[] {
  const minorParsed = parsed.filter((req) => req.section === "minor");
  const audit: AuditData = { ...AUDIT, taken, pools };
  const majorSlots = bundledSlotDefs().filter((slot) => slot.section !== "minor");
  const minorSlots = buildGenericSlots(genericRequirementDefs(minorParsed), taken, null, audit).slots;
  return [...majorSlots, ...minorSlots];
}

function applyCurriculumLayout(
  defs: RequirementDef[],
  slots: SlotDef[],
  taken: TakenCourse[],
  program: string,
  minorProgram: string | undefined,
  samplePlan: UmdSamplePlan | null,
): void {
  REQUIREMENTS.splice(0, REQUIREMENTS.length, ...defs);
  for (const key of Object.keys(REQUIREMENT_BY_ID)) delete REQUIREMENT_BY_ID[key];
  for (const def of defs) REQUIREMENT_BY_ID[def.id] = def;

  SLOT_DEFS.splice(0, SLOT_DEFS.length, ...slots);
  for (const key of Object.keys(SLOT_BY_ID)) delete SLOT_BY_ID[key];
  for (const def of slots) SLOT_BY_ID[def.id] = def;

  for (const key of Object.keys(TAKEN_LABELS)) delete TAKEN_LABELS[key];
  for (const t of taken) {
    const labels: LabelInfo[] = [];
    for (const def of defs) {
      if (labels.length >= 2) break;
      const allowed = new Set([...unionPools(def.poolKeys ?? [], AUDIT), ...(def.codes ?? [])]);
      if (!allowed.has(t.code)) continue;
      if (def.excludeSubjects?.includes(subjectOf(t.code))) continue;
      if (labels.some((l) => l.text === def.label && l.section === def.section)) continue;
      labels.push({ text: def.label, section: def.section });
    }
    if (labels.length > 0) TAKEN_LABELS[t.code] = labels;
  }

  SECTION_META.lided = { label: "Lib Ed", blurb: "Liberal education requirements" };
  SECTION_META.major = {
    label: /\bminor\b/i.test(program) && !/\bmajor\b/i.test(program) ? "Program" : "Major",
    blurb: program,
  };
  SECTION_META.minor = { label: "Minor", blurb: minorProgram ?? program };
  SECTION_META.support = { label: "Support", blurb: "Prior credit / free elective" };
  activeGenericProgram = program;
  activeGenericMinorProgram = minorProgram ?? null;
  activeUmdSamplePlan = samplePlan;
  genericSampleExtras = [];
  genericSampleFinalTerm = null;
  genericSampleUsesSummer = false;
}

/**
 * Replace the requirement definitions, template slots and taken labels with
 * those parsed from an arbitrary APAS report. The bundled data is kept in a
 * snapshot and can be restored with restoreBundledCurriculum().
 *
 * Every remaining requirement gets an empty dotted choice box across the
 * default future terms. An official UMD Duluth sample plan match is kept only
 * as a reference for the separate Sample plans view.
 */
export function applyGenericCurriculum(
  program: string,
  parsed: ParsedRequirement[],
  taken: TakenCourse[],
  minorProgram?: string,
): void {
  const defs = genericRequirementDefs(parsed);
  const samplePlan = findSamplePlan(program);
  const built = buildGenericSlots(defs, taken, null);
  applyCurriculumLayout(defs, built.slots, taken, program, minorProgram, samplePlan);
}

/**
 * Keep the curated Computer Engineering major layout when the uploaded minor
 * is generic: bundled major boxes plus generated boxes for the generic minor.
 */
export function applyCuratedMajorWithGenericMinor(
  program: string,
  parsed: ParsedRequirement[],
  taken: TakenCourse[],
  minorProgram?: string,
): void {
  const defs = genericRequirementDefs(parsed);
  const minorParsed = parsed.filter((req) => req.section === "minor");
  const majorSlots = bundledSlotDefs().filter((slot) => slot.section !== "minor");
  const minorSlots = buildGenericSlots(genericRequirementDefs(minorParsed), taken, null).slots;
  applyCurriculumLayout(defs, [...majorSlots, ...minorSlots], taken, program, minorProgram, null);
}

/** Bundled requirement definitions (used when a minor is combined with a generic major). */
export function bundledRequirementDefs(section?: Section): RequirementDef[] {
  const all = JSON.parse(JSON.stringify(BUNDLED_SNAPSHOT.requirements)) as RequirementDef[];
  return section ? all.filter((def) => def.section === section) : all;
}

/** Bundled template slots, even while a generic curriculum is active. */
export function bundledSlotDefs(): SlotDef[] {
  return JSON.parse(JSON.stringify(BUNDLED_SNAPSHOT.slots)) as SlotDef[];
}

/** Put the bundled CE + Arts curriculum definitions back in memory. */
export function restoreBundledCurriculum(): void {
  REQUIREMENTS.splice(0, REQUIREMENTS.length, ...(JSON.parse(JSON.stringify(BUNDLED_SNAPSHOT.requirements)) as RequirementDef[]));
  for (const key of Object.keys(REQUIREMENT_BY_ID)) delete REQUIREMENT_BY_ID[key];
  for (const def of REQUIREMENTS) REQUIREMENT_BY_ID[def.id] = def;

  SLOT_DEFS.splice(0, SLOT_DEFS.length, ...(JSON.parse(JSON.stringify(BUNDLED_SNAPSHOT.slots)) as SlotDef[]));
  for (const key of Object.keys(SLOT_BY_ID)) delete SLOT_BY_ID[key];
  for (const def of SLOT_DEFS) SLOT_BY_ID[def.id] = def;

  for (const key of Object.keys(TAKEN_LABELS)) delete TAKEN_LABELS[key];
  Object.assign(TAKEN_LABELS, JSON.parse(JSON.stringify(BUNDLED_SNAPSHOT.takenLabels)) as Record<string, LabelInfo[]>);
  for (const section of Object.keys(SECTION_META) as Section[]) {
    SECTION_META[section] = { ...BUNDLED_SNAPSHOT.sectionMeta[section] };
  }
  activeGenericProgram = null;
  activeGenericMinorProgram = null;
  activeUmdSamplePlan = null;
  genericSampleExtras = [];
  genericSampleFinalTerm = null;
  genericSampleUsesSummer = false;
}
