import {
  AUDIT,
  FIRST_PLAN_TERM,
  SLOT_BY_ID,
  SLOT_DEFS,
  courseInfo,
  courseRequirementTags,
  creditsOf,
  numberLevel,
  slotAllowedCodes,
  subjectOf,
  unionPools,
} from "./curriculum";
import type { RequirementDef, SlotDef } from "./curriculum";
import { buildPlaced, evaluateRequirements } from "./coverage";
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

export interface RequirementGap {
  slotLabel: string;
  reason: string;
}

export interface AutoPlaceResult {
  state: PlanState;
  placements: AutoPlacement[];
  skipped: AutoPlaceSkip[];
  /** "smart" = auto-picked and placed classes for open requirement boxes. */
  mode?: "selected" | "smart";
  unfilledRequirements?: RequirementGap[];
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

/**
 * The first visible, empty requirement box whose pool accepts `code`.
 * When `preferredSlotId` is given and that box accepts the course, it wins.
 */
export function findOpenSlotForCode(state: PlanState, code: string, preferredSlotId?: string) {
  if (preferredSlotId) {
    const preferred = SLOT_BY_ID[preferredSlotId];
    const st = state.slots[preferredSlotId];
    if (
      preferred &&
      st &&
      !st.hidden &&
      st.course === null &&
      slotAllowedCodes(preferred).includes(code)
    ) {
      return preferred;
    }
  }
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || st.course !== null) continue;
    if (slotAllowedCodes(def).includes(code)) return def;
  }
  return null;
}

/** Requirement labels to show on a course card and its drag preview. */
export function requirementLabelsFor(state: PlanState, rawCode: string): string[] {
  const code = normalizeCode(rawCode);
  const labels: string[] = [];
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || st.course !== null) continue;
    if (slotAllowedCodes(def).includes(code) && !labels.includes(def.boxLabel)) {
      labels.push(def.boxLabel);
    }
  }
  for (const tag of courseRequirementTags(code)) {
    if (!labels.includes(tag)) labels.push(tag);
  }
  return labels;
}

/**
 * Place a course from the bank (or a suggestion) into a future term.
 * If an open requirement box accepts the course, the box is filled; otherwise
 * the course becomes an additional-course card in that term.
 */
