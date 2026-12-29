import { availabilityFor } from "./availability";
import { AUDIT, SLOT_DEFS, courseInfo, creditsOf } from "./curriculum";
import { buildPlaced, computeAlsoTags, evaluateRequirements } from "./coverage";
import type { AlsoTag, PlacedCourse, PlacedIndex, RequirementResult } from "./coverage";
import { PREREQS } from "./prereqs";
import { parseTerm, termIndex, termLabel } from "./terms";
import type { Season } from "./terms";
import type { EdgeStatus, PlanIssue, PlanState, PrereqEdge } from "./types";

export interface PlanEvaluation {
  requirements: RequirementResult[];
  unmet: RequirementResult[];
  issues: PlanIssue[];
  errors: PlanIssue[];
  warnings: PlanIssue[];
  edges: PrereqEdge[];
  /** Empty, visible choice boxes that still wait for a course. */
  openBoxes: number;
  /** Extra requirement tags ("also" chips) per planned card uid, from coverage. */
  alsoByUid: Record<string, AlsoTag[]>;
  /** True when every requirement is met, no blocking issue exists and no choice box is open. */
  feasible: boolean;
  /** Latest term that contains a planned course (null if no courses are planned). */
  lastPlannedTerm: string | null;
  /** Credits in planned (editable) courses. */
  plannedCredits: number;
  plannedCreditsByTerm: Record<string, number>;
  placed: PlacedIndex;
}

/** Credits earned, in progress, or planned strictly before `termIdx`. */
export function creditsBeforeTerm(placed: PlacedIndex, termIdx: number): number {
  return placed.all
    .filter((p) => p.termIdx < termIdx)
    .reduce((sum, p) => sum + creditsOf(p.code), 0);
}

function groupPlannedByTerm(placed: PlacedIndex): Map<string, PlacedCourse[]> {
  const map = new Map<string, PlacedCourse[]>();
  for (const p of placed.planned) {
    const arr = map.get(p.term);
    if (arr) arr.push(p);
    else map.set(p.term, [p]);
  }
  return map;
}

export function buildEdges(placed: PlacedIndex): PrereqEdge[] {
  const edges: PrereqEdge[] = [];
  for (const target of placed.all) {
    const rule = PREREQS[target.code];
    if (!rule) continue;
    rule.groups.forEach((group, gi) => {
      const sources = placed.all.filter(
        (s) => s.uid !== target.uid && group.anyOf.includes(s.code),
      );
      for (const src of sources) {
        let status: EdgeStatus;
        if (target.taken) {
          status = "history";
        } else if (
          src.termIdx > target.termIdx ||
          (src.termIdx === target.termIdx && !group.concurrent)
        ) {
          status = "violation";
        } else {
          status = "ok";
        }
        edges.push({
          id: `${src.uid}->${target.uid}:${gi}:${src.uid}`,
          fromUid: src.uid,
          toUid: target.uid,
          status,
          concurrent: Boolean(group.concurrent),
          fromCode: src.code,
          toCode: target.code,
        });
      }
    });
  }
  const order: Record<EdgeStatus, number> = { history: 0, ok: 1, violation: 2 };
  edges.sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id));
  return edges;
}

// Catalog offering labels use both full and short season names and may attach
// an odd/even-year rule to one season or to a "&"-group (e.g. "Fall Even, Spr &
// Summer Odd Yr" = Fall even years; Spring and Summer odd years).
const OFFERING_SEASONS: Record<string, Season> = {
  fall: "F",
  spring: "SP",
  spr: "SP",
  summer: "SU",
};

export interface OfferingWindow {
  season: Season;
  parity: "any" | "odd" | "even";
}

export function parseOffering(offered: string): OfferingWindow[] {
  const out: OfferingWindow[] = [];
  for (const clause of offered.split(",")) {
    const lower = clause.toLowerCase();
    const parity: OfferingWindow["parity"] = /\bodd\b/.test(lower) ? "odd" : /\beven\b/.test(lower) ? "even" : "any";
    for (const m of lower.matchAll(/\b(fall|spring|spr|summer)\b/g)) {
      const season = OFFERING_SEASONS[m[1]];
      if (!out.some((w) => w.season === season)) out.push({ season, parity });
    }
  }
  return out;
}

/**
 * True/false when the catalog label tells us whether the course runs in this
 * term; null when the label has no usable annual pattern ("Check catalog").
 */
export function offeringAllowsTerm(offered: string, term: string): boolean | null {
  const label = offered.trim();
  if (!label || /unknown|check catalog/i.test(label)) return null;
  const windows = parseOffering(label);
  if (windows.length === 0) return null;
  const { season, year } = parseTerm(term);
  const match = windows.find((w) => w.season === season);
  if (!match) return false;
  if (match.parity === "any") return true;
  const odd = year % 2 === 1;
  return match.parity === "odd" ? odd : !odd;
}

