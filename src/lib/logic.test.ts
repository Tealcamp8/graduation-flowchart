import { describe, expect, test } from "bun:test";
import { buildBoardColumns, hiddenSlotCount } from "./board";
import { AUDIT, REQUIREMENTS, SLOT_DEFS, courseInfo, slotAllowedCodes, SLOT_BY_ID } from "./curriculum";
import { buildPlaced } from "./coverage";
import { planReducer, createDefaultState, emptyRequirementPlan } from "./state";
import { evaluatePlan, offeringAllowsTerm } from "./validate";
import type { PlanAction } from "./state";

function apply(state: ReturnType<typeof createDefaultState>, ...actions: PlanAction[]) {
  return actions.reduce(planReducer, state);
}

describe("default 7-semester plan", () => {
  const state = createDefaultState();
  const evaluation = evaluatePlan(state);

  test("meets every requirement and is feasible", () => {
    expect(evaluation.unmet).toEqual([]);
    expect(evaluation.errors).toEqual([]);
    expect(evaluation.feasible).toBe(true);
    expect(evaluation.requirements.length).toBe(REQUIREMENTS.length);
    for (const r of evaluation.requirements) expect(r.satisfied).toBe(true);
  });

  test("places 105 credits, 15 in each future term", () => {
    expect(evaluation.plannedCredits).toBe(105);
    const expected: Record<string, number> = {
      F2027: 15,
      SP2028: 15,
      F2028: 15,
      SP2029: 15,
      F2029: 15,
      SP2030: 15,
      F2030: 15,
    };
    expect(evaluation.plannedCreditsByTerm).toEqual(expected);
    expect(evaluation.lastPlannedTerm).toBe("F2030");
  });

  test("counts APAS overlaps: ART 1900, PHIL 3242 and ECON 1022 do double duty", () => {
    const byId = Object.fromEntries(evaluation.requirements.map((r) => [r.def.id, r]));
    expect(byId.fineArts.matched).toContain("ART 1900");
    expect(byId.minorCore.matched).toEqual(["ART 1900", "ART 2600"]);
    expect(byId.humanities.matched).toContain("PHIL 3242");
    expect(byId.ethics.matched).toContain("PHIL 3242");
    expect(byId.socSci2.matched).toContain("ECON 1022");
    expect(byId.econ.matched).toEqual(["ECON 1022"]);
    expect(byId.eeElectives.satisfied).toBe(true);
    expect(byId.kdTotal.satisfied).toBe(true);
    expect(byId.minorUpper.satisfied).toBe(true);
  });

  test("builds prerequisite edges, including history courses", () => {
    expect(evaluation.edges.length).toBeGreaterThan(25);
    const pair = (from: string, to: string) =>
      evaluation.edges.find((e) => e.fromCode === from && e.toCode === to);
    expect(pair("EE 2006", "EE 2111")?.status).toBe("ok");
    expect(pair("EE 2006", "EE 2212")?.status).toBe("ok");
    expect(pair("PHYS 2015", "EE 2006")?.concurrent).toBe(true);
    expect(pair("MATH 3280", "EE 2006")?.concurrent).toBe(true);
    expect(pair("CS 2521", "CS 4312")?.status).toBe("ok");
    expect(pair("MATH 3355", "CS 4312")?.status).toBe("ok");
    expect(pair("CS 1632", "CS 4312")?.status).toBe("ok");
    expect(pair("CS 1612", "CS 1622")?.status).toBe("history");
    expect(pair("WRIT 1120", "WRIT 3130")?.status).toBe("ok");
    expect(pair("EE 4899", "EE 4999")?.status).toBe("ok");
    expect(evaluation.edges.every((e) => e.status !== "violation")).toBe(true);
  });

  test("board has 5 locked history columns + 7 future columns", () => {
    const placed = buildPlaced(state);
    const cols = buildBoardColumns(state, placed);
    expect(cols.map((c) => c.id)).toEqual([
      "TRANSFER",
      "F2025",
      "SP2026",
      "F2026",
      "SP2027",
      "F2027",
      "SP2028",
      "F2028",
      "SP2029",
      "F2029",
      "SP2030",
      "F2030",
    ]);
    expect(cols.slice(0, 5).every((c) => !c.editable)).toBe(true);
    expect(cols.slice(5).every((c) => c.editable)).toBe(true);
    expect(cols.find((c) => c.id === "F2030")?.isTarget).toBe(true);
    expect(cols.find((c) => c.id === "SP2027")?.kind).toBe("current");
    const slotCount = cols.reduce((n, c) => n + c.slots.length, 0);
    expect(slotCount).toBe(SLOT_DEFS.filter((def) => !state.slots[def.id]?.hidden).length);
    expect(slotCount).toBe(31);
  });
});

