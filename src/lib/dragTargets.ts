import {
  AUDIT,
  FIRST_PLAN_TERM,
  SLOT_BY_ID,
  courseRequirementTags,
  creditsOf,
} from "./curriculum";
import {
  findOpenSlotForCode,
  prerequisiteGapReason,
  requirementLabelsFor,
} from "./bank";
import type { PlacedIndex } from "./coverage";
import { planReducer } from "./state";
import { isTermId, parseTerm, termIndex, termLabel } from "./terms";
import type { DragPayload, PlanIssue, PlanState } from "./types";
import { courseAllowsTerm, evaluatePlan } from "./validate";
import type { PlanEvaluation } from "./validate";

export interface TermDragInfo {
  term: string;
  code: string;
  eligible: boolean;
  current: boolean;
  reason: string | null;
  creditsBefore: number;
  creditsAfter: number;
  maxCredits: number;
  courseCredits: number;
  fills: string | null;
  checkCatalog: boolean;
}

function payloadCourse(state: PlanState, payload: DragPayload): {
  code: string;
  sourceTerm: string | null;
  uid: string | null;
  fills: string | null;
  preferredSlotId?: string;
  requirementLabel?: string;
} | null {
  if (payload.kind === "requirement") return null;
  if (payload.kind === "bank") {
    return {
      code: payload.code,
      sourceTerm: null,
      uid: null,
      fills: null,
      preferredSlotId: payload.preferredSlotId,
      requirementLabel: payload.requirementLabel,
    };
  }
  if (payload.kind === "slot") {
    const st = state.slots[payload.id];
    const def = SLOT_BY_ID[payload.id];
    if (!st?.course) return null;
    return {
      code: st.course,
      sourceTerm: st.term,
      uid: `slot:${payload.id}`,
      fills: def?.boxLabel ?? null,
    };
  }
  const extra = state.extras.find((e) => e.id === payload.id);
  if (!extra) return null;
  return {
    code: extra.code,
    sourceTerm: extra.term,
    uid: `extra:${payload.id}`,
    fills: null,
  };
}

function prereqBlockReason(placed: PlacedIndex, code: string, term: string): string | null {
  return prerequisiteGapReason(placed, code, term);
}

function conciseIssue(
  issue: PlanIssue,
  code: string,
  before: number,
  after: number,
  max: number,
): string {
  switch (issue.kind) {
    case "offering":
      return "Not offered in this term. Try another term.";
    case "credits":
      return `Over credit limit (${before} + ${creditsOf(code)} = ${after}/${max} cr). Raise the limit or pick another term.`;
    case "summer":
      return "Summer classes are off. Turn on summer classes.";
    case "target":
      return "After your target term. Move the target later.";
    case "prereq":
      if (issue.message.includes("credits are completed or planned") || issue.message.includes("needs more credits")) {
        return "Needs more credits before this term. Add credits in earlier terms or move the target later.";
      }
      return issue.message.includes("needs") && issue.message.includes("first")
        ? `${issue.message.replace(/^.*?needs /, "Needs ").replace(/ first.*$/, " first.")} Place the prerequisite in an earlier term.`
        : "Prerequisite not met. Place the prerequisite in an earlier term.";
    case "duplicate":
      return issue.message.includes("already completed") ? "Already completed." : "Already in the plan.";
    default:
      return issue.message;
  }
}

/**
 * Compute how every editable term responds to the card being dragged.
 * Eligible terms are offered, under the credit cap, satisfy prerequisites,
 * respect the target and summer setting, and keep existing prerequisites valid.
 */
