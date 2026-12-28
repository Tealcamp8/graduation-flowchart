import { beforeEach, describe, expect, test } from "bun:test";
import { restoreBundledAudit } from "./auditStore";
import { buildBoardColumns } from "./board";
import { AUDIT, SLOT_DEFS } from "./curriculum";
import { computeTermDragInfos, dragFillsLabels } from "./dragTargets";
import type { TermDragInfo } from "./dragTargets";
import { buildRequirementBank } from "./requirementBank";
import type { RequirementBankCard } from "./requirementBank";
import { createDefaultState, planReducer } from "./state";
import type { PlanState } from "./types";
import { evaluatePlan } from "./validate";

beforeEach(() => {
  restoreBundledAudit();
});

function clearedState(): PlanState {
  const base = createDefaultState();
  return planReducer(planReducer(base, { type: "unhideAllSlots" }), { type: "deleteFutureCourses" });
}

function editableTerms(state: PlanState, evaluation: ReturnType<typeof evaluatePlan>): string[] {
  return buildBoardColumns(state, evaluation.placed)
    .filter((column) => column.editable)
    .map((column) => column.id);
}

/** Find a requirement-bank option and a term where it can be placed right now. */
function findEligibleBankCourse(
  state: PlanState,
  evaluation: ReturnType<typeof evaluatePlan>,
  terms: string[],
): { card: RequirementBankCard; code: string; term: string; infos: Map<string, TermDragInfo> } | null {
  for (const card of buildRequirementBank(state, evaluation)) {
    for (const option of card.options) {
      const infos = computeTermDragInfos(state, evaluation, { kind: "bank", code: option.code }, terms);
      const term = [...infos.values()].find((info) => info.eligible)?.term;
      if (term) return { card, code: option.code, term, infos };
    }
  }
  return null;
}

describe("requirements bank derivation", () => {
  test("builds cards from open boxes with unused draggable options", () => {
    const state = clearedState();
    const evaluation = evaluatePlan(state);
    const cards = buildRequirementBank(state, evaluation);
    expect(cards.length).toBeGreaterThan(0);

    const cardsWithOptions = cards.filter((card) => card.openSlots.length > 0 && card.options.length > 0);
    expect(cardsWithOptions.length).toBeGreaterThan(0);
    const taken = new Set(AUDIT.taken.map((t) => t.code));

    for (const card of cards) {
      for (const slot of card.openSlots) {
        expect(state.slots[slot.id]?.course).toBeNull();
        expect(state.slots[slot.id]?.hidden).toBeFalsy();
      }
      for (const option of card.options) {
        expect(taken.has(option.code)).toBe(false);
        expect(evaluation.placed.byCode.has(option.code)).toBe(false);
        expect(state.bank.includes(option.code)).toBe(false);
      }
    }

    const card = cardsWithOptions[0];
    expect(card.label.length).toBeGreaterThan(0);
    expect(card.openSlots[0].boxLabel).toBeTruthy();
  });

  test("respects saved bank exclusions and excludes planned courses", () => {
    const state = clearedState();
    const before = buildRequirementBank(state, evaluatePlan(state));
    const card = before.find((c) => c.openSlots.length > 0 && c.options.length > 1)!;
    const code = card.options[0].code;
    const withSaved = planReducer(state, { type: "addToBank", code });
    const after = buildRequirementBank(withSaved, evaluatePlan(withSaved));
    expect(after.find((c) => c.requirementId === card.requirementId)?.options.some((o) => o.code === code)).toBe(false);

    const filled = planReducer(state, {
      type: "fillSlot",
      slotId: card.openSlots[0].id,
      code,
    });
    const filledCards = buildRequirementBank(filled, evaluatePlan(filled));
    const filledCard = filledCards.find((c) => c.requirementId === card.requirementId);
    // Filling the last open box may complete the requirement and remove its card.
    expect(filledCard?.options.some((o) => o.code === code) ?? false).toBe(false);
  });
});