describe("choice boxes and requirement coverage", () => {
  test("clearing Engineering Core I leaves the requirement unmet until refilled", () => {
    const state = createDefaultState();
    const cleared = apply(state, { type: "clearSlot", slotId: "core1-ee2111" });
    const eval1 = evaluatePlan(cleared);
    const core1 = eval1.requirements.find((r) => r.def.id === "core1")!;
    expect(core1.satisfied).toBe(false);
    expect(core1.matched).toEqual(["EE 2325", "EE 2212"]);
    expect(eval1.feasible).toBe(false);
    // EE 2111 is also a prerequisite for EE 4742 and EE 4746, so those are flagged too.
    expect(eval1.errors.length).toBeGreaterThan(0);
    expect(eval1.errors.every((e) => e.kind === "prereq")).toBe(true);
    expect(eval1.errors.some((e) => e.message.includes("EE 4742"))).toBe(true);

    const refilled = apply(cleared, { type: "fillSlot", slotId: "core1-ee2111", code: "EE 2111" });
    expect(evaluatePlan(refilled).feasible).toBe(true);
  });

  test("picker pools follow the APAS lists", () => {
    expect(slotAllowedCodes(SLOT_BY_ID["core1-ee2111"]).sort()).toEqual(["EE 2111", "EE 2212", "EE 2325"]);
    expect(slotAllowedCodes(SLOT_BY_ID["ethics"])).toEqual(["CS 3111", "PHIL 3222", "PHIL 3242", "PHIL 3325"]);
    expect(slotAllowedCodes(SLOT_BY_ID["support-cs2521"])).toEqual(["CS 2521"]);
    expect(slotAllowedCodes(SLOT_BY_ID["le-oral"]).length).toBeGreaterThan(25);
  });

  test("swapping Ethics to PHIL 3222 loses Humanities, PHIL 3242 restores it", () => {
    const state = createDefaultState();
    const swapped = apply(state, { type: "fillSlot", slotId: "ethics", code: "PHIL 3222" });
    const ev = evaluatePlan(swapped);
    const byId = Object.fromEntries(ev.requirements.map((r) => [r.def.id, r]));
    expect(byId.ethics.satisfied).toBe(true);
    expect(byId.humanities.satisfied).toBe(false);
    expect(ev.feasible).toBe(false);
    // PHIL 3222 is 4 credits, so Fall 2030 goes one credit over the 15-credit limit.
    expect(ev.errors.map((e) => e.kind)).toEqual(["credits"]);
    expect(ev.errors[0].term).toBe("F2030");

    const restored = apply(swapped, { type: "fillSlot", slotId: "ethics", code: "PHIL 3242" });
    expect(evaluatePlan(restored).feasible).toBe(true);
  });

  test("clearing ECON 1022 still leaves Social Sciences met through COMM 3520, but Economics unmet", () => {
    const state = apply(createDefaultState(), { type: "clearSlot", slotId: "econ" });
    const ev = evaluatePlan(state);
    const byId = Object.fromEntries(ev.requirements.map((r) => [r.def.id, r]));
    expect(byId.econ.satisfied).toBe(false);
    expect(byId.socSci2.satisfied).toBe(true);
    expect(byId.socSci2.matched).toContain("COMM 3520");
    expect(byId.kdTotal.satisfied).toBe(true);
  });

  test("picking ECON 1023 fills both Economics and the second Social Sciences course", () => {
    const state = apply(
      createDefaultState(),
      { type: "clearSlot", slotId: "econ" },
      { type: "fillSlot", slotId: "econ", code: "ECON 1023" },
    );
    const ev = evaluatePlan(state);
    expect(ev.feasible).toBe(true);
    expect(ev.requirements.find((r) => r.def.id === "econ")?.matched).toEqual(["ECON 1023"]);
  });

  test("EE 4951 replaces both senior-design boxes; switching back restores the second box", () => {
    const state = createDefaultState();
    const one = apply(state, { type: "fillSlot", slotId: "srdes-1", code: "EE 4951" });
    expect(one.slots["srdes-2"].hidden).toBe(true);
    expect(one.slots["srdes-2"].course).toBeNull();
    const ev = evaluatePlan(one);
    expect(ev.requirements.find((r) => r.def.id === "srDesign")?.satisfied).toBe(true);
    // EE 4951 is only offered periodically in spring, so Fall 2029 is flagged.
    expect(ev.errors.some((e) => e.kind === "offering" && e.message.includes("EE 4951"))).toBe(true);

    const two = apply(one, { type: "fillSlot", slotId: "srdes-1", code: "EE 4899" });
    expect(two.slots["srdes-2"].hidden).toBeFalsy();
    expect(two.slots["srdes-2"].course).toBeNull();
    const ev2 = evaluatePlan(two);
    expect(ev2.requirements.find((r) => r.def.id === "srDesign")?.satisfied).toBe(false);

    const three = apply(two, { type: "fillSlot", slotId: "srdes-2", code: "EE 4999" });
    expect(evaluatePlan(three).feasible).toBe(true);
  });

  test("hiding an empty box and restoring it", () => {
    const state = apply(
      createDefaultState(),
      { type: "clearSlot", slotId: "minor-exp-art2014" },
      { type: "hideSlot", slotId: "minor-exp-art2014" },
    );
    expect(hiddenSlotCount(state)).toBe(1);
    const cols = buildBoardColumns(state, buildPlaced(state));
    expect(cols.find((c) => c.id === "SP2030")?.slots.map((s) => s.id)).not.toContain("minor-exp-art2014");
    const restored = apply(state, { type: "unhideAllSlots" });
    expect(hiddenSlotCount(restored)).toBe(0);
    // A filled box cannot be hidden.
    const filled = apply(createDefaultState(), { type: "hideSlot", slotId: "ethics" });
    expect(hiddenSlotCount(filled)).toBe(0);
  });

  test("outer-box 'also' chips come from coverage, so they follow the chosen course", () => {
    const state = createDefaultState();
    const ev = evaluatePlan(state);
    const labels = (uid: string) => (ev.alsoByUid[uid] ?? []).map((t) => `${t.section}:${t.label}`);
    expect(labels("slot:ethics")).toEqual(["lided:Humanities"]);
    expect(labels("slot:econ")).toEqual(["lided:2nd Social Sciences"]);
    expect(labels("slot:minor-core-art1900")).toEqual(["lided:Fine Arts"]);
    expect(labels("slot:minor-inter-comm3520")).toEqual([]);

    // PHIL 3222 does not cover Humanities, so the chip must disappear.
    const swapped = apply(state, { type: "fillSlot", slotId: "ethics", code: "PHIL 3222" });
    expect(evaluatePlan(swapped).alsoByUid["slot:ethics"]).toBeUndefined();

    // CS 3111 also appears in the Humanities pool, so it gets the chip instead.
    const cs = apply(state, { type: "fillSlot", slotId: "ethics", code: "CS 3111" });
    expect((evaluatePlan(cs).alsoByUid["slot:ethics"] ?? []).map((t) => t.label)).toContain("Humanities");
  });

  test("an open choice box blocks feasibility even when an extra course covers the requirement", () => {
    const base = apply(createDefaultState(), { type: "clearSlot", slotId: "le-oral" });
    const covered = apply(base, { type: "addExtra", code: "COMM 1112", term: "F2030" });
    const ev = evaluatePlan(covered);
    expect(ev.unmet).toEqual([]);
    expect(ev.errors).toEqual([]);
    expect(ev.openBoxes).toBe(1);
    expect(ev.feasible).toBe(false);

    const hidden = apply(covered, { type: "hideSlot", slotId: "le-oral" });
    const ev2 = evaluatePlan(hidden);
    expect(ev2.openBoxes).toBe(0);
    expect(ev2.feasible).toBe(true);
  });
});

