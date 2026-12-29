import {
  DEFAULT_INPUTS,
  EXPECTED_FINAL_OPTIONS,
  FIRST_PLAN_TERM,
  SLOT_BY_ID,
  SLOT_DEFS,
  activeSamplePlanFinalTerm,
  activeSamplePlanUsesSummer,
  defaultExtraCourses,
} from "./curriculum";
import { addTerms, isTermId, termIndex } from "./terms";
import type { SlotDef } from "./curriculum";
import type { ExtraCourse, PlanInputs, PlanState, SlotState } from "./types";

export const STATE_VERSION = 1 as const;

export function defaultSlotState(defs: SlotDef[] = SLOT_DEFS): Record<string, SlotState> {
  const slots: Record<string, SlotState> = {};
  for (const def of defs) {
    if (def.optional) {
      slots[def.id] = { course: null, term: def.defaultTerm, hidden: true };
    } else {
      slots[def.id] = { course: def.defaultCourse, term: def.defaultTerm };
    }
  }
  return slots;
}

export function createDefaultState(): PlanState {
  const sampleFinal = activeSamplePlanFinalTerm();
  return {
    version: STATE_VERSION,
    inputs: {
      ...DEFAULT_INPUTS,
      ...(sampleFinal ? { expectedFinal: sampleFinal } : {}),
      ...(activeSamplePlanUsesSummer() ? { includeSummer: true } : {}),
    },
    slots: defaultSlotState(),
    extras: defaultExtraCourses(),
    bank: [],
  };
}

/**
 * Empty requirement boxes for the active curriculum, with the current inputs
 * kept. Used after loading APAS reports: no courses are auto-filled into terms.
 */
export function emptyRequirementPlan(state: PlanState): PlanState {
  const slots: Record<string, SlotState> = {};
  for (const def of SLOT_DEFS) {
    slots[def.id] = def.optional
      ? { course: null, term: def.defaultTerm, hidden: true }
      : { course: null, term: def.defaultTerm };
  }
  return { ...state, slots, extras: [], bank: [] };
}

export type PlanAction =
  | { type: "setInputs"; patch: Partial<PlanInputs> }
  | { type: "fillSlot"; slotId: string; code: string }
  | { type: "clearSlot"; slotId: string }
  | { type: "hideSlot"; slotId: string }
  | { type: "unhideAllSlots" }
  | { type: "placeRequirementBox"; requirementId: string; term: string; preferredSlotId?: string }
  | { type: "moveSlot"; slotId: string; term: string }
  | { type: "addExtra"; code: string; term: string }
  | { type: "moveExtra"; id: string; term: string }
  | { type: "removeExtra"; id: string }
  | { type: "addToBank"; code: string }
  | { type: "removeFromBank"; code: string }
  | { type: "bankSlot"; slotId: string }
  | { type: "bankExtra"; id: string }
  | { type: "deleteFutureCourses" }
  | { type: "removeTakenFromPlan"; codes: string[] }
  | { type: "resetPlan"; inputs?: Partial<PlanInputs> }
  | { type: "loadState"; state: PlanState };

function nextExtraId(extras: ExtraCourse[]): string {
  let max = 0;
  for (const e of extras) {
    const m = /^x(\d+)$/.exec(e.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `x${max + 1}`;
}

function normalizeCourseCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, " ");
}

function addBankCode(bank: string[], rawCode: string): string[] {
  const code = normalizeCourseCode(rawCode);
  if (!code || bank.includes(code)) return bank;
  return [...bank, code];
}

function sanitizeInputs(inputs: PlanInputs): PlanInputs {
  const expectedFinal = isTermId(inputs.expectedFinal) ? inputs.expectedFinal : DEFAULT_INPUTS.expectedFinal;
  const n = Number.isFinite(inputs.maxCredits) ? Math.round(inputs.maxCredits) : DEFAULT_INPUTS.maxCredits;
  const maxCredits = Math.min(30, Math.max(1, n));
  return { expectedFinal, maxCredits, includeSummer: Boolean(inputs.includeSummer) };
}

/**
 * Fill a slot with a course. For the two senior-design slots, EE 4951
 * replaces both EE 4899 and EE 4999 (hiding the other box), and switching
 * back to a two-course sequence restores the other box.
 */
