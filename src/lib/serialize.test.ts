import { describe, expect, test } from "bun:test";
import { decodePlan, encodeSeed, exportPlanFile, toStorageJson } from "./serialize";
import { createDefaultState, planReducer } from "./state";
import type { PlanAction } from "./state";

function apply(...actions: PlanAction[]) {
  return actions.reduce(planReducer, createDefaultState());
}

describe("seed codes and plan files", () => {
  test("seed round-trip keeps inputs, slot choices, hidden boxes, extras and the bank", () => {
    const state = apply(
      { type: "setInputs", patch: { expectedFinal: "SP2031", maxCredits: 16, includeSummer: true } },
      { type: "moveSlot", slotId: "ee1-ee4311", term: "F2029" },
      { type: "fillSlot", slotId: "ethics", code: "PHIL 3222" },
      { type: "clearSlot", slotId: "core2-ee3325" },
      { type: "hideSlot", slotId: "core2-ee3325" },
      { type: "addExtra", code: "ART 1001", term: "SU2027" },
      { type: "addExtra", code: "CS 2531", term: "SU2028" },
      { type: "addExtra", code: "CS 2511", term: "SP2029" },
      { type: "addToBank", code: "EE 2111" },
      { type: "addToBank", code: "MATH 3280" },
    );
    const seed = encodeSeed(state);
    expect(seed.startsWith("GF1.")).toBe(true);
    expect(seed).not.toContain(" ");
    const decoded = decodePlan(seed);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toEqual(state);
  });

  test("seed survives surrounding chat text and whitespace", () => {
    const state = apply({ type: "clearSlot", slotId: "ethics" });
    const seed = encodeSeed(state);
    const decoded = decodePlan(`Here is my plan:\n  ${seed}  \nthanks!`);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state.slots.ethics.course).toBeNull();
  });

  test("JSON plan file round-trips and is human-readable", () => {
    const state = apply(
      { type: "setInputs", patch: { expectedFinal: "F2031" } },
      { type: "fillSlot", slotId: "econ", code: "ECON 1023" },
      { type: "addExtra", code: "CS 2531", term: "SP2029" },
      { type: "addToBank", code: "EE 3151" },
    );
    const file = exportPlanFile(state);
    expect(file).toContain('"app": "gradflow"');
    expect(file).toContain('"ECON 1023"');
    expect(file.split("\n").length).toBeGreaterThan(30);
    const decoded = decodePlan(file);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state).toEqual(state);
  });

  test("storage JSON round-trips", () => {
    const state = createDefaultState();
    const decoded = decodePlan(toStorageJson(state));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state).toEqual(state);
  });

  test("bad input is rejected with a helpful error", () => {
    expect(decodePlan("").ok).toBe(false);
    expect(decodePlan("hello world").ok).toBe(false);
    const badSeed = decodePlan("GF1.!!!!");
    expect(badSeed.ok).toBe(false);
    const wrongVersion = decodePlan("GF1." + btoa('{"a":2}').replace(/=+$/g, ""));
    expect(wrongVersion.ok).toBe(false);
    const foreign = decodePlan('{"hello":"world"}');
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.error).toContain("GradFlow");
  });

  test("decoder sanitises invalid slots and keeps defaults for unknown ids", () => {
    const payload = {
      app: "gradflow",
      version: 1,
      inputs: { expectedFinal: "not-a-term", maxCredits: 999, includeSummer: "yes" },
      slots: {
        ethics: { course: "phil 3242", term: "F2030" },
        "core1-ee2111": { course: "not a code", term: "SP2028" },
        "not-a-slot": { course: "EE 9999", term: "F2030" },
        "writ1120": { course: null, term: "SP2020", hidden: true },
      },
      extras: [
        { code: "cs 2531", term: "SP2029" },
        { code: "bad code", term: "SP2029" },
        { code: "CS 2531", term: "SP2025" },
      ],
      bank: ["ee 2111", "bad code", "EE 2111", "MATH 3280"],
    };
    const decoded = decodePlan(JSON.stringify(payload));
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    const st = decoded.state;
    expect(st.inputs.expectedFinal).toBe("F2030");
    expect(st.inputs.maxCredits).toBe(30);
    expect(st.inputs.includeSummer).toBe(false);
    expect(st.slots.ethics.course).toBe("PHIL 3242");
    expect(st.slots["core1-ee2111"].course).toBeNull();
    expect(st.slots["writ1120"].term).toBe("F2027"); // earlier than F2027 is fixed
    expect(st.slots["writ1120"].hidden).toBe(true);
    expect(st.extras).toEqual([{ id: "x1", code: "CS 2531", term: "SP2029" }]);
    expect(st.bank).toEqual(["EE 2111", "MATH 3280"]);
  });

  test("plan files saved before the bank existed load with an empty bank", () => {
    const old = {
      app: "gradflow",
      version: 1,
      inputs: { expectedFinal: "F2030", maxCredits: 15, includeSummer: false },
      slots: {},
      extras: [],
    };
    const decoded = decodePlan(JSON.stringify(old));
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.state.bank).toEqual([]);
  });
});