describe("scheduling validation", () => {
  test("moving EE 2111 before EE 2006 breaks the prerequisite and credit cap", () => {
    const state = apply(createDefaultState(), { type: "moveSlot", slotId: "core1-ee2111", term: "F2027" });
    const ev = evaluatePlan(state);
    expect(ev.feasible).toBe(false);
    const prereq = ev.errors.find((e) => e.kind === "prereq" && e.message.includes("EE 2111"));
    expect(prereq?.message).toContain("EE 2006");
    expect(ev.errors.some((e) => e.kind === "credits" && e.term === "F2027")).toBe(true);
    const edge = ev.edges.find((e) => e.fromCode === "EE 2006" && e.toCode === "EE 2111");
    expect(edge?.status).toBe("violation");
  });

  test("same-term prerequisite only works when concurrent is allowed", () => {
    // EE 2212 and EE 2006 in the same term: not allowed (no concurrent flag).
    const bad = apply(createDefaultState(), { type: "moveSlot", slotId: "core1-ee2212", term: "F2027" });
    expect(evaluatePlan(bad).errors.some((e) => e.kind === "prereq" && e.message.includes("EE 2212"))).toBe(true);
    // PHYS 2015 is in progress in Spring 2027, so EE 2006 in Fall 2027 is fine.
    const good = evaluatePlan(createDefaultState());
    expect(good.errors.filter((e) => e.kind === "prereq")).toEqual([]);
  });

  test("catalog Odd/Even Year rules are checked against the term year", () => {
    expect(offeringAllowsTerm("Fall Odd Year", "F2028")).toBe(false);
    expect(offeringAllowsTerm("Fall Odd Year", "F2029")).toBe(true);
    expect(offeringAllowsTerm("Fall Even, Spring Odd Year", "F2028")).toBe(true);
    expect(offeringAllowsTerm("Fall Even, Spring Odd Year", "F2029")).toBe(false);
    expect(offeringAllowsTerm("Fall Even, Spring Odd Year", "SP2029")).toBe(true);
    expect(offeringAllowsTerm("Fall Even, Spring Odd Year", "SP2028")).toBe(false);
    expect(offeringAllowsTerm("Fall Even, Spr & Summer Odd Yr", "SU2029")).toBe(true);
    expect(offeringAllowsTerm("Fall Even, Spr & Summer Odd Yr", "SU2028")).toBe(false);
    expect(offeringAllowsTerm("Fall Even, Summer Odd Year", "SU2028")).toBe(false);
    expect(offeringAllowsTerm("Every Fall, Spring & Summer", "SU2028")).toBe(true);
    expect(offeringAllowsTerm("Periodic Fall & Spring", "SP2029")).toBe(true);
    expect(offeringAllowsTerm("Periodic Fall & Spring", "SU2029")).toBe(false);
    expect(offeringAllowsTerm("Check catalog", "F2029")).toBeNull();
  });

  test("a Fall-Odd-Year course placed in an even year is flagged, in an odd year it is not", () => {
    const even = apply(createDefaultState(), { type: "addExtra", code: "AMIN 1606", term: "F2028" });
    expect(
      evaluatePlan(even).errors.some((e) => e.kind === "offering" && e.message.includes("AMIN 1606") && e.message.includes("Fall Odd Year")),
    ).toBe(true);
    const odd = apply(createDefaultState(), { type: "addExtra", code: "AMIN 1606", term: "F2029" });
    expect(
      evaluatePlan(odd).errors.some((e) => e.kind === "offering" && e.message.includes("AMIN 1606")),
    ).toBe(false);
  });

  test("moving a Fall-only course to spring flags the offering term", () => {
    const state = apply(createDefaultState(), { type: "moveSlot", slotId: "ee1-ee4311", term: "SP2029" });
    const ev = evaluatePlan(state);
    const offering = ev.errors.find((e) => e.kind === "offering" && e.message.includes("EE 4311"));
    expect(offering?.message).toContain("Every Fall");
    expect(ev.feasible).toBe(false);
  });

  test("moving EE 4311 to Spring 2028 breaks its prerequisite EE 2212", () => {
    const state = apply(createDefaultState(), { type: "moveSlot", slotId: "ee1-ee4311", term: "SP2028" });
    const ev = evaluatePlan(state);
    expect(
      ev.errors.some((e) => e.kind === "prereq" && e.message.includes("EE 4311") && e.message.includes("EE 2212")),
    ).toBe(true);
  });

  test("moving WRIT 3130 into the same term as WRIT 1120 is a prerequisite error", () => {
    const state = apply(createDefaultState(), { type: "moveSlot", slotId: "writ3130", term: "F2027" });
    const ev = evaluatePlan(state);
    expect(
      ev.errors.some((e) => e.kind === "prereq" && e.message.includes("WRIT 3130") && e.message.includes("WRIT 1120")),
    ).toBe(true);
  });

  test("target term earlier than planned courses flags every later term", () => {
    const state = apply(createDefaultState(), { type: "setInputs", patch: { expectedFinal: "F2029" } });
    const ev = evaluatePlan(state);
    expect(ev.errors.filter((e) => e.kind === "target").map((e) => e.term)).toEqual(["SP2030", "F2030"]);
    expect(ev.feasible).toBe(false);
    const cols = buildBoardColumns(state, buildPlaced(state));
    expect(cols.find((c) => c.id === "F2029")?.isTarget).toBe(true);
    expect(cols.find((c) => c.id === "SP2030")?.afterTarget).toBe(true);
  });

  test("max credits per semester flags overloaded terms only", () => {
    const state = apply(createDefaultState(), { type: "setInputs", patch: { maxCredits: 14 } });
    const ev = evaluatePlan(state);
    const creditErrors = ev.errors.filter((e) => e.kind === "credits");
    expect(creditErrors.length).toBe(7);
    expect(creditErrors.every((e) => e.message.includes("15 planned credits"))).toBe(true);

    const loose = apply(createDefaultState(), { type: "setInputs", patch: { maxCredits: 18 } });
    expect(evaluatePlan(loose).feasible).toBe(true);
  });

  test("adding a summer-only extra course needs summer classes allowed", () => {
    const withExtra = apply(createDefaultState(), { type: "addExtra", code: "ART 1003", term: "SU2028" });
    const off = evaluatePlan(withExtra);
    expect(off.errors.some((e) => e.kind === "summer" && e.term === "SU2028")).toBe(true);
    expect(off.feasible).toBe(false);

    const on = apply(withExtra, { type: "setInputs", patch: { includeSummer: true } });
    const ev = evaluatePlan(on);
    expect(ev.errors).toEqual([]);
    expect(ev.feasible).toBe(true);
    expect(ev.plannedCredits).toBe(108);

    const cols = buildBoardColumns(on, ev.placed);
    const ids = cols.map((c) => c.id);
    expect(ids).toContain("SU2028");
    expect(ids).toContain("SU2029");
    expect(ids).toContain("SU2030");
    expect(ids.indexOf("SU2028")).toBe(ids.indexOf("SP2028") + 1);
    expect(ids.indexOf("SU2029")).toBe(ids.indexOf("SP2029") + 1);

    // Turning summer back off keeps the occupied Summer 2028 column visible.
    const offAgain = apply(on, { type: "setInputs", patch: { includeSummer: false } });
    const colsOff = buildBoardColumns(offAgain, buildPlaced(offAgain));
    const idsOff = colsOff.map((c) => c.id);
    expect(idsOff).not.toContain("SU2027");
    expect(idsOff).toContain("SU2028");
    expect(evaluatePlan(offAgain).errors.some((e) => e.kind === "summer")).toBe(true);
  });

  test("Summer 2027 is an editable column when summer classes are on", () => {
    const state = apply(createDefaultState(), { type: "setInputs", patch: { includeSummer: true } });
    const evaluation = evaluatePlan(state);
    const cols = buildBoardColumns(state, evaluation.placed);
    const ids = cols.map((c) => c.id);
    expect(ids).toContain("SU2027");
    expect(ids.indexOf("SU2027")).toBe(ids.indexOf("SP2027") + 1);
    expect(ids.indexOf("F2027")).toBe(ids.indexOf("SU2027") + 1);
    expect(cols.find((c) => c.id === "SU2027")).toMatchObject({
      title: "Summer 2027",
      subtitle: "Summer term",
      kind: "future",
      editable: true,
      summer: true,
    });

    const withClass = planReducer(state, { type: "addExtra", code: "ART 1001", term: "SU2027" });
    expect(withClass.extras[withClass.extras.length - 1]).toMatchObject({ code: "ART 1001", term: "SU2027" });
    const after = evaluatePlan(withClass);
    expect(after.errors).toEqual([]);
    expect(after.feasible).toBe(true);

    const summerOff = planReducer(createDefaultState(), { type: "addExtra", code: "ART 1001", term: "SU2027" });
    const offEvaluation = evaluatePlan(summerOff);
    expect(offEvaluation.errors.some((e) => e.kind === "summer" && e.term === "SU2027")).toBe(true);
    expect(buildBoardColumns(summerOff, offEvaluation.placed).map((c) => c.id)).toContain("SU2027");
  });

  test("duplicate placement and retakes are flagged", () => {
    const dup = apply(createDefaultState(), { type: "addExtra", code: "EE 4311", term: "SP2029" });
    const ev = evaluatePlan(dup);
    expect(ev.errors.some((e) => e.kind === "duplicate" && e.message.includes("EE 4311 is placed 2 times"))).toBe(true);
    expect(ev.edges.filter((e) => e.toCode === "EE 4311" && e.status === "ok").length).toBeGreaterThan(0);

    const retake = apply(createDefaultState(), { type: "addExtra", code: "ART 1013", term: "F2027" });
    const ev2 = evaluatePlan(retake);
    expect(ev2.errors.some((e) => e.kind === "duplicate" && e.message.includes("already completed"))).toBe(true);
  });

  test("unknown catalog courses only produce a warning", () => {
    const state = apply(createDefaultState(), { type: "addExtra", code: "ZZZ 1000", term: "SP2028" });
    const ev = evaluatePlan(state);
    expect(ev.errors).toEqual([]);
    expect(ev.warnings.some((w) => w.kind === "unknown" && w.message.includes("ZZZ 1000"))).toBe(true);
    expect(ev.feasible).toBe(true);
  });
});