export function placeBankCourse(
  state: PlanState,
  rawCode: string,
  term: string,
  preferredSlotId?: string,
): PlaceOutcome {
  const code = normalizeCode(rawCode);
  if (!code) return { state, placed: false, reason: "No course code was given." };
  if (!isTermId(term) || termIndex(term) < termIndex(FIRST_PLAN_TERM)) {
    return { state, placed: false, reason: "Choose a future term." };
  }
  if (isTaken(code)) return { state, placed: false, reason: "Already completed." };

  const placed = buildPlaced(state);
  if (placed.byCode.has(code)) return { state, placed: false, reason: "Already in the plan." };

  const slot = findOpenSlotForCode(state, code, preferredSlotId);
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

export function prereqsSatisfied(placed: PlacedIndex, code: string, term: string): boolean {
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

function findTermForCourse(
  state: PlanState,
  code: string,
  terms: string[],
  preferredTerm?: string | null,
): string | null {
  const placed = buildPlaced(state);
  const credits = creditsByTerm(placed);
  const courseCredit = creditsOf(code);
  const fits = (term: string) => {
    if (offeringAllowsTerm(courseInfo(code).offered, term) === false) return false;
    if (!prereqsSatisfied(placed, code, term)) return false;
    return (credits[term] ?? 0) + courseCredit <= state.inputs.maxCredits;
  };
  if (preferredTerm && terms.includes(preferredTerm) && fits(preferredTerm)) return preferredTerm;
  for (const term of terms) {
    if (fits(term)) return term;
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

function openSlots(state: PlanState): SlotDef[] {
  return SLOT_DEFS.filter((def) => {
    const st = state.slots[def.id];
    return Boolean(st && !st.hidden && st.course === null);
  });
}

function openSlotFailureReason(state: PlanState, def: SlotDef, terms: string[]): string {
  const placed = buildPlaced(state);
  const candidates = slotAllowedCodes(def).filter(
    (code) => !isTaken(code) && !placed.byCode.has(code) && !state.bank.includes(code),
  );
  if (candidates.length === 0) return "No unused course from this requirement's list is available.";
  const firstFeasible = candidates.find(
    (code) => terms.length > 0 && findTermForCourse(state, code, terms, state.slots[def.id]?.term) !== null,
  );
  if (firstFeasible) return `Could not add ${firstFeasible} to an open term.`;
  return failureReason(state, candidates[0], terms);
}

/**
 * Smart placement: first place the selected bank classes, then pick one valid
 * course for every visible open requirement box. Each pick prefers the box's
 * own term when it fits, then the earliest valid term. Credit caps, target
 * term, catalog offerings, prerequisites and the summer setting are respected.
 */
const EE_EXTRA_POOLS = ["MELE-CPE:0", "MELE-CPE:1", "MELE-CPE:2"];
const MINOR_EXTRA_POOLS = ["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"];
const KD_EXTRA_POOLS = [
  "FINEARTS2:0",
  "FINEARTS2:1",
  "HUMAN:0",
  "SOCSCI:0",
  "NATSCI2:0",
  "NATSCILAB:0",
];

/** Courses that can count toward a requirement (pools + fixed codes). */
export function requirementAllowedCodes(def: RequirementDef): string[] {
  switch (def.kind) {
    case "pool": {
      const codes = [...(def.poolKeys ? unionPools(def.poolKeys) : []), ...(def.codes ?? [])];
      return [...new Set(codes)].filter(
        (code) => !def.excludeSubjects?.includes(subjectOf(code)),
      );
    }
    case "eeElectives":
      return unionPools(EE_EXTRA_POOLS);
    case "seniorDesign":
      return ["EE 4899", "EE 4999", "EE 4951"];
    case "minorUpper":
      return unionPools(MINOR_EXTRA_POOLS).filter((code) => numberLevel(code) >= 3000);
    case "kdTotal":
      return unionPools(KD_EXTRA_POOLS);
  }
}

export function smartFillRequirements(
  state: PlanState,
  selectedCodes: string[] = [],
  requirementIds?: string[],
): AutoPlaceResult {
  const targetIds = requirementIds && requirementIds.length > 0 ? new Set(requirementIds) : null;
  const base = autoPlaceBank(state, selectedCodes);
  let next = base.state;
  const placements = [...base.placements];
  const skipped = [...base.skipped];
  const terms = candidateTerms(state);

  for (let guard = 0; guard < SLOT_DEFS.length + 2; guard += 1) {
    const slots = openSlots(next).filter((def) => !targetIds || targetIds.has(def.requirementId));
    if (slots.length === 0) break;
    const placed = buildPlaced(next);
    const unmetLabels = new Set(
      evaluateRequirements(next)
        .filter((r) => !r.satisfied)
        .map((r) => r.def.label),
    );
    const slotChoices = slots.map((def) => {
      const options: {
        code: string;
        term: string;
        coverage: number;
        unmetCoverage: number;
        known: boolean;
        credits: number;
      }[] = [];
      const seen = new Set<string>();
      for (const code of slotAllowedCodes(def)) {
        if (seen.has(code)) continue;
        seen.add(code);
        if (isTaken(code) || placed.byCode.has(code) || next.bank.includes(code)) continue;
        const term = terms.length > 0
          ? findTermForCourse(next, code, terms, next.slots[def.id]?.term)
          : null;
        if (!term) continue;
        options.push({
          code,
          term,
          coverage: slots.filter((slot) => slotAllowedCodes(slot).includes(code)).length,
          unmetCoverage: courseRequirementTags(code).filter((label) => unmetLabels.has(label)).length,
          known: courseInfo(code).known,
          credits: creditsOf(code),
        });
      }
      return { def, options };
    });
    const withOptions = slotChoices.filter((choice) => choice.options.length > 0);
    if (withOptions.length === 0) break;
    withOptions.sort(
      (a, b) =>
        a.options.length - b.options.length ||
        SLOT_DEFS.findIndex((def) => def.id === a.def.id) - SLOT_DEFS.findIndex((def) => def.id === b.def.id),
    );
    const chosen = withOptions[0];
    const best = [...chosen.options].sort(
      (a, b) =>
        b.unmetCoverage - a.unmetCoverage ||
        b.coverage - a.coverage ||
        Number(b.known) - Number(a.known) ||
        b.credits - a.credits ||
        termIndex(a.term) - termIndex(b.term) ||
        a.code.localeCompare(b.code),
    )[0];
    const outcome = placeBankCourse(next, best.code, best.term, chosen.def.id);
    if (!outcome.placed) break;
    next = outcome.state;
    placements.push({
      code: best.code,
      term: best.term,
      slotLabel: outcome.slotLabel ?? chosen.def.boxLabel,
      kind: "slot",
    });
  }

  // Fill remaining requirement credit gaps with extra classes when the open
  // boxes alone did not meet a credit minimum or the requirement has no box.
  const blockedLabels = new Set<string>();
  for (let guard = 0; guard < 14; guard += 1) {
    const open = openSlots(next).filter((def) => !targetIds || targetIds.has(def.requirementId));
    if (open.length > 0) break;
    const allUnmet = evaluateRequirements(next).filter((r) => !r.satisfied);
    const unmet = allUnmet.filter(
      (r) => !blockedLabels.has(r.def.label) && (!targetIds || targetIds.has(r.def.id)),
    );
    if (unmet.length === 0) break;
    const placed = buildPlaced(next);
    const unmetLabels = new Set(allUnmet.map((r) => r.def.label));
    let placedExtra = false;
    for (const result of unmet) {
      const def = result.def;
      const allowed = new Set(requirementAllowedCodes(def));
      const candidates = [...allowed].filter(
        (code) => !isTaken(code) && !placed.byCode.has(code) && !next.bank.includes(code),
      );
      const options: {
        code: string;
        term: string;
        unmetCoverage: number;
        known: boolean;
        credits: number;
      }[] = [];
      for (const code of candidates) {
        const term = terms.length > 0 ? findTermForCourse(next, code, terms) : null;
        if (!term) continue;
        options.push({
          code,
          term,
          unmetCoverage: courseRequirementTags(code).filter((label) => unmetLabels.has(label)).length,
          known: courseInfo(code).known,
          credits: creditsOf(code),
        });
      }
      if (options.length === 0) {
        blockedLabels.add(def.label);
        continue;
      }
      const sorted = options.sort(
        (a, b) =>
          b.unmetCoverage - a.unmetCoverage ||
          Number(b.known) - Number(a.known) ||
          b.credits - a.credits ||
          termIndex(a.term) - termIndex(b.term) ||
          a.code.localeCompare(b.code),
      );
      let chosenOutcome: ReturnType<typeof placeBankCourse> | null = null;
      let chosenCode = "";
      let chosenTerm = "";
      const beforeProgress = result.progress;
      for (const option of sorted) {
        const outcome = placeBankCourse(next, option.code, option.term);
        if (!outcome.placed) continue;
        if (def.kind !== "pool") {
          // Some rules (EE categories, Knowledge Domain, minor upper credits)
          // only count certain extra courses; skip a pick that adds no progress.
          const after = evaluateRequirements(outcome.state).find((r) => r.def.id === def.id);
          if (!after || (!after.satisfied && after.progress <= beforeProgress)) continue;
        }
        chosenOutcome = outcome;
        chosenCode = option.code;
        chosenTerm = option.term;
        break;
      }
      if (!chosenOutcome) {
        blockedLabels.add(def.label);
        continue;
      }
      next = chosenOutcome.state;
      placements.push({
        code: chosenCode,
        term: chosenTerm,
        slotLabel: chosenOutcome.kind === "slot" ? chosenOutcome.slotLabel ?? def.label : def.label,
        kind: chosenOutcome.kind === "slot" ? "slot" : "extra",
      });
      placedExtra = true;
      break;
    }
    if (!placedExtra) break;
  }

  const remainingOpen = openSlots(next).filter((def) => !targetIds || targetIds.has(def.requirementId));
  const openReqIds = new Set(remainingOpen.map((def) => def.requirementId));
  const unfilledRequirements: RequirementGap[] = remainingOpen.map((def) => ({
    slotLabel: def.boxLabel,
    reason: openSlotFailureReason(next, def, terms),
  }));
  for (const result of evaluateRequirements(next)) {
    if (result.satisfied || openReqIds.has(result.def.id)) continue;
    if (targetIds && !targetIds.has(result.def.id)) continue;
    if (unfilledRequirements.some((gap) => gap.slotLabel === result.def.label)) continue;
    unfilledRequirements.push({
      slotLabel: result.def.label,
      reason: "Requirement still open; add or pick another class from its list.",
    });
  }

  return { state: next, placements, skipped, mode: "smart", unfilledRequirements };
}
