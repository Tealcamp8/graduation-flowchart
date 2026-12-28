import {
  AUDIT,
  FIRST_PLAN_TERM,
  SLOT_DEFS,
  courseInfo,
  creditsOf,
  slotAllowedCodes,
} from "./curriculum";
import { buildPlaced } from "./coverage";
import type { PlacedIndex } from "./coverage";
import { PREREQS } from "./prereqs";
import { planReducer } from "./state";
import { isTermId, termIndex, termLabel, termsBetween } from "./terms";
import type { PlanState, Section } from "./types";
import { creditsBeforeTerm, offeringAllowsTerm } from "./validate";

export interface PlaceOutcome {
  state: PlanState;
  placed: boolean;
  reason?: string;
  term?: string;
  slotId?: string;
  slotLabel?: string;
  kind?: "slot" | "extra";
}

export interface AutoPlacement {
  code: string;
  term: string;
  slotLabel: string | null;
  kind: "slot" | "extra";
}

export interface AutoPlaceSkip {
  code: string;
  reason: string;
}

export interface AutoPlaceResult {
  state: PlanState;
  placements: AutoPlacement[];
  skipped: AutoPlaceSkip[];
}

export interface BankSuggestion {
  code: string;
  slotLabels: string[];
  section: Section;
}

function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, " ");
}

function isTaken(code: string): boolean {
  return AUDIT.taken.some((t) => t.code === code);
}

/** The first visible, empty requirement box whose pool accepts `code`. */
export function findOpenSlotForCode(state: PlanState, code: string) {
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || st.course !== null) continue;
    if (slotAllowedCodes(def).includes(code)) return def;
  }
  return null;
}

/**
 * Place a course from the bank (or a suggestion) into a future term.
 * If an open requirement box accepts the course, the box is filled; otherwise
 * the course becomes an additional-course card in that term.
 */
export function placeBankCourse(state: PlanState, rawCode: string, term: string): PlaceOutcome {
  const code = normalizeCode(rawCode);
  if (!code) return { state, placed: false, reason: "No course code was given." };
  if (!isTermId(term) || termIndex(term) < termIndex(FIRST_PLAN_TERM)) {
    return { state, placed: false, reason: "Choose a future term." };
  }
  if (isTaken(code)) return { state, placed: false, reason: "Already completed." };

  const placed = buildPlaced(state);
  if (placed.byCode.has(code)) return { state, placed: false, reason: "Already in the plan." };

  const slot = findOpenSlotForCode(state, code);
  if (slot) {
    let next = planReducer(state, { type: "fillSlot", slotId: slot.id, code });
    next = planReducer(next, { type: "moveSlot", slotId: slot.id, term });
    next = planReducer(next, { type: "removeFromBank", code });
    return {
      state: next,
      placed: true,
      term,
      slotId: slot.id,
      slotLabel: slot.boxLabel,
      kind: "slot",
    };
  }

  let next = planReducer(state, { type: "addExtra", code, term });
  next = planReducer(next, { type: "removeFromBank", code });
  return { state: next, placed: true, term, kind: "extra" };
}

/** Move a planned slot course out of its term and into the bank. */
export function unscheduleSlotToBank(state: PlanState, slotId: string): PlanState {
  return planReducer(state, { type: "bankSlot", slotId });
}

/** Move a planned extra course out of its term and into the bank. */
export function unscheduleExtraToBank(state: PlanState, extraId: string): PlanState {
  return planReducer(state, { type: "bankExtra", id: extraId });
}

/**
 * Future-class suggestions for every visible open requirement box: pool
 * courses not already taken, planned or waiting in the bank. Sorted by how
 * many open boxes a course can fill, then by course code.
 */
export function bankSuggestions(state: PlanState, placed: PlacedIndex): BankSuggestion[] {
  const inPlan = new Set(placed.all.map((p) => p.code));
  const inBank = new Set(state.bank);
  const map = new Map<string, { slotLabels: string[]; section: Section }>();
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || st.course !== null) continue;
    for (const code of slotAllowedCodes(def)) {
      if (inPlan.has(code) || inBank.has(code)) continue;
      let entry = map.get(code);
      if (!entry) {
        entry = { slotLabels: [], section: def.section };
        map.set(code, entry);
      }
      if (!entry.slotLabels.includes(def.boxLabel)) entry.slotLabels.push(def.boxLabel);
    }
  }
  return [...map.entries()]
    .map(([code, entry]) => ({
      code,
      slotLabels: entry.slotLabels,
      section: entry.section,
    }))
    .sort(
      (a, b) =>
        b.slotLabels.length - a.slotLabels.length ||
        a.code.localeCompare(b.code),
    );
}