describe("catalog coverage", () => {
  test("catalog metadata covers every APAS pool course, including BIOL 4402", () => {
    const poolCodes = [...new Set(Object.values(AUDIT.pools).flat())];
    const missing = poolCodes.filter((code) => !AUDIT.catalog[code]).sort();
    expect(missing).toEqual([]);
    expect(courseInfo("BIOL 4402")).toMatchObject({
      title: "Trees of Life",
      credits: 3,
      offered: "Periodic Spring",
      known: true,
    });
    expect(courseInfo("BIOL 3301")).toMatchObject({ title: "Patterning the Embryo", credits: 3, known: true });
    expect(courseInfo("ENGR 1210")).toMatchObject({ title: "Introduction to Engineering", credits: 2, known: true });
    expect(courseInfo("PSY 3020")).toMatchObject({ title: "Statistical Methods", credits: 4, known: true });
    expect(courseInfo("MU 1013")).toMatchObject({ credits: 1, known: true });
    expect(courseInfo("MU 1001")).toMatchObject({ title: "Introduction to Music", credits: 3 });
    expect(courseInfo("PHIL 1001")).toMatchObject({ title: "Introduction to Philosophy", credits: 3 });
    expect(courseInfo("SPAN 1101")).toMatchObject({ title: "Beginning Spanish I", credits: 4 });
    expect(courseInfo("ARTH 2620")).toMatchObject({ title: "History of Photography", credits: 3 });
  });
});

