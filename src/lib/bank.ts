import {
  AUDIT,
  FIRST_PLAN_TERM,
  REQUIREMENTS,
  REQUIREMENT_BY_ID,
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
import { coursePriorityScore } from "./priorities";
import { COMPACT_TERM_LOAD_CAP, planQualityScore } from "./quality";
import { planReducer } from "./state";
import { isTermId, parseTerm, termIndex, termLabel, termsBetween } from "./terms";
import type { PlanState, Section, SlotState } from "./types";
import { courseAllowsTerm, creditsBeforeTerm, evaluatePlan } from "./validate";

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

export interface RearrangeResult {
  state: PlanState;
  changed: boolean;
  /** Extra courses moved into an open requirement box. */
  reassigned: number;
  /** Existing cards moved to a different term. */
  moved: number;
  /** Duplicate or already-completed copies moved to the saved-course bank. */
  banked: number;
}

interface PlannedMove {
  uid: string;
  kind: "slot" | "extra";
  slotId?: string;
  id?: string;
  code: string;
  term: string;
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
function canFillSlot(def: SlotDef, st: SlotState | undefined, allowDeleteHidden: boolean): boolean {
  if (!st || st.course !== null) return false;
  if (st.hidden) {
    if (!allowDeleteHidden || !st.autoHidden || def.optional) return false;
  }
  return true;
}

export function findOpenSlotForCode(state: PlanState, code: string, preferredSlotId?: string) {
  if (preferredSlotId) {
    const preferred = SLOT_BY_ID[preferredSlotId];
    const st = state.slots[preferredSlotId];
    if (preferred && canFillSlot(preferred, st, true) && slotAllowedCodes(preferred).includes(code)) {
      return preferred;
    }
  }
  for (const def of SLOT_DEFS) {
    if (canFillSlot(def, state.slots[def.id], false) && slotAllowedCodes(def).includes(code)) return def;
  }
  for (const def of SLOT_DEFS) {
    if (canFillSlot(def, state.slots[def.id], true) && slotAllowedCodes(def).includes(code)) return def;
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

/** Place an empty requirement box in a term by dragging a requirement card. */
export function placeRequirementBox(
  state: PlanState,
  requirementId: string,
  term: string,
  preferredSlotId?: string,
): PlaceOutcome {
  if (!isTermId(term) || termIndex(term) < termIndex(FIRST_PLAN_TERM)) {
    return { state, placed: false, reason: "Choose a future term." };
  }
  if (parseTerm(term).season === "SU" && !state.inputs.includeSummer) {
    return { state, placed: false, reason: "Summer classes are off. Turn on summer classes." };
  }
  if (termIndex(term) > termIndex(state.inputs.expectedFinal)) {
    return {
      state,
      placed: false,
      reason: `After target (${termLabel(state.inputs.expectedFinal)}). Move the target later.`,
    };
  }
  const req = REQUIREMENT_BY_ID[requirementId];
  if (!req) return { state, placed: false, reason: "Choose a requirement first." };
  if (!SLOT_DEFS.some((def) => def.requirementId === requirementId)) {
    return { state, placed: false, reason: "This requirement has no box to place." };
  }
  const next = planReducer(state, { type: "placeRequirementBox", requirementId, term, preferredSlotId });
  if (next === state) {
    return { state, placed: false, reason: "This requirement has no empty box left to place." };
  }
  return { state: next, placed: true, term, slotLabel: req.label, kind: "slot" };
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
        coursePriorityScore(b.code) - coursePriorityScore(a.code) ||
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

interface PrereqGap {
  kind: "group" | "credits";
  label: string;
  one: boolean;
  need: number;
  have: number;
  term: string;
}

function prerequisiteGap(placed: PlacedIndex, code: string, term: string): PrereqGap | null {
  const rule = PREREQS[code];
  if (!rule) return null;
  if (prereqsSatisfied(placed, code, term)) return null;
  const idx = termIndex(term);
  for (const group of rule.groups) {
    const ok = placed.all.some(
      (p) =>
        group.anyOf.includes(p.code) &&
        (p.termIdx < idx || (p.termIdx === idx && Boolean(group.concurrent))),
    );
    if (!ok) {
      const names = group.anyOf.slice(0, 3);
      const label = names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}` : names[0];
      return { kind: "group", label, one: names.length === 1, need: 0, have: 0, term };
    }
  }
  const have = creditsBeforeTerm(placed, idx);
  if (rule.minCredits && have < rule.minCredits) {
    return { kind: "credits", label: "", one: false, need: rule.minCredits, have, term };
  }
  return null;
}

/** Short actionable reason a course is blocked by a prerequisite or credit minimum. */
export function prerequisiteGapReason(placed: PlacedIndex, code: string, term: string): string | null {
  const gap = prerequisiteGap(placed, code, term);
  if (!gap) return null;
  if (gap.kind === "group") {
    return `Needs ${gap.label} first. Place ${gap.one ? "it" : "one of them"} in an earlier term.`;
  }
  return `Needs ${gap.need} credits before ${termLabel(gap.term)} (has ${gap.have}). Add more credits in earlier terms.`;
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
    if (courseAllowsTerm(code, term) === false) return false;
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
  if (terms.length === 0) {
    return `Your target is ${target}, before the first future term. Move the target later.`;
  }
  const offered = terms.filter((term) => courseAllowsTerm(code, term) !== false);
  if (offered.length === 0) {
    const all = termsBetween(FIRST_PLAN_TERM, state.inputs.expectedFinal);
    const runsInSummer = all.some(
      (term) =>
        term.startsWith("SU") &&
        courseAllowsTerm(code, term) !== false,
    );
    if (!state.inputs.includeSummer && runsInSummer) {
      return "Only runs in summer, but summer classes are off. Turn on summer classes or pick another course.";
    }
    return `Does not run in a term up to ${target}. Move the target later or pick another course.`;
  }
  const placed = buildPlaced(state);
  if (!offered.some((term) => prereqsSatisfied(placed, code, term))) {
    const gap = offered.map((term) => prerequisiteGap(placed, code, term)).find(Boolean);
    if (gap?.kind === "group") {
      return `Needs ${gap.label} first. Add ${gap.one ? "it" : "one of them"} in an earlier term or move the target later.`;
    }
    if (gap?.kind === "credits") {
      return `Needs ${gap.need} credits before ${termLabel(gap.term)} (has ${gap.have}). Add more credits in earlier terms or move the target later.`;
    }
    return `Prerequisite or credit minimum is not met before ${target}. Move the target later or pick another course.`;
  }
  const loadLabel = `${state.inputs.maxCredits} credit${state.inputs.maxCredits === 1 ? "" : "s"}`;
  const hints = ["raise the credit limit"];
  if (!state.inputs.includeSummer) hints.push("allow summer");
  hints.push("move the target later");
  const hintText =
    hints.length === 2 ? `${hints[0]} or ${hints[1]}` : `${hints.slice(0, -1).join(", ")} or ${hints[hints.length - 1]}`;
  return `No room before ${target} at ${loadLabel} per term. ${hintText.charAt(0).toUpperCase()}${hintText.slice(1)}.`;
}

/** Pick the most actionable failure among a requirement's unused candidates. */
function bestFailureReason(state: PlanState, candidates: string[], terms: string[]): string {
  const placed = buildPlaced(state);
  const offered = candidates.filter((code) => terms.some((term) => courseAllowsTerm(code, term) !== false));
  const ready = offered.find((code) => terms.some((term) => prereqsSatisfied(placed, code, term)));
  if (ready) return failureReason(state, ready, terms);
  if (offered.length > 0) return failureReason(state, offered[0], terms);
  return failureReason(state, candidates[0], terms);
}

/**
 * Deterministic auto-placement for chosen bank classes. Courses with unmet
 * prerequisites go after their prerequisite course; each course gets the
 * earliest term up to the target that accepts its offering, prerequisite rule
 * and the credit cap. Open requirement boxes are filled before extras.
 */
function plannedMoves(state: PlanState): PlannedMove[] {
  const items: PlannedMove[] = [];
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || !st.course) continue;
    items.push({
      uid: `slot:${def.id}`,
      kind: "slot",
      slotId: def.id,
      code: st.course,
      term: st.term,
    });
  }
  for (const extra of state.extras) {
    items.push({
      uid: `extra:${extra.id}`,
      kind: "extra",
      id: extra.id,
      code: extra.code,
      term: extra.term,
    });
  }
  return items.sort((a, b) => termIndex(a.term) - termIndex(b.term) || a.uid.localeCompare(b.uid));
}

function applyPlannedMove(state: PlanState, item: PlannedMove, term: string): PlanState {
  if (item.kind === "slot" && item.slotId) {
    return planReducer(state, { type: "moveSlot", slotId: item.slotId, term });
  }
  if (item.kind === "extra" && item.id) {
    return planReducer(state, { type: "moveExtra", id: item.id, term });
  }
  return state;
}

function progressGainFromResults(
  before: Map<string, number>,
  results: ReturnType<typeof evaluateRequirements>,
): { progressGain: number; completed: number } {
  let progressGain = 0;
  let completed = 0;
  for (const result of results) {
    const was = before.get(result.def.id) ?? 0;
    const now = result.satisfied ? 1 : result.progress;
    if (now > was + 1e-9) {
      progressGain += now - was;
      if (result.satisfied && was < 1 - 1e-9) completed += 1;
    }
  }
  return { progressGain, completed };
}

function progressGain(
  before: Map<string, number>,
  state: PlanState,
): { progressGain: number; completed: number } {
  return progressGainFromResults(before, evaluateRequirements(state));
}

function bankPlanned(state: PlanState, item: PlannedMove): PlanState {
  if (item.kind === "slot" && item.slotId) {
    return planReducer(state, { type: "bankSlot", slotId: item.slotId });
  }
  if (item.kind === "extra" && item.id) {
    return planReducer(state, { type: "bankExtra", id: item.id });
  }
  return state;
}

/** Save duplicate planned copies (or a copy of an already-completed course) to the bank. */
function resolveDuplicates(state: PlanState): { state: PlanState; banked: number } {
  const groups = new Map<string, PlannedMove[]>();
  for (const item of plannedMoves(state)) {
    const list = groups.get(item.code);
    if (list) list.push(item);
    else groups.set(item.code, [item]);
  }
  let next = state;
  let banked = 0;
  for (const code of [...groups.keys()].sort()) {
    const list = groups.get(code)!;
    const taken = isTaken(code);
    let toBank: PlannedMove[];
    if (taken) {
      toBank = [...list];
    } else if (list.length > 1) {
      const sorted = [...list].sort((a, b) => {
        const ak = a.kind === "slot" ? 0 : 1;
        const bk = b.kind === "slot" ? 0 : 1;
        if (ak !== bk) return ak - bk;
        const at = termIndex(a.term);
        const bt = termIndex(b.term);
        if (at !== bt) return at - bt;
        return a.uid.localeCompare(b.uid);
      });
      toBank = sorted.slice(1);
    } else {
      continue;
    }
    for (const item of toBank) {
      next = bankPlanned(next, item);
      banked += 1;
    }
  }
  return { state: next, banked };
}

/** Move extra courses into open requirement boxes that accept them. */
function assignExtrasToSlots(state: PlanState): { state: PlanState; reassigned: number } {
  let next = state;
  let reassigned = 0;
  const maxSteps = Math.max(8, state.extras.length + 4);
  for (let guard = 0; guard < maxSteps; guard += 1) {
    const extras = [...next.extras].sort(
      (a, b) => termIndex(a.term) - termIndex(b.term) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id),
    );
    const evaluation = evaluatePlan(next);
    const unmetReqIds = new Set(evaluation.unmet.map((r) => r.def.id));
    let changed = false;
    for (const extra of extras) {
      const open = SLOT_DEFS.filter((def) => {
        const st = next.slots[def.id];
        if (!st || st.course !== null) return false;
        if (st.hidden && (def.optional || !st.autoHidden)) return false;
        return slotAllowedCodes(def).includes(extra.code);
      });
      if (open.length === 0) continue;
      open.sort((a, b) => {
        const au = Number(unmetReqIds.has(a.requirementId));
        const bu = Number(unmetReqIds.has(b.requirementId));
        if (au !== bu) return bu - au;
        const at = next.slots[a.id]?.term ?? a.defaultTerm;
        const bt = next.slots[b.id]?.term ?? b.defaultTerm;
        const ad = Math.abs(termIndex(at) - termIndex(extra.term));
        const bd = Math.abs(termIndex(bt) - termIndex(extra.term));
        if (ad !== bd) return ad - bd;
        return SLOT_DEFS.indexOf(a) - SLOT_DEFS.indexOf(b);
      });
      const slot = open[0];
      let candidate = planReducer(next, { type: "fillSlot", slotId: slot.id, code: extra.code });
      candidate = planReducer(candidate, { type: "moveSlot", slotId: slot.id, term: extra.term });
      candidate = planReducer(candidate, { type: "removeExtra", id: extra.id });
      if (planQualityScore(candidate) < planQualityScore(next)) {
        next = candidate;
        reassigned += 1;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return { state: next, reassigned };
}

/**
 * Move cards that have errors to a better term, or swap two courses when no
 * one-way move helps. Every change must lower the shared plan-quality score.
 */
function repairSchedule(state: PlanState): { state: PlanState; moved: number } {
  let next = state;
  let moved = 0;
  const terms = candidateTerms(next);
  if (terms.length === 0) return { state: next, moved };
  const maxSteps = Math.max(8, plannedMoves(next).length * 2);
  for (let step = 0; step < maxSteps; step += 1) {
    const evaluation = evaluatePlan(next);
    if (evaluation.errors.length === 0) break;
    const errorUids = new Set<string>();
    for (const issue of evaluation.errors) {
      for (const uid of issue.uids ?? []) errorUids.add(uid);
    }
    const items = plannedMoves(next).filter((item) => errorUids.has(item.uid));
    if (items.length === 0) break;
    const currentScore = planQualityScore(next, evaluation);
    let best: { state: PlanState; score: number; movedCards: number } | null = null;
    for (const item of items) {
      for (const term of terms) {
        if (term === item.term) continue;
        const candidate = applyPlannedMove(next, item, term);
        if (candidate === next) continue;
        const score = planQualityScore(candidate);
        if (score >= currentScore) continue;
        if (!best || score < best.score) best = { state: candidate, score, movedCards: 1 };
      }
    }
    if (!best) {
      // Two-course exchange: swap an error card with another planned card.
      const all = plannedMoves(next);
      for (const item of items) {
        for (const other of all) {
          if (other.uid === item.uid || other.term === item.term) continue;
          let candidate = applyPlannedMove(next, item, other.term);
          candidate = applyPlannedMove(candidate, other, item.term);
          if (candidate === next) continue;
          const score = planQualityScore(candidate);
          if (score >= currentScore) continue;
          if (!best || score < best.score) best = { state: candidate, score, movedCards: 2 };
        }
      }
    }
    if (!best) break;
    next = best.state;
    moved += best.movedCards;
  }
  return { state: next, moved };
}

/**
 * Move cards when the shared quality score improves: pull them earlier, or
 * rebalance overpacked terms without moving the finish term later. A strict
 * score decrease guarantees termination and keeps a tight plan unchanged.
 */
function compactSchedule(state: PlanState): { state: PlanState; moved: number } {
  let next = state;
  let moved = 0;
  const terms = candidateTerms(next);
  if (terms.length === 0) return { state: next, moved };
  const itemCount = plannedMoves(next).length;
  const maxPasses = Math.max(2, Math.min(8, Math.ceil(itemCount / 6) + 2));
  // Keep rearrangement from stuffing terms toward a raised credit cap. The
  // credit cap still allows up to 30 credits; compaction and rebalancing aim
  // for a comfortable load instead (one extra 3-4 credit class past 15).
  const softCap = Math.min(state.inputs.maxCredits, COMPACT_TERM_LOAD_CAP);
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    const moves = plannedMoves(next);
    if (moves.length === 0) break;
    let lastIdx = -Infinity;
    for (const move of moves) lastIdx = Math.max(lastIdx, termIndex(move.term));
    const allowedTerms = terms.filter((term) => termIndex(term) <= lastIdx);
    for (const item of moves) {
      let liveTerm = item.term;
      if (item.kind === "slot" && item.slotId) {
        const st = next.slots[item.slotId];
        if (!st || st.hidden || st.course !== item.code) continue;
        liveTerm = st.term;
      } else if (item.kind === "extra" && item.id) {
        const extra = next.extras.find((e) => e.id === item.id);
        if (!extra || extra.code !== item.code) continue;
        liveTerm = extra.term;
      }
      const currentEval = evaluatePlan(next);
      const currentScore = planQualityScore(next, currentEval);
      let bestState: PlanState | null = null;
      let bestScore = currentScore;
      for (const term of allowedTerms) {
        if (term === liveTerm) continue;
        const destLoad = (currentEval.plannedCreditsByTerm[term] ?? 0) + creditsOf(item.code);
        if (destLoad > softCap) continue;
        const candidate = applyPlannedMove(next, { ...item, term: liveTerm }, term);
        if (candidate === next) continue;
        const score = planQualityScore(candidate);
        if (score < bestScore) {
          bestScore = score;
          bestState = candidate;
        }
      }
      if (bestState) {
        next = bestState;
        moved += 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return { state: next, moved };
}

/**
 * Deterministic rearrangement of classes already in the plan: save duplicate
 * copies to the bank, assign extras to matching open requirement boxes, repair
 * scheduling errors with one-way moves or two-course swaps, then pull courses
 * earlier when the shared quality score improves.
 */
export function rearrangePlan(state: PlanState): RearrangeResult {
  const deduped = resolveDuplicates(state);
  const assigned = assignExtrasToSlots(deduped.state);
  const repaired = repairSchedule(assigned.state);
  const compacted = compactSchedule(repaired.state);
  const next = compacted.state;
  return {
    state: next,
    changed: next !== state,
    reassigned: assigned.reassigned,
    moved: repaired.moved + compacted.moved,
    banked: deduped.banked,
  };
}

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
  // Boxes hidden by Delete future classes still count for smart fill: filling
  // one unhides it. Manually hidden boxes stay hidden, and optional boxes
  // (requirements with no template slot) are only placed by dragging a card.
  return SLOT_DEFS.filter((def) => {
    if (def.optional) return false;
    const st = state.slots[def.id];
    if (!st || st.course !== null) return false;
    return !st.hidden || Boolean(st.autoHidden);
  });
}

function openSlotFailureReason(state: PlanState, def: SlotDef, terms: string[]): string {
  const placed = buildPlaced(state);
  const candidates = slotAllowedCodes(def).filter(
    (code) => !isTaken(code) && !placed.byCode.has(code) && !state.bank.includes(code),
  );
  if (candidates.length === 0) {
    return "No unused course from this requirement's list is available. Add a course or save one to the bank first.";
  }
  const firstFeasible = candidates.find(
    (code) => terms.length > 0 && findTermForCourse(state, code, terms, state.slots[def.id]?.term) !== null,
  );
  if (firstFeasible) return `Could not add ${firstFeasible} to an open term. Check the credit limit and target term.`;
  return bestFailureReason(state, candidates, terms);
}

function gapFailureReason(state: PlanState, def: RequirementDef, terms: string[]): string {
  const placed = buildPlaced(state);
  const allowed = requirementAllowedCodes(def);
  const candidates = allowed.filter(
    (code) => !isTaken(code) && !placed.byCode.has(code) && !state.bank.includes(code),
  );
  if (candidates.length === 0) {
    return "No unused course from this requirement's list is available. Add a course or save one to the bank first.";
  }
  const fitting = candidates.find(
    (code) => terms.length > 0 && findTermForCourse(state, code, terms) !== null,
  );
  if (!fitting) return bestFailureReason(state, candidates, terms);
  return "No remaining course from its list adds progress. Pick another course or check the credit limit.";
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

function smartFillPass(
  state: PlanState,
  selectedCodes: string[],
  requirementIds: string[] | undefined,
  mode: "progress" | "credit",
): AutoPlaceResult {
  const targetIds = requirementIds && requirementIds.length > 0 ? new Set(requirementIds) : null;
  const base = autoPlaceBank(state, selectedCodes);
  let next = base.state;
  const placements = [...base.placements];
  const skipped = [...base.skipped];
  const terms = candidateTerms(state);
  const planSize = state.extras.length + Object.values(state.slots).filter((slot) => slot.course !== null).length;
  const slotGuard = Math.max(8, SLOT_DEFS.length + planSize + 2);
  const gapGuard = Math.max(8, REQUIREMENTS.length + planSize + 4);

  for (let guard = 0; guard < slotGuard; guard += 1) {
    const slots = openSlots(next).filter((def) => !targetIds || targetIds.has(def.requirementId));
    if (slots.length === 0) break;
    const placed = buildPlaced(next);
    const requirementResults = evaluateRequirements(next, placed);
    const unmetLabels = new Set(
      requirementResults.filter((r) => !r.satisfied).map((r) => r.def.label),
    );
    const beforeProgress = new Map(
      requirementResults.map((r) => [r.def.id, r.satisfied ? 1 : r.progress] as const),
    );
    const slotChoices = slots.map((def) => {
      const options: {
        code: string;
        term: string;
        coverage: number;
        unmetCoverage: number;
        priority: number;
        known: boolean;
        credits: number;
        progressGain: number;
        completed: number;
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
        const outcome = placeBankCourse(next, code, term, def.id);
        if (!outcome.placed) continue;
        const gain = progressGain(beforeProgress, outcome.state);
        const unmetCoverage = courseRequirementTags(code).filter((label) => unmetLabels.has(label)).length;
        options.push({
          code,
          term,
          coverage: slots.filter((slot) => slotAllowedCodes(slot).includes(code)).length,
          unmetCoverage,
          priority: coursePriorityScore(code, 1 + unmetCoverage),
          known: courseInfo(code).known,
          credits: creditsOf(code),
          progressGain: gain.progressGain,
          completed: gain.completed,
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
    const best = [...chosen.options].sort((a, b) => {
      if (mode === "credit") {
        return (
          b.priority - a.priority ||
          b.unmetCoverage - a.unmetCoverage ||
          b.coverage - a.coverage ||
          Number(b.known) - Number(a.known) ||
          a.credits - b.credits ||
          termIndex(a.term) - termIndex(b.term) ||
          a.code.localeCompare(b.code)
        );
      }
      return (
        b.completed - a.completed ||
        b.progressGain - a.progressGain ||
        b.priority - a.priority ||
        b.unmetCoverage - a.unmetCoverage ||
        b.coverage - a.coverage ||
        Number(b.known) - Number(a.known) ||
        a.credits - b.credits ||
        termIndex(a.term) - termIndex(b.term) ||
        a.code.localeCompare(b.code)
      );
    })[0];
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

  // Fill remaining requirement credit gaps with real courses even when a
  // different open box is still blocked. Each pick must move the target
  // requirement's actual progress (credits/categories), not just its label.
  const blockedLabels = new Set<string>();
  const gapFailures = new Map<string, string>();
  for (let guard = 0; guard < gapGuard; guard += 1) {
    const allUnmet = evaluateRequirements(next).filter((r) => !r.satisfied);
    const unmet = allUnmet.filter(
      (r) => !blockedLabels.has(r.def.label) && (!targetIds || targetIds.has(r.def.id)),
    );
    if (unmet.length === 0) break;
    const placed = buildPlaced(next);
    const unmetLabels = new Set(allUnmet.map((r) => r.def.label));
    const beforeProgress = new Map(
      evaluateRequirements(next, placed).map((r) => [r.def.id, r.satisfied ? 1 : r.progress] as const),
    );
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
        priority: number;
        known: boolean;
        credits: number;
        progressGain: number;
        completed: number;
      }[] = [];
      const beforeDef = result.satisfied ? 1 : result.progress;
      for (const code of candidates) {
        const term = terms.length > 0 ? findTermForCourse(next, code, terms) : null;
        if (!term) continue;
        const outcome = placeBankCourse(next, code, term);
        if (!outcome.placed) continue;
        const afterResults = evaluateRequirements(outcome.state);
        const afterDef = afterResults.find((r) => r.def.id === def.id);
        const afterValue = afterDef ? (afterDef.satisfied ? 1 : afterDef.progress) : 0;
        if (afterValue <= beforeDef + 1e-9) continue;
        const gain = progressGainFromResults(beforeProgress, afterResults);
        const unmetCoverage = courseRequirementTags(code).filter((label) => unmetLabels.has(label)).length;
        options.push({
          code,
          term,
          unmetCoverage,
          priority: coursePriorityScore(code, 1 + unmetCoverage),
          known: courseInfo(code).known,
          credits: creditsOf(code),
          progressGain: gain.progressGain,
          completed: gain.completed,
        });
      }
      if (options.length === 0) {
        blockedLabels.add(def.label);
        gapFailures.set(def.label, gapFailureReason(next, def, terms));
        continue;
      }
      const sorted = options.sort((a, b) => {
        if (mode === "credit") {
          return (
            b.priority - a.priority ||
            b.unmetCoverage - a.unmetCoverage ||
            Number(b.known) - Number(a.known) ||
            b.credits - a.credits ||
            termIndex(a.term) - termIndex(b.term) ||
            a.code.localeCompare(b.code)
          );
        }
        return (
          b.completed - a.completed ||
          b.progressGain - a.progressGain ||
          b.priority - a.priority ||
          b.unmetCoverage - a.unmetCoverage ||
          Number(b.known) - Number(a.known) ||
          b.credits - a.credits ||
          termIndex(a.term) - termIndex(b.term) ||
          a.code.localeCompare(b.code)
        );
      });
      const best = sorted[0];
      const chosenOutcome = placeBankCourse(next, best.code, best.term);
      if (!chosenOutcome.placed) {
        blockedLabels.add(def.label);
        gapFailures.set(def.label, gapFailureReason(next, def, terms));
        continue;
      }
      next = chosenOutcome.state;
      placements.push({
        code: best.code,
        term: best.term,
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
      reason:
        gapFailures.get(result.def.label) ??
        "Requirement still open. Add another class from its list or check the credit limit, summer setting and target term.",
    });
  }

  return { state: next, placements, skipped, mode: "smart", unfilledRequirements };
}

/**
 * Smart fill tries the progress-first pass. If it leaves a requirement gap,
 * it also runs the credit-frugal pass and keeps whichever plan has the better
 * shared quality score. This keeps tight credit budgets feasible while still
 * preferring real requirement progress when both passes work.
 */
export function smartFillRequirements(
  state: PlanState,
  selectedCodes: string[] = [],
  requirementIds?: string[],
): AutoPlaceResult {
  const progress = smartFillPass(state, selectedCodes, requirementIds, "progress");
  if ((progress.unfilledRequirements?.length ?? 0) === 0) return progress;
  const credit = smartFillPass(state, selectedCodes, requirementIds, "credit");
  return planQualityScore(credit.state) < planQualityScore(progress.state) ? credit : progress;
}
