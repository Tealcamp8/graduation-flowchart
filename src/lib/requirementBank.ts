import { AUDIT, SLOT_DEFS, courseInfo, courseRequirementTags, creditsOf, slotAllowedCodes } from "./curriculum";
import { requirementAllowedCodes } from "./bank";
import {
  coursePriorityScore,
  isRequiredPrereq,
  requirementCoverageCount,
} from "./priorities";
import type { PlanState, Section } from "./types";
import type { PlanEvaluation } from "./validate";

export interface RequirementBankOption {
  code: string;
  title: string;
  credits: number | null;
  offered: string;
  known: boolean;
  otherLabels: string[];
  requiredPrereq: boolean;
  requirementCount: number;
  priority: number;
}

export interface RequirementBankSlot {
  id: string;
  boxLabel: string;
  term: string;
}

export interface RequirementBankCard {
  requirementId: string;
  section: Section;
  label: string;
  description: string;
  statusText: string;
  satisfied: boolean;
  openSlots: RequirementBankSlot[];
  options: RequirementBankOption[];
}

/**
 * The requirements bank is derived from live requirement results and open
 * choice boxes. Every unmet requirement (or requirement with an empty visible
 * box) gets a card with draggable course choices from its allowed list.
 */
export function buildRequirementBank(state: PlanState, evaluation: PlanEvaluation): RequirementBankCard[] {
  const taken = new Set(AUDIT.taken.map((t) => t.code));
  const cards: RequirementBankCard[] = [];

  for (const result of evaluation.requirements) {
    const def = result.def;
    const openSlots = SLOT_DEFS.filter((slot) => {
      if (slot.requirementId !== def.id) return false;
      const st = state.slots[slot.id];
      return Boolean(st && !st.hidden && st.course === null);
    });
    if (result.satisfied && openSlots.length === 0) continue;

    const allowed: string[] = [];
    const seen = new Set<string>();
    const addAllowed = (code: string) => {
      if (seen.has(code)) return;
      seen.add(code);
      allowed.push(code);
    };
    if (openSlots.length > 0) {
      for (const slot of openSlots) {
        for (const code of slotAllowedCodes(slot)) addAllowed(code);
      }
    } else {
      for (const code of requirementAllowedCodes(def)) addAllowed(code);
    }

    const unmetLabels = new Set(evaluation.unmet.map((r) => r.def.label));
    const options = allowed
      .filter(
        (code) =>
          !taken.has(code) &&
          !evaluation.placed.byCode.has(code) &&
          !state.bank.includes(code),
      )
      .map((code) => {
        const info = courseInfo(code);
        const otherLabels = courseRequirementTags(code).filter(
          (label) => label !== def.label && unmetLabels.has(label),
        );
        return {
          code,
          title: info.title,
          credits: info.credits,
          offered: info.offered,
          known: info.known,
          otherLabels,
          requiredPrereq: isRequiredPrereq(code),
          requirementCount: requirementCoverageCount(code),
          priority: coursePriorityScore(code, 1 + otherLabels.length),
        };
      })
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          b.otherLabels.length - a.otherLabels.length ||
          b.requirementCount - a.requirementCount ||
          Number(b.known) - Number(a.known) ||
          creditsOf(b.code) - creditsOf(a.code) ||
          a.code.localeCompare(b.code),
      );

    cards.push({
      requirementId: def.id,
      section: def.section,
      label: def.label,
      description: def.description,
      statusText: result.statusText,
      satisfied: result.satisfied,
      openSlots: openSlots.map((slot) => ({
        id: slot.id,
        boxLabel: slot.boxLabel,
        term: state.slots[slot.id]?.term ?? slot.defaultTerm,
      })),
      options,
    });
  }

  return cards;
}