export function computeTermDragInfos(
  state: PlanState,
  evaluation: PlanEvaluation,
  payload: DragPayload,
  terms: string[],
): Map<string, TermDragInfo> {
  const out = new Map<string, TermDragInfo>();
  if (payload.kind === "requirement") {
    const max = state.inputs.maxCredits;
    for (const term of terms) {
      const before = evaluation.plannedCreditsByTerm[term] ?? 0;
      let reason: string | null = null;
      if (!isTermId(term) || termIndex(term) < termIndex(FIRST_PLAN_TERM)) reason = "Choose a future term.";
      else if (parseTerm(term).season === "SU" && !state.inputs.includeSummer) {
        reason = "Summer classes are off. Turn on summer classes.";
      } else if (termIndex(term) > termIndex(state.inputs.expectedFinal)) {
        reason = `After target (${termLabel(state.inputs.expectedFinal)}). Move the target later.`;
      }
      out.set(term, {
        term,
        code: "",
        eligible: reason === null,
        current: false,
        reason,
        creditsBefore: before,
        creditsAfter: before,
        maxCredits: max,
        courseCredits: 0,
        fills: payload.requirementLabel,
        checkCatalog: false,
      });
    }
    return out;
  }
  const base = payloadCourse(state, payload);
  if (!base) return out;

  const { code, sourceTerm, uid, preferredSlotId, requirementLabel } = base;
  const courseCr = creditsOf(code);
  const max = state.inputs.maxCredits;
  if (payload.kind === "bank") {
    const taken = AUDIT.taken.some((t) => t.code === code);
    const planned = evaluation.placed.byCode.has(code);
    const openSlot = findOpenSlotForCode(state, code, preferredSlotId);
    const fills =
      openSlot?.boxLabel ??
      requirementLabel ??
      requirementLabelsFor(state, code)[0] ??
      null;
    for (const term of terms) {
      const before = evaluation.plannedCreditsByTerm[term] ?? 0;
      const after = before + courseCr;
      let reason: string | null = null;
      if (!isTermId(term) || termIndex(term) < termIndex(FIRST_PLAN_TERM)) reason = "Choose a future term.";
      else if (taken) reason = "Already completed.";
      else if (planned) reason = "Already in the plan.";
      else if (parseTerm(term).season === "SU" && !state.inputs.includeSummer) {
        reason = "Summer classes are off. Turn on summer classes.";
      } else if (termIndex(term) > termIndex(state.inputs.expectedFinal)) {
        reason = `After target (${termLabel(state.inputs.expectedFinal)}). Move the target later.`;
      } else if (courseAllowsTerm(code, term) === false) {
        reason = "Not offered in this term. Try another term.";
      } else {
        const prereq = prereqBlockReason(evaluation.placed, code, term);
        if (prereq) reason = prereq;
        else if (after > max) {
          reason = `Over credit limit (${before} + ${courseCr} = ${after}/${max} cr). Raise the limit or pick another term.`;
        }
      }
      out.set(term, {
        term,
        code,
        eligible: reason === null,
        current: false,
        reason,
        creditsBefore: before,
        creditsAfter: after,
        maxCredits: max,
        courseCredits: courseCr,
        fills,
        checkCatalog: courseAllowsTerm(code, term) === null,
      });
    }
    return out;
  }

  // Moving an existing planned card: simulate the move so prerequisite chains
  // on both the moved course and its dependents stay correct.
  for (const term of terms) {
    const before = Math.max(0, (evaluation.plannedCreditsByTerm[term] ?? 0));
    if (term === sourceTerm) {
      out.set(term, {
        term,
        code,
        eligible: false,
        current: true,
        reason: "Current term",
        creditsBefore: Math.max(0, before - courseCr),
        creditsAfter: before,
        maxCredits: max,
        courseCredits: courseCr,
        fills: base.fills,
        checkCatalog: courseAllowsTerm(code, term) === null,
      });
      continue;
    }
    let candidate = state;
    if (payload.kind === "slot") {
      candidate = planReducer(state, { type: "moveSlot", slotId: payload.id, term });
    } else if (payload.kind === "extra") {
      candidate = planReducer(state, { type: "moveExtra", id: payload.id, term });
    }
    const candidateEval = evaluatePlan(candidate);
    const targetAfter = candidateEval.plannedCreditsByTerm[term] ?? 0;
    const targetBefore = Math.max(0, targetAfter - courseCr);
    const relevant = uid
      ? candidateEval.errors.filter((issue) => issue.uids?.includes(uid))
      : candidateEval.errors;
    let reason: string | null = null;
    if (parseTerm(term).season === "SU" && !state.inputs.includeSummer) {
      reason = "Summer classes are off. Turn on summer classes.";
    } else if (termIndex(term) > termIndex(state.inputs.expectedFinal)) {
      reason = `After target (${termLabel(state.inputs.expectedFinal)}). Move the target later.`;
    } else if (relevant.length > 0) {
      reason = conciseIssue(relevant[0], code, targetBefore, targetAfter, max);
    }
    out.set(term, {
      term,
      code,
      eligible: reason === null,
      current: false,
      reason,
      creditsBefore: targetBefore,
      creditsAfter: targetAfter,
      maxCredits: max,
      courseCredits: courseCr,
      fills: base.fills,
      checkCatalog: courseAllowsTerm(code, term) === null,
    });
  }
  return out;
}

/** Short requirement labels a card would fill, used in drag previews. */
export function dragFillsLabels(state: PlanState, payload: DragPayload): string[] {
  if (payload.kind === "requirement") return [payload.requirementLabel];
  if (payload.kind === "bank") {
    if (payload.requirementLabel) return [payload.requirementLabel];
    const open = findOpenSlotForCode(state, payload.code, payload.preferredSlotId);
    if (open) return [open.boxLabel];
    return requirementLabelsFor(state, payload.code);
  }
  if (payload.kind === "slot") {
    return SLOT_BY_ID[payload.id] ? [SLOT_BY_ID[payload.id].boxLabel] : [];
  }
  return courseRequirementTags(
    state.extras.find((e) => e.id === payload.id)?.code ?? "",
  );
}