function fillSlot(state: PlanState, slotId: string, rawCode: string): PlanState {
  const def = SLOT_BY_ID[slotId];
  const current = state.slots[slotId];
  if (!def || !current) return state;
  const code = rawCode.trim().toUpperCase().replace(/\s+/g, " ");
  if (!code) return state;
  const slots: Record<string, SlotState> = {
    ...state.slots,
    [slotId]: { course: code, term: current.term },
  };
  if (def.group === "srdes") {
    for (const other of SLOT_DEFS) {
      if (other.group !== "srdes" || other.id === slotId) continue;
      const os = slots[other.id];
      if (!os) continue;
      if (code === "EE 4951") {
        if (os.course === "EE 4899" || os.course === "EE 4999" || os.course === "EE 4951") {
          slots[other.id] = { course: null, term: os.term, hidden: true };
        } else if (os.course === null) {
          slots[other.id] = { course: null, term: os.term, hidden: true };
        }
      } else {
        if (os.course === "EE 4951") {
          slots[other.id] = { course: null, term: other.defaultTerm };
        } else if (os.hidden && os.course === null) {
          slots[other.id] = { course: null, term: os.term };
        }
      }
    }
  }
  return { ...state, slots };
}

export function planReducer(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case "setInputs":
      return { ...state, inputs: sanitizeInputs({ ...state.inputs, ...action.patch }) };

    case "fillSlot":
      return fillSlot(state, action.slotId, action.code);

    case "clearSlot": {
      const slot = state.slots[action.slotId];
      if (!slot) return state;
      return {
        ...state,
        slots: { ...state.slots, [action.slotId]: { course: null, term: slot.term } },
      };
    }

    case "hideSlot": {
      const slot = state.slots[action.slotId];
      if (!slot || slot.course !== null) return state;
      return {
        ...state,
        slots: {
          ...state.slots,
          [action.slotId]: {
            course: null,
            term: slot.term,
            hidden: true,
            ...(slot.origin ? { origin: slot.origin } : {}),
          },
        },
      };
    }

    case "unhideAllSlots": {
      const slots: Record<string, SlotState> = { ...state.slots };
      for (const def of SLOT_DEFS) {
        const st = slots[def.id] ?? { course: null, term: def.defaultTerm };
        if (!st.hidden) continue;
        // Optional boxes (requirements with no template slot) only restore if
        // the student placed them at least once.
        if (def.optional && st.origin !== "picked") continue;
        slots[def.id] = {
          course: st.course,
          term: st.term,
          ...(st.origin ? { origin: st.origin } : {}),
        };
      }
      return { ...state, slots };
    }

    case "placeRequirementBox": {
      if (!isTermId(action.term) || termIndex(action.term) < termIndex(FIRST_PLAN_TERM)) return state;
      const defs = SLOT_DEFS.filter((def) => def.requirementId === action.requirementId);
      if (defs.length === 0) return state;
      const hiddenDefs = defs.filter((def) => {
        const st = state.slots[def.id];
        return Boolean(st && st.course === null && st.hidden);
      });
      const hiddenDef =
        (action.preferredSlotId ? hiddenDefs.find((def) => def.id === action.preferredSlotId) : undefined) ??
        hiddenDefs[0];
      if (hiddenDef) {
        return {
          ...state,
          slots: {
            ...state.slots,
            [hiddenDef.id]: { course: null, term: action.term, origin: "picked" },
          },
        };
      }
      const openDef = defs.find((def) => {
        const st = state.slots[def.id];
        return Boolean(st && st.course === null && !st.hidden);
      });
      if (!openDef) return state;
      const current = state.slots[openDef.id];
      if (current.term === action.term) return state;
      return {
        ...state,
        slots: { ...state.slots, [openDef.id]: { ...current, term: action.term } },
      };
    }

    case "moveSlot": {
      const slot = state.slots[action.slotId];
      if (!slot || !isTermId(action.term)) return state;
      if (termIndex(action.term) < termIndex(FIRST_PLAN_TERM)) return state;
      if (slot.term === action.term) return state;
      return {
        ...state,
        slots: { ...state.slots, [action.slotId]: { ...slot, term: action.term } },
      };
    }

    case "addExtra": {
      const code = action.code.trim().toUpperCase().replace(/\s+/g, " ");
      if (!code || !isTermId(action.term)) return state;
      if (termIndex(action.term) < termIndex(FIRST_PLAN_TERM)) return state;
      const extra: ExtraCourse = { id: nextExtraId(state.extras), code, term: action.term };
      return { ...state, extras: [...state.extras, extra] };
    }

    case "moveExtra": {
      if (!isTermId(action.term) || termIndex(action.term) < termIndex(FIRST_PLAN_TERM)) return state;
      if (!state.extras.some((e) => e.id === action.id)) return state;
      return {
        ...state,
        extras: state.extras.map((e) => (e.id === action.id ? { ...e, term: action.term } : e)),
      };
    }

    case "removeExtra":
      return { ...state, extras: state.extras.filter((e) => e.id !== action.id) };

    case "addToBank": {
      const bank = addBankCode(state.bank, action.code);
      return bank === state.bank ? state : { ...state, bank };
    }

    case "removeFromBank": {
      const code = normalizeCourseCode(action.code);
      if (!state.bank.includes(code)) return state;
      return { ...state, bank: state.bank.filter((c) => c !== code) };
    }

    case "bankSlot": {
      const slot = state.slots[action.slotId];
      if (!slot || !slot.course) return state;
      return {
        ...state,
        slots: { ...state.slots, [action.slotId]: { course: null, term: slot.term } },
        bank: addBankCode(state.bank, slot.course),
      };
    }

    case "bankExtra": {
      const extra = state.extras.find((e) => e.id === action.id);
      if (!extra) return state;
      return {
        ...state,
        extras: state.extras.filter((e) => e.id !== action.id),
        bank: addBankCode(state.bank, extra.code),
      };
    }

    case "deleteFutureCourses": {
      // Remove every scheduled future class and additional course, and hide
      // every empty requirement box so the chart is clear. Locked history
      // cards, inputs, terms and the class bank stay.
      let changed = false;
      const slots: Record<string, SlotState> = { ...state.slots };
      for (const [id, slot] of Object.entries(slots)) {
        if (slot.course !== null) {
          slots[id] = { ...slot, course: null, hidden: true, autoHidden: true };
          changed = true;
        } else if (!slot.hidden) {
          slots[id] = { ...slot, hidden: true, autoHidden: true };
          changed = true;
        }
      }
      if (state.extras.length > 0) changed = true;
      return changed ? { ...state, slots, extras: [] } : state;
    }

    case "removeTakenFromPlan": {
      // After loading a newer audit, drop planned copies of courses that are
      // now taken/in progress: the taken card is locked and covers them.
      const codes = new Set(action.codes);
      let changed = false;
      const slots: Record<string, SlotState> = { ...state.slots };
      for (const [id, slot] of Object.entries(slots)) {
        if (slot.course && codes.has(slot.course)) {
          slots[id] = { course: null, term: slot.term, hidden: true };
          changed = true;
        }
      }
      const extras = state.extras.filter((e) => !codes.has(e.code));
      if (extras.length !== state.extras.length) changed = true;
      const bank = state.bank.filter((code) => !codes.has(code));
      if (bank.length !== state.bank.length) changed = true;
      return changed ? { ...state, slots, extras, bank } : state;
    }

    case "resetPlan":
      return {
        ...state,
        inputs: action.inputs ? sanitizeInputs({ ...state.inputs, ...action.inputs }) : state.inputs,
        slots: defaultSlotState(),
        extras: defaultExtraCourses(),
        bank: [],
      };

    case "loadState":
      return action.state;

    default:
      return state;
  }
}

/** Count of scheduled future classes (requirement slots + additional courses). */
export function scheduledFutureCount(state: PlanState): number {
  let count = state.extras.length;
  for (const slot of Object.values(state.slots)) {
    if (slot.course !== null) count += 1;
  }
  return count;
}

/** All terms that a course can be moved to, accounting for summer classes. */
export function editableTerms(state: PlanState, occupiedSummers: Set<string>, endTerm: string): string[] {
  const out: string[] = [];
  let cur = FIRST_PLAN_TERM;
  const limit = termIndex(endTerm);
  let guard = 0;
  while (termIndex(cur) <= limit && guard < 80) {
    const season = cur.slice(0, 2);
    if (season !== "SU" || state.inputs.includeSummer || occupiedSummers.has(cur)) {
      out.push(cur);
    }
    cur = addTerms(cur, 1);
    guard += 1;
  }
  return out;
}

/** Options for the "Expected final semester" select; keeps a saved value selectable. */
export function expectedFinalChoices(state: PlanState): string[] {
  const list = [...EXPECTED_FINAL_OPTIONS];
  if (!list.includes(state.inputs.expectedFinal)) list.push(state.inputs.expectedFinal);
  return list;
}
