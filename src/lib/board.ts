import {
  BOARD_END_FLOOR,
  HISTORY_LABELS,
  HISTORY_TERM_COLUMNS,
  SLOT_DEFS,
  TRANSFER_COLUMN,
} from "./curriculum";
import type { SlotDef } from "./curriculum";
import type { PlacedIndex } from "./coverage";
import { editableTerms } from "./state";
import { parseTerm, termIndex, termLabel } from "./terms";
import type { PlanState } from "./types";

export interface BoardColumn {
  id: string;
  title: string;
  subtitle: string;
  kind: "transfer" | "history" | "current" | "future";
  term: string | null;
  editable: boolean;
  summer: boolean;
  isTarget: boolean;
  afterTarget: boolean;
  /** Template slots whose current term is this column. */
  slots: SlotDef[];
}

/** End term for the editable part of the board. */
export function boardEndTerm(state: PlanState, placed: PlacedIndex): string {
  let endIdx = Math.max(termIndex(BOARD_END_FLOOR), termIndex(state.inputs.expectedFinal));
  let endTerm = termIndex(BOARD_END_FLOOR) >= termIndex(state.inputs.expectedFinal)
    ? BOARD_END_FLOOR
    : state.inputs.expectedFinal;
  for (const p of placed.planned) {
    if (p.termIdx > endIdx) {
      endIdx = p.termIdx;
      endTerm = p.term;
    }
  }
  return endTerm;
}

export function buildBoardColumns(state: PlanState, placed: PlacedIndex): BoardColumn[] {
  const columns: BoardColumn[] = [];

  // ---- Locked history columns -------------------------------------------
  columns.push({
    id: TRANSFER_COLUMN,
    title: HISTORY_LABELS[TRANSFER_COLUMN],
    subtitle: "AP & transfer credit",
    kind: "transfer",
    term: null,
    editable: false,
    summer: false,
    isTarget: false,
    afterTarget: false,
    slots: [],
  });
  for (const term of HISTORY_TERM_COLUMNS) {
    const isCurrent = term === "SP2027";
    columns.push({
      id: term,
      title: HISTORY_LABELS[term] ?? termLabel(term),
      subtitle: isCurrent ? "In progress" : "Completed",
      kind: isCurrent ? "current" : "history",
      term,
      editable: false,
      summer: false,
      isTarget: false,
      afterTarget: false,
      slots: [],
    });
  }

  // ---- Future, editable columns -----------------------------------------
  const endTerm = boardEndTerm(state, placed);
  const occupiedSummers = new Set(
    placed.planned.filter((p) => parseTerm(p.term).season === "SU").map((p) => p.term),
  );
  const terms = editableTerms(state, occupiedSummers, endTerm);
  const targetIdx = termIndex(state.inputs.expectedFinal);

  let nonSummerOrdinal = 0;
  terms.forEach((term) => {
    const info = parseTerm(term);
    const isSummer = info.season === "SU";
    if (!isSummer) nonSummerOrdinal += 1;
    const columnSlots = SLOT_DEFS.filter((def) => {
      const st = state.slots[def.id];
      return Boolean(st && !st.hidden && st.term === term);
    }).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    columns.push({
      id: term,
      title: termLabel(term),
      subtitle: isSummer ? "Summer term" : `Term ${nonSummerOrdinal}`,
      kind: "future",
      term,
      editable: true,
      summer: isSummer,
      isTarget: term === state.inputs.expectedFinal,
      afterTarget: termIndex(term) > targetIdx,
      slots: columnSlots,
    });
  });

  return columns;
}

export function hiddenSlotCount(state: PlanState): number {
  return SLOT_DEFS.filter((def) => {
    const st = state.slots[def.id];
    if (!st?.hidden) return false;
    return !def.optional || st.origin === "picked";
  }).length;
}