/**
 * True/false when the course runs in this term; null when nothing is known.
 * Exact UMD ScheduleBuilder availability wins for published terms; other
 * terms fall back to the catalog's typical offering pattern.
 */
export function courseAllowsTerm(code: string, term: string): boolean | null {
  const exact = availabilityFor(code, term);
  if (exact) return exact.offered;
  return offeringAllowsTerm(courseInfo(code).offered, term);
}

function buildIssues(state: PlanState, placed: PlacedIndex): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const { inputs } = state;

  // ---- Credit cap per future term ---------------------------------------
  const byTerm = groupPlannedByTerm(placed);
  for (const [term, courses] of byTerm) {
    const credits = courses.reduce((sum, c) => sum + creditsOf(c.code), 0);
    if (credits > inputs.maxCredits) {
      issues.push({
        id: `credits:${term}`,
        severity: "error",
        kind: "credits",
        term,
        message: `${termLabel(term)} has ${credits} planned credits; your limit is ${inputs.maxCredits}.`,
        uids: courses.map((c) => c.uid),
      });
    }
  }

  // ---- Summer toggle -----------------------------------------------------
  if (!inputs.includeSummer) {
    for (const [term, courses] of byTerm) {
      if (parseTerm(term).season !== "SU") continue;
      issues.push({
        id: `summer:${term}`,
        severity: "error",
        kind: "summer",
        term,
        message: `${termLabel(term)} has ${courses.length} planned course${courses.length === 1 ? "" : "s"}, but summer classes are turned off.`,
        uids: courses.map((c) => c.uid),
      });
    }
  }

  // ---- Expected final semester ------------------------------------------
  const targetIdx = termIndex(inputs.expectedFinal);
  for (const [term, courses] of byTerm) {
    if (termIndex(term) <= targetIdx) continue;
    issues.push({
      id: `target:${term}`,
      severity: "error",
      kind: "target",
      term,
      message: `${termLabel(term)} is after your target of ${termLabel(inputs.expectedFinal)} (${courses.length} course${courses.length === 1 ? "" : "s"}).`,
      uids: courses.map((c) => c.uid),
    });
  }

  // ---- Prerequisites & minimum credits ----------------------------------
  for (const course of placed.planned) {
    const rule = PREREQS[course.code];
    if (!rule) continue;
    rule.groups.forEach((group, gi) => {
      const candidates = placed.all.filter(
        (s) => s.uid !== course.uid && group.anyOf.includes(s.code),
      );
      const valid = candidates.filter(
        (s) =>
          s.termIdx < course.termIdx ||
          (s.termIdx === course.termIdx && group.concurrent),
      );
      if (valid.length > 0) return;
      if (candidates.length > 0) {
        const src = [...candidates].sort((a, b) => a.termIdx - b.termIdx)[0];
        let message: string;
        if (src.termIdx === course.termIdx) {
          message = `${course.code} and ${src.code} are both in ${termLabel(course.term)}, but ${src.code} must come before ${course.code}.`;
        } else {
          message = `${course.code} (${termLabel(course.term)}) needs ${src.code} first, but ${src.code} is placed in ${termLabel(src.term)}.`;
        }
        issues.push({
          id: `prereq:${course.uid}:${gi}`,
          severity: "error",
          kind: "prereq",
          term: course.term,
          message,
          uids: [course.uid, src.uid],
        });
      } else {
        issues.push({
          id: `prereq:${course.uid}:${gi}`,
          severity: "error",
          kind: "prereq",
          term: course.term,
          message: `${course.code} in ${termLabel(course.term)} needs ${group.anyOf.join(" or ")} ${group.concurrent ? "before or with it" : "first"} — none are in the plan.`,
          uids: [course.uid],
        });
      }
    });

    if (rule.minCredits) {
      const have = creditsBeforeTerm(placed, course.termIdx);
      if (have < rule.minCredits) {
        const note = rule.minCreditsNote ?? `${rule.minCredits} credits`;
        issues.push({
          id: `mincredits:${course.uid}`,
          severity: "error",
          kind: "prereq",
          term: course.term,
          message: `${course.code} needs ${note} before ${termLabel(course.term)}; only ${have} credits are completed or planned before then.`,
          uids: [course.uid],
        });
      }
    }
  }

  // ---- Offering terms ----------------------------------------------------
  for (const course of placed.planned) {
    const info = AUDIT.catalog[course.code];
    if (!info || typeof info.credits !== "number") continue;
    const offered = info.offered.trim();
    const exact = availabilityFor(course.code, course.term);
    if (exact) {
      if (!exact.offered) {
        issues.push({
          id: `offering:${course.uid}`,
          severity: "error",
          kind: "offering",
          term: course.term,
          message: `${course.code} is placed in ${termLabel(course.term)}, but ScheduleBuilder does not list it for ${termLabel(course.term)}.`,
          uids: [course.uid],
        });
      }
    } else if (offeringAllowsTerm(offered, course.term) === false) {
      issues.push({
        id: `offering:${course.uid}`,
        severity: "error",
        kind: "offering",
        term: course.term,
        message: `${course.code} is placed in ${termLabel(course.term)}, but the catalog lists it as "${offered}".`,
        uids: [course.uid],
      });
    }
  }

  // ---- Duplicates and retakes -------------------------------------------
  const plannedCodes = new Map<string, PlacedCourse[]>();
  for (const p of placed.planned) {
    const arr = plannedCodes.get(p.code);
    if (arr) arr.push(p);
    else plannedCodes.set(p.code, [p]);
  }
  for (const [code, list] of plannedCodes) {
    if (list.length > 1) {
      issues.push({
        id: `duplicate:${code}`,
        severity: "error",
        kind: "duplicate",
        message: `${code} is placed ${list.length} times (${list.map((p) => termLabel(p.term)).join(", ")}).`,
        uids: list.map((p) => p.uid),
      });
    }
  }
  for (const p of placed.planned) {
    const taken = AUDIT.taken.find((t) => t.code === p.code);
    if (taken) {
      issues.push({
        id: `retake:${p.uid}`,
        severity: "error",
        kind: "duplicate",
        term: p.term,
        message: `${p.code} is already completed (${taken.inProgress ? "in progress" : taken.grade}) but is placed in ${termLabel(p.term)} again.`,
        uids: [p.uid],
      });
    }
  }

  // ---- Missing catalog data (warning, does not block) --------------------
  for (const p of placed.planned) {
    const info = AUDIT.catalog[p.code];
    if (!info || info.credits === null || info.credits === undefined) {
      issues.push({
        id: `unknown:${p.uid}`,
        severity: "warning",
        kind: "unknown",
        term: p.term,
        message: `${p.code}: title, credits or offering are not in the included catalog export.`,
        uids: [p.uid],
      });
    }
  }

  return issues;
}