/** Future editable terms up to the target, respecting the summer setting. */
function candidateTerms(state: PlanState): string[] {
  if (termIndex(state.inputs.expectedFinal) < termIndex(FIRST_PLAN_TERM)) return [];
  return termsBetween(FIRST_PLAN_TERM, state.inputs.expectedFinal).filter(
    (term) => state.inputs.includeSummer || !term.startsWith("SU"),
  );
}

function prereqsSatisfied(placed: PlacedIndex, code: string, term: string): boolean {
  const rule = PREREQS[code];
  if (!rule) return true;
  const idx = termIndex(term);
  for (const group of rule.groups) {
    const ok = placed.all.some(
      (p) =>
        group.anyOf.includes(p.code) &&
        (p.termIdx < idx || (p.termIdx === idx && Boolean(group.concurrent))),
    );
    if (!ok) return false;
  }
  if (rule.minCredits) {
    if (creditsBeforeTerm(placed, idx) < rule.minCredits) return false;
  }
  return true;
}

function creditsByTerm(placed: PlacedIndex): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of placed.planned) {
    out[p.term] = (out[p.term] ?? 0) + creditsOf(p.code);
  }
  return out;
}

function findTermForCourse(state: PlanState, code: string, terms: string[]): string | null {
  const placed = buildPlaced(state);
  const credits = creditsByTerm(placed);
  const courseCredit = creditsOf(code);
  for (const term of terms) {
    if (offeringAllowsTerm(courseInfo(code).offered, term) === false) continue;
    if (!prereqsSatisfied(placed, code, term)) continue;
    if ((credits[term] ?? 0) + courseCredit > state.inputs.maxCredits) continue;
    return term;
  }
  return null;
}

function failureReason(state: PlanState, code: string, terms: string[]): string {
  const target = termLabel(state.inputs.expectedFinal);
  if (terms.length === 0) return `Your target is ${target}, before the first future term.`;
  const offered = terms.filter((term) => offeringAllowsTerm(courseInfo(code).offered, term) !== false);
  if (offered.length === 0) {
    const all = termsBetween(FIRST_PLAN_TERM, state.inputs.expectedFinal);
    const runsInSummer = all.some(
      (term) =>
        term.startsWith("SU") &&
        offeringAllowsTerm(courseInfo(code).offered, term) !== false,
    );
    if (!state.inputs.includeSummer && runsInSummer) return "Only runs in summer, but summer classes are off.";
    return `Does not run in a term up to ${target}.`;
  }
  const placed = buildPlaced(state);
  if (!offered.some((term) => prereqsSatisfied(placed, code, term))) {
    return `Prerequisite or credit minimum is not met before ${target}.`;
  }
  return `No room before ${target} at ${state.inputs.maxCredits} credits per term.`;
}

/**
 * Deterministic auto-placement for chosen bank classes. Courses with unmet
 * prerequisites go after their prerequisite course; each course gets the
 * earliest term up to the target that accepts its offering, prerequisite rule
 * and the credit cap. Open requirement boxes are filled before extras.
 */
export function autoPlaceBank(state: PlanState, requestedCodes: string[]): AutoPlaceResult {
  const wanted = new Set(requestedCodes.map(normalizeCode));
  const selected = state.bank.filter((code) => wanted.has(code));
  const terms = candidateTerms(state);
  let next = state;
  const placements: AutoPlacement[] = [];
  const skipped: AutoPlaceSkip[] = [];
  const remaining = [...selected];

  while (remaining.length > 0) {
    const placedNow = buildPlaced(next);
    const placedCodes = new Set(placedNow.all.map((p) => p.code));
    const pendingSet = new Set(remaining);
    const isReady = (code: string) => {
      const rule = PREREQS[code];
      if (!rule) return true;
      return rule.groups.every((group) => {
        if (group.anyOf.some((c) => placedCodes.has(c))) return true;
        return !group.anyOf.some((c) => pendingSet.has(c));
      });
    };
    const code = remaining.find(isReady) ?? remaining[0];
    remaining.splice(remaining.indexOf(code), 1);

    if (isTaken(code)) {
      skipped.push({ code, reason: "Already completed." });
      continue;
    }
    if (placedNow.byCode.has(code)) {
      skipped.push({ code, reason: "Already in the plan." });
      continue;
    }
    const term = terms.length > 0 ? findTermForCourse(next, code, terms) : null;
    if (!term) {
      skipped.push({ code, reason: failureReason(next, code, terms) });
      continue;
    }
    const outcome = placeBankCourse(next, code, term);
    if (!outcome.placed) {
      skipped.push({ code, reason: outcome.reason ?? "Could not place it." });
      continue;
    }
    next = outcome.state;
    placements.push({
      code,
      term,
      slotLabel: outcome.slotLabel ?? null,
      kind: outcome.kind === "slot" ? "slot" : "extra",
    });
  }

  return { state: next, placements, skipped };
}