describe("drag term eligibility", () => {
  test("bank course chips show eligible terms with credit math and requirement fill", () => {
    const state = clearedState();
    const evaluation = evaluatePlan(state);
    const terms = editableTerms(state, evaluation);
    const found = findEligibleBankCourse(state, evaluation, terms);
    expect(found).not.toBeNull();
    if (!found) return;
    const { card, code, infos } = found;

    const payload = {
      kind: "bank" as const,
      code,
      requirementId: card.requirementId,
      preferredSlotId: card.openSlots[0]?.id,
      requirementLabel: card.label,
    };
    const labeled = computeTermDragInfos(state, evaluation, payload, terms);
    expect(labeled.size).toBe(terms.length);
    const eligible = [...labeled.values()].filter((info) => info.eligible);
    expect(eligible.length).toBeGreaterThan(0);
    for (const info of eligible) {
      expect(info.creditsAfter).toBe(info.creditsBefore + info.courseCredits);
      expect(info.creditsAfter).toBeLessThanOrEqual(info.maxCredits);
      expect(info.fills).toBeTruthy();
    }
    expect(dragFillsLabels(state, payload)).toEqual([card.label]);
    expect(infos.get(found.term)?.eligible).toBe(true);
  });

  test("summer terms are blocked when summer classes are off", () => {
    const state = clearedState();
    const evaluation = evaluatePlan(state);
    const terms = editableTerms(state, evaluation);
    const found = findEligibleBankCourse(state, evaluation, terms);
    expect(found).not.toBeNull();
    if (!found) return;

    const infos = computeTermDragInfos(state, evaluation, { kind: "bank", code: found.code }, [
      found.term,
      "SU2028",
    ]);
    expect(infos.get(found.term)?.eligible).toBe(true);
    expect(infos.get("SU2028")?.eligible).toBe(false);
    expect(infos.get("SU2028")?.reason).toContain("Summer classes are off");
  });

  test("credit cap blocks a term and reports the arithmetic", () => {
    const base = clearedState();
    const baseEval = evaluatePlan(base);
    const terms = editableTerms(base, baseEval);
    const found = findEligibleBankCourse(base, baseEval, terms);
    expect(found).not.toBeNull();
    if (!found) return;

    const state = planReducer(base, { type: "setInputs", patch: { maxCredits: 1 } });
    const evaluation = evaluatePlan(state);
    const infos = computeTermDragInfos(state, evaluation, { kind: "bank", code: found.code }, [found.term]);
    const info = infos.get(found.term)!;
    expect(info.eligible).toBe(false);
    expect(info.reason).toContain("Over credit limit");
    expect(info.creditsAfter).toBe(info.creditsBefore + info.courseCredits);
    expect(info.creditsAfter).toBeGreaterThan(info.maxCredits);
  });

  test("offering terms block a bank course when it is not offered", () => {
    const state = clearedState();
    const evaluation = evaluatePlan(state);
    const cards = buildRequirementBank(state, evaluation);
    const terms = editableTerms(state, evaluation);
    let foundNotOffered = false;
    for (const card of cards) {
      for (const option of card.options) {
        const infos = computeTermDragInfos(state, evaluation, { kind: "bank", code: option.code }, terms);
        if ([...infos.values()].some((info) => info.reason === "Not offered in this term.")) {
          foundNotOffered = true;
          break;
        }
      }
      if (foundNotOffered) break;
    }
    expect(foundNotOffered).toBe(true);
  });

  test("moving a planned card marks its current term and simulates credit totals", () => {
    const state = createDefaultState();
    const evaluation = evaluatePlan(state);
    const slotDef = SLOT_DEFS.find((slot) => state.slots[slot.id]?.course !== null)!;
    const currentTerm = state.slots[slotDef.id].term;
    const terms = editableTerms(state, evaluation);
    const infos = computeTermDragInfos(state, evaluation, { kind: "slot", id: slotDef.id }, terms);
    expect(infos.size).toBe(terms.length);
    const current = infos.get(currentTerm)!;
    expect(current.current).toBe(true);
    expect(current.eligible).toBe(false);
    expect(current.reason).toBe("Current term");
    for (const info of infos.values()) {
      expect(info.creditsBefore).toBeGreaterThanOrEqual(0);
      expect(info.creditsAfter).toBe(info.creditsBefore + info.courseCredits);
    }
    expect(dragFillsLabels(state, { kind: "slot", id: slotDef.id })).toEqual([slotDef.boxLabel]);
  });
});
