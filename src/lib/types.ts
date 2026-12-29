// Shared domain types for GradFlow.

export type Section = "lided" | "major" | "minor" | "support";

export interface CatalogCourse {
  title: string;
  credits: number | null;
  offered: string;
}

export interface TakenCourse {
  code: string;
  term: string; // APAS term label, e.g. "F 25", "SP27"
  credits: number;
  grade: string; // "A", "A-", "T3", "AF" ...
  inProgress: boolean;
  title: string;
}

export interface AuditRequirementSummary {
  id: string;
  title: string;
  status: string;
  credits: number;
  gpa: number;
  needs: string;
  earned: string;
}

export interface AuditData {
  meta: {
    generatedAt: string;
    generator: string;
    note: string;
    sources: { file: string; kind: string; program: string }[];
  };
  taken: TakenCourse[];
  pools: Record<string, string[]>;
  requirementsSummary: AuditRequirementSummary[];
  catalog: Record<string, CatalogCourse>;
}

export interface ParsedRequirement {
  id: string;
  label: string;
  section: Section;
  /** Pool keys inside the parsed report's `pools` map. */
  poolKeys: string[];
  /** Courses needed from the pools (when APAS states a course count). */
  count?: number;
  /** Credits needed from the pools (when APAS states a credit total). */
  minCredits?: number;
  description: string;
  /** Special requirement rule used by curated requirements moved into a generic layout. */
  kind?: "pool" | "kdTotal" | "eeElectives" | "seniorDesign" | "minorUpper";
  /** Fixed course list for a requirement without APAS pools. */
  codes?: string[];
  /** Subjects excluded from a requirement without APAS pools. */
  excludeSubjects?: string[];
}

export interface PlanInputs {
  expectedFinal: string; // term id, e.g. "F2030"
  maxCredits: number;
  includeSummer: boolean;
}

export interface SlotState {
  course: string | null;
  term: string;
  hidden?: boolean;
  /** Hidden by Delete future classes (not by a manual hide). */
  autoHidden?: boolean;
  /** Where the course sat before it was first placed ("auto" = default plan). */
  origin?: "default" | "picked";
}

export interface ExtraCourse {
  id: string;
  code: string;
  term: string;
}

export interface PlanState {
  version: 1;
  inputs: PlanInputs;
  slots: Record<string, SlotState>;
  extras: ExtraCourse[];
  /** Unplaced future classes waiting in the class bank (course codes). */
  bank: string[];
}

export interface PrereqGroup {
  /** Any one of these courses (or its transferred equivalent in the plan) satisfies the group. */
  anyOf: string[];
  /** True when the group may be taken in the same term as the dependent course. */
  concurrent?: boolean;
  note?: string;
}

export interface PrereqRule {
  groups: PrereqGroup[];
  /** Minimum credits earned before the term (e.g. WRIT 3130 needs 60 credits). */
  minCredits?: number;
  minCreditsNote?: string;
  note?: string;
}

export type EdgeStatus = "ok" | "history" | "violation";

export interface PrereqEdge {
  id: string;
  fromUid: string;
  toUid: string;
  status: EdgeStatus;
  concurrent: boolean;
  fromCode: string;
  toCode: string;
}

export type PickerTarget = { kind: "slot"; slotId: string } | { kind: "extra"; term: string } | { kind: "bank" };

/** A card being dragged: a planned card on the board or an unplaced class from the bank. */
export type DragPayload =
  | { kind: "slot"; id: string }
  | { kind: "extra"; id: string }
    | {
    kind: "bank";
    code: string;
    /** Requirement card the course came from (for preferred box and label). */
    requirementId?: string;
    preferredSlotId?: string;
    requirementLabel?: string;
  }
  | {
    kind: "requirement";
    requirementId: string;
    requirementLabel: string;
    preferredSlotId?: string;
  };

export interface PlanIssue {
  id: string;
  severity: "error" | "warning";
  kind: "target" | "prereq" | "offering" | "credits" | "summer" | "duplicate" | "unknown";
  message: string;
  term?: string;
  uids?: string[];
}