describe("state helpers", () => {
  test("emptyRequirementPlan clears every bundled requirement box without filling terms", () => {
    const state = emptyRequirementPlan(createDefaultState());
    expect(Object.values(state.slots).every((slot) => slot.course === null)).toBe(true);
    expect(Object.values(state.slots).filter((slot) => !slot.hidden)).toHaveLength(31);
    expect(Object.values(state.slots).filter((slot) => slot.hidden)).toHaveLength(5);
    expect(state.extras).toEqual([]);
    expect(state.bank).toEqual([]);
    const evaluation = evaluatePlan(state);
    expect(evaluation.openBoxes).toBe(31);
    expect(evaluation.plannedCredits).toBe(0);
  });

  test("reset restores the default plan but keeps inputs", () => {
    const changed = apply(
      createDefaultState(),
      { type: "setInputs", patch: { maxCredits: 18, includeSummer: true } },
      { type: "clearSlot", slotId: "ethics" },
      { type: "addExtra", code: "CS 2531", term: "SU2028" },
      { type: "moveExtra", id: "x1", term: "SP2029" },
    );
    expect(changed.extras[0].term).toBe("SP2029");
    const reset = apply(changed, { type: "resetPlan" });
    expect(reset.slots).toEqual(createDefaultState().slots);
    expect(reset.extras).toEqual([]);
    expect(reset.inputs.maxCredits).toBe(18);
    expect(reset.inputs.includeSummer).toBe(true);
  });

  test("moving into locked history terms is rejected", () => {
    const state = apply(createDefaultState(), { type: "moveSlot", slotId: "ethics", term: "SP2027" });
    expect(state.slots.ethics.term).toBe("F2030");
    const extra = apply(
      createDefaultState(),
      { type: "addExtra", code: "CS 2531", term: "SP2027" },
    );
    expect(extra.extras).toEqual([]);
  });

  test("course metadata lookup has titles and credits for plan courses", () => {
    expect(courseInfo("EE 4746").title).toBe("Digital Signal Processing");
    expect(courseInfo("EE 4746").offered).toBe("Every Fall");
    expect(courseInfo("PHIL 3242").title).toBe("Values and Technology");
    expect(courseInfo("PHIL 3242").credits).toBe(3);
  });
});
