import { describe, expect, test } from "bun:test";
import { rearrangePlan } from "./bank";
import { COMPACT_TERM_LOAD_CAP, evaluatePlanQuality, planQualityScore } from "./quality";
import { createDefaultState, planReducer } from "./state";
import { evaluatePlan } from "./validate";

describe("shared plan quality score", () => {
  test("a feasible default plan beats a plan with an unmet requirement and open box", () => {
    const base = createDefaultState();
    const baseQuality = evaluatePlanQuality(base);
    expect(baseQuality.unmetCount).toBe(0);
    expect(baseQuality.errorCount).toBe(0);
    expect(baseQuality.openBoxCount).toBe(0);

    const missing = planReducer(base, { type: "clearSlot", slotId: "ethics" });
    const missingQuality = evaluatePlanQuality(missing);
    expect(missingQuality.unmetCount).toBeGreaterThan(0);
    expect(missingQuality.openBoxCount).toBe(1);
    expect(missingQuality.unmetPenalty).toBeGreaterThanOrEqual(1_000_000);
    expect(missingQuality.total).toBeGreaterThan(baseQuality.total);
  });

  test("error penalty grows with the size of a credit overload", () => {
    const base = createDefaultState();
    const slight = planReducer(base, { type: "setInputs", patch: { maxCredits: 14 } });
    const heavy = planReducer(base, { type: "setInputs", patch: { maxCredits: 12 } });
    const slightQuality = evaluatePlanQuality(slight);
    const heavyQuality = evaluatePlanQuality(heavy);
    expect(slightQuality.errorCount).toBeGreaterThan(0);
    expect(heavyQuality.errorCount).toBe(slightQuality.errorCount);
    expect(heavyQuality.errorPenalty).toBeGreaterThan(slightQuality.errorPenalty);
  });

  test("term balance and extra credits affect the score without breaking feasibility", () => {
    const base = planReducer(createDefaultState(), { type: "setInputs", patch: { maxCredits: 30 } });
    const unbalanced = planReducer(base, { type: "moveSlot", slotId: "ethics", term: "F2029" });
    const baseQuality = evaluatePlanQuality(base);
    const unbalancedQuality = evaluatePlanQuality(unbalanced);
    expect(evaluatePlan(base).errors).toEqual([]);
    expect(evaluatePlan(unbalanced).errors).toEqual([]);
    expect(unbalancedQuality.balancePenalty).toBeGreaterThan(baseQuality.balancePenalty);

    const withExtra = planReducer(base, { type: "addExtra", code: "CS 2531", term: "F2028" });
    expect(evaluatePlanQuality(withExtra).extraPenalty).toBeGreaterThan(0);
  });

  test("rearrange lowers the shared score and keeps packing near a comfortable load", () => {
    const overloaded = createDefaultState();
    let plan = planReducer(overloaded, { type: "setInputs", patch: { maxCredits: 16 } });
    plan = planReducer(plan, { type: "clearSlot", slotId: "ethics" });
    plan = planReducer(plan, { type: "addExtra", code: "CS 2531", term: "F2027" });
    const before = planQualityScore(plan);
    const result = rearrangePlan(plan);
    expect(planQualityScore(result.state)).toBeLessThan(before);
    expect(evaluatePlan(result.state).errors).toEqual([]);

    const wide = planReducer(overloaded, { type: "setInputs", patch: { maxCredits: 30 } });
    const compacted = rearrangePlan(wide);
    const evaluation = evaluatePlan(compacted.state);
    expect(evaluation.feasible).toBe(true);
    expect(evaluation.lastPlannedTerm).not.toBe("F2030");
    for (const credits of Object.values(evaluation.plannedCreditsByTerm)) {
      expect(credits).toBeLessThanOrEqual(COMPACT_TERM_LOAD_CAP);
    }
  });
});
