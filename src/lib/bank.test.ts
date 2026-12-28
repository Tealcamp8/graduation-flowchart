import { describe, expect, test } from "bun:test";
import {
  autoPlaceBank,
  bankSuggestions,
  placeBankCourse,
  requirementLabelsFor,
  smartFillRequirements,
  unscheduleExtraToBank,
  unscheduleSlotToBank,
} from "./bank";
import { buildPlaced } from "./coverage";
import { AUDIT, SLOT_BY_ID } from "./curriculum";
import { createDefaultState, planReducer, scheduledFutureCount } from "./state";
import type { PlanAction } from "./state";
import { evaluatePlan } from "./validate";

function apply(...actions: PlanAction[]) {
  return actions.reduce(planReducer, createDefaultState());
}

describe("future class bank", () => {
  test("bank actions move slots and extras out of terms and keep bank codes unique", () => {
    const state = apply(
      { type: "bankSlot", slotId: "core1-ee2111" },
      { type: "addExtra", code: "CS 2531", term: "F2028" },
      { type: "bankExtra", id: "x1" },
      { type: "addToBank", code: "ee 2111" },
    );
    expect(state.slots["core1-ee2111"].course).toBeNull();
    expect(state.extras).toEqual([]);
    expect(state.bank).toEqual(["EE 2111", "CS 2531"]);

    const removed = planReducer(state, { type: "removeFromBank", code: "cs 2531" });
    expect(removed.bank).toEqual(["EE 2111"]);
    expect(planReducer(state, { type: "addToBank", code: "EE 2111" }).bank).toEqual(state.bank);
  });

  test("unschedule helpers put a slot or extra into the bank", () => {
    const slotBanked = unscheduleSlotToBank(createDefaultState(), "ethics");
    expect(slotBanked.slots.ethics.course).toBeNull();
    expect(slotBanked.bank).toContain("PHIL 3242");

    const withExtra = apply({ type: "addExtra", code: "CS 2531", term: "SP2029" });
    const extraBanked = unscheduleExtraToBank(withExtra, "x1");
    expect(extraBanked.extras).toEqual([]);
    expect(extraBanked.bank).toEqual(["CS 2531"]);
  });

  test("placing a bank class fills an open requirement box, or becomes an extra", () => {
    let state = apply({ type: "bankSlot", slotId: "core1-ee2111" });
    const filled = placeBankCourse(state, "EE 2111", "SP2028");
    expect(filled.placed).toBe(true);
    expect(filled.kind).toBe("slot");
    expect(filled.slotLabel).toBe("Engineering Core I");
    expect(filled.term).toBe("SP2028");
    expect(filled.state.bank).toEqual([]);
    expect(evaluatePlan(filled.state).feasible).toBe(true);

    state = apply({ type: "setInputs", patch: { maxCredits: 30 } });
    const extra = placeBankCourse(state, "CS 2531", "F2028");
    expect(extra.placed).toBe(true);
    expect(extra.kind).toBe("extra");
    expect(extra.state.bank).toEqual([]);
    expect(extra.state.extras.some((e) => e.code === "CS 2531" && e.term === "F2028")).toBe(true);

    const takenCode = AUDIT.taken[0].code;
    expect(placeBankCourse(state, takenCode, "F2028").placed).toBe(false);
    expect(placeBankCourse(state, "EE 2006", "F2028").reason).toBe("Already in the plan.");
    expect(placeBankCourse(state, "CS 2531", "SP2020").placed).toBe(false);
  });

  test("auto-place fills an open box and restores the feasible plan", () => {
    const state = apply({ type: "bankSlot", slotId: "core1-ee2111" });
    const result = autoPlaceBank(state, ["EE 2111"]);
    expect(result.placements).toEqual([
      { code: "EE 2111", term: "SP2028", slotLabel: "Engineering Core I", kind: "slot" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.state.bank).toEqual([]);
    expect(evaluatePlan(result.state).feasible).toBe(true);
  });

  test("auto-place puts prerequisites first and respects the credit cap", () => {
    const state = apply(
      { type: "setInputs", patch: { maxCredits: 19 } },
      { type: "bankSlot", slotId: "core1-ee2111" },
      { type: "addToBank", code: "EE 3151" },
    );
    const result = autoPlaceBank(state, ["EE 3151", "EE 2111"]);
    expect(result.placements).toEqual([
      { code: "EE 2111", term: "SP2028", slotLabel: "Engineering Core I", kind: "slot" },
      { code: "EE 3151", term: "F2028", slotLabel: null, kind: "extra" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(evaluatePlan(result.state).errors).toEqual([]);

    const full = apply({ type: "addToBank", code: "EE 3151" });
    const fullResult = autoPlaceBank(full, ["EE 3151"]);
    expect(fullResult.placements).toEqual([]);
    expect(fullResult.skipped).toEqual([
      { code: "EE 3151", reason: "No room before Fall 2030 at 15 credits per term." },
    ]);
    expect(fullResult.state.bank).toEqual(["EE 3151"]);

    const earlyTarget = apply(
      { type: "setInputs", patch: { expectedFinal: "SP2028" } },
      { type: "addToBank", code: "EE 3151" },
    );
    expect(autoPlaceBank(earlyTarget, ["EE 3151"]).skipped[0].reason).toBe(
      "Prerequisite or credit minimum is not met before Spring 2028.",
    );
  });

  test("auto-place honors offering terms and the summer setting", () => {
    let state = apply(
      { type: "setInputs", patch: { maxCredits: 30 } },
      { type: "addToBank", code: "AAAS 1104" },
      { type: "addToBank", code: "AAAS 1103" },
    );
    const offered = autoPlaceBank(state, ["AAAS 1104", "AAAS 1103"]);
    expect(offered.placements).toEqual([
      { code: "AAAS 1104", term: "F2027", slotLabel: null, kind: "extra" },
      { code: "AAAS 1103", term: "SP2028", slotLabel: null, kind: "extra" },
    ]);
    expect(offered.skipped).toEqual([]);

    state = apply(
      { type: "setInputs", patch: { maxCredits: 30 } },
      { type: "addToBank", code: "ART 1001" },
    );
    const summerOff = autoPlaceBank(state, ["ART 1001"]);
    expect(summerOff.placements).toEqual([]);
    expect(summerOff.skipped).toEqual([
      { code: "ART 1001", reason: "Only runs in summer, but summer classes are off." },
    ]);

    const summerOn = planReducer(state, { type: "setInputs", patch: { includeSummer: true } });
    const summerResult = autoPlaceBank(summerOn, ["ART 1001"]);
    expect(summerResult.placements).toEqual([
      { code: "ART 1001", term: "SU2028", slotLabel: null, kind: "extra" },
    ]);
    expect(summerResult.skipped).toEqual([]);
  });

  test("requirement labels follow a course, including double-duty requirements", () => {
    const cleared = apply({ type: "clearSlot", slotId: "ethics" });
    const labels = requirementLabelsFor(cleared, "PHIL 3242");
    expect(labels).toContain(SLOT_BY_ID.ethics.boxLabel);
    expect(labels).toContain("Humanities");
    expect(requirementLabelsFor(cleared, "ZZZ 9999")).toEqual([]);
  });

  test("smart fill places valid classes in open boxes and keeps double-duty coverage", () => {
    const state = apply(
      { type: "clearSlot", slotId: "core1-ee2111" },
      { type: "clearSlot", slotId: "ethics" },
    );
    const result = smartFillRequirements(state);
    expect(result.mode).toBe("smart");
    expect(result.placements).toEqual([
      { code: "EE 2111", term: "SP2028", slotLabel: "Engineering Core I", kind: "slot" },
      { code: "PHIL 3242", term: "F2030", slotLabel: "Ethics", kind: "slot" },
    ]);
    expect(result.skipped).toEqual([]);
    expect(result.unfilledRequirements).toEqual([]);
    expect(evaluatePlan(result.state).feasible).toBe(true);
  });

  test("smart fill follows the credit cap and uses summer terms when allowed", () => {
    const base = apply(
      { type: "setInputs", patch: { maxCredits: 12 } },
      { type: "clearSlot", slotId: "writ1120" },
    );
    const summerOff = smartFillRequirements(base);
    expect(summerOff.placements).toEqual([]);
    expect(summerOff.unfilledRequirements).toEqual([
      {
        slotLabel: "Writing & Information Literacy",
        reason: "No room before Fall 2030 at 12 credits per term.",
      },
    ]);

    const summerOn = smartFillRequirements(
      planReducer(base, { type: "setInputs", patch: { includeSummer: true } }),
    );
    expect(summerOn.placements).toEqual([
      { code: "WRIT 1120", term: "SU2028", slotLabel: "Writing & Information Literacy", kind: "slot" },
    ]);
    expect(summerOn.unfilledRequirements).toEqual([]);
  });

  test("smart fill places selected bank classes first and fills hidden credit gaps with extras", () => {
    const selected = apply(
      { type: "setInputs", patch: { maxCredits: 30 } },
      { type: "clearSlot", slotId: "ethics" },
      { type: "addToBank", code: "CS 2531" },
    );
    const selectedResult = smartFillRequirements(selected, ["CS 2531"]);
    expect(selectedResult.placements[0]).toEqual({
      code: "CS 2531",
      term: "F2027",
      slotLabel: null,
      kind: "extra",
    });
    expect(selectedResult.placements).toHaveLength(2);
    expect(selectedResult.skipped).toEqual([]);
    expect(selectedResult.state.bank).toEqual([]);
    expect(evaluatePlan(selectedResult.state).feasible).toBe(true);

    const hidden = apply(
      { type: "clearSlot", slotId: "ethics" },
      { type: "hideSlot", slotId: "ethics" },
    );
    const hiddenResult = smartFillRequirements(hidden);
    expect(hiddenResult.placements).toEqual([
      { code: "PHIL 3242", term: "F2030", slotLabel: "Humanities", kind: "extra" },
    ]);
    expect(hiddenResult.unfilledRequirements).toEqual([]);
    expect(evaluatePlan(hiddenResult.state).feasible).toBe(true);
  });

  test("delete future classes clears scheduled slots and extras but keeps bank, inputs and taken history", () => {
    const state = apply(
      { type: "setInputs", patch: { maxCredits: 18, includeSummer: true } },
      { type: "addExtra", code: "CS 2531", term: "F2028" },
      { type: "addToBank", code: "EE 3151" },
      { type: "clearSlot", slotId: "le-oral" },
      { type: "hideSlot", slotId: "le-oral" },
    );
    expect(scheduledFutureCount(state)).toBeGreaterThan(0);
    const cleared = planReducer(state, { type: "deleteFutureCourses" });
    expect(scheduledFutureCount(cleared)).toBe(0);
    expect(cleared.extras).toEqual([]);
    expect(Object.values(cleared.slots).every((slot) => slot.course === null)).toBe(true);
    expect(cleared.bank).toEqual(["EE 3151"]);
    expect(cleared.inputs.maxCredits).toBe(18);
    expect(cleared.inputs.includeSummer).toBe(true);
    expect(cleared.slots["le-oral"].hidden).toBe(true);
    expect(planReducer(cleared, { type: "deleteFutureCourses" })).toBe(cleared);
  });

  test("smart fill after deleting future classes rebuilds a feasible plan from the requirements", () => {
    const state = apply({ type: "deleteFutureCourses" });
    const result = smartFillRequirements(state);
    expect(result.placements.length).toBeGreaterThan(0);
    expect(result.unfilledRequirements).toEqual([]);
    expect(result.skipped).toEqual([]);
    const evaluation = evaluatePlan(result.state);
    expect(evaluation.feasible).toBe(true);
    expect(evaluation.openBoxes).toBe(0);
    expect(evaluation.unmet).toEqual([]);
  });

  test("smart fill can target one requirement from the requirement checklist", () => {
    const cleared = apply({ type: "deleteFutureCourses" });
    const ethics = smartFillRequirements(cleared, [], ["ethics"]);
    expect(ethics.placements).toEqual([
      { code: "PHIL 3242", term: "F2030", slotLabel: "Ethics", kind: "slot" },
    ]);
    expect(ethics.unfilledRequirements).toEqual([]);
    expect(evaluatePlan(ethics.state).requirements.find((r) => r.def.id === "ethics")?.satisfied).toBe(true);
    expect(evaluatePlan(ethics.state).openBoxes).toBe(30);

    const unmetTotal = smartFillRequirements(cleared, [], ["humanities"]);
    expect(unmetTotal.placements).toHaveLength(1);
    expect(unmetTotal.unfilledRequirements).toEqual([]);
    expect(
      evaluatePlan(unmetTotal.state).requirements.find((r) => r.def.id === "humanities")?.satisfied,
    ).toBe(true);

    const kd = smartFillRequirements(cleared, [], ["kdTotal"]);
    expect(kd.placements.length).toBeGreaterThan(0);
    expect(kd.unfilledRequirements).toEqual([]);
    expect(evaluatePlan(kd.state).requirements.find((r) => r.def.id === "kdTotal")?.satisfied).toBe(true);
  });

  test("suggestions come from open boxes and skip taken, planned and banked courses", () => {
    const cleared = apply({ type: "clearSlot", slotId: "ethics" });
    const suggestions = bankSuggestions(cleared, buildPlaced(cleared));
    expect(suggestions.map((s) => s.code)).toEqual(["CS 3111", "PHIL 3222", "PHIL 3242", "PHIL 3325"]);
    expect(suggestions.every((s) => s.slotLabels.includes(SLOT_BY_ID.ethics.boxLabel))).toBe(true);

    const banked = planReducer(cleared, { type: "addToBank", code: "PHIL 3222" });
    expect(bankSuggestions(banked, buildPlaced(banked)).map((s) => s.code)).toEqual([
      "CS 3111",
      "PHIL 3242",
      "PHIL 3325",
    ]);
  });
});