export function evaluatePlan(state: PlanState): PlanEvaluation {
  const placed = buildPlaced(state);
  const requirements = evaluateRequirements(state, placed);
  const unmet = requirements.filter((r) => !r.satisfied);
  const issues = buildIssues(state, placed);
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");
  const edges = buildEdges(placed);
  const alsoByUid = computeAlsoTags(state, placed, requirements);
  const openBoxes = SLOT_DEFS.filter((def) => {
    const st = state.slots[def.id];
    return Boolean(st && !st.hidden && st.course === null);
  }).length;

  const plannedCredits = placed.planned.reduce((sum, p) => sum + creditsOf(p.code), 0);
  const plannedCreditsByTerm: Record<string, number> = {};
  for (const p of placed.planned) {
    plannedCreditsByTerm[p.term] = (plannedCreditsByTerm[p.term] ?? 0) + creditsOf(p.code);
  }

  let lastPlannedTerm: string | null = null;
  let lastIdx = -Infinity;
  for (const p of placed.planned) {
    if (p.termIdx > lastIdx) {
      lastIdx = p.termIdx;
      lastPlannedTerm = p.term;
    }
  }

  return {
    requirements,
    unmet,
    issues,
    errors,
    warnings,
    edges,
    openBoxes,
    alsoByUid,
    feasible: unmet.length === 0 && errors.length === 0 && openBoxes === 0,
    lastPlannedTerm,
    plannedCredits,
    plannedCreditsByTerm,
    placed,
  };
}

/** One label table for issue kinds: `short` for card chips, `summary` for the issue list. */
export const ISSUE_LABELS: Record<PlanIssue["kind"], { short: string; summary: string }> = {
  prereq: { short: "Prerequisite", summary: "Prereq" },
  offering: { short: "Offering", summary: "Offering" },
  target: { short: "After target", summary: "Target" },
  credits: { short: "Credit limit", summary: "Credits" },
  summer: { short: "Summer off", summary: "Summer" },
  duplicate: { short: "Duplicate", summary: "Duplicate" },
  unknown: { short: "No catalog data", summary: "Data" },
};

/** Convenience: short label for an issue kind, used on card badges. */
export function issueShortLabel(kind: PlanIssue["kind"]): string {
  return ISSUE_LABELS[kind]?.short ?? "Note";
}
