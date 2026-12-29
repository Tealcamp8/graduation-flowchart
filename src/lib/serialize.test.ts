import { describe, expect, test } from "bun:test";
import { decodePlan, EMOJI_SEED_PREFIX, encodeSeed, exportPlanFile, SEED_PREFIX, toStorageJson } from "./serialize";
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
    expect(seed.startsWith(EMOJI_SEED_PREFIX)).toBe(true);
    expect(seed).not.toContain(" ");
    const payload = seed.slice(EMOJI_SEED_PREFIX.length);
    expect(Array.from(payload).every((ch) => ch.codePointAt(0)! > 127)).toBe(true);
    const decoded = decodePlan(seed);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state).toEqual(state);
    expect(decoded.audit).toBeNull();
  });

  test("legacy GF1 base64 seed codes still load", () => {
    const compact = {
      a: 1,
      i: ["SP2031", 16, 1],
      s: { ethics: ["PHIL 3222", "F2030", 0] },
      x: [["CS 2531", "SU2028"]],
      b: ["MATH 3280"],
    };
    const legacy = SEED_PREFIX + Buffer.from(JSON.stringify(compact)).toString("base64url");
    const decoded = decodePlan(legacy);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(decoded.state.inputs).toEqual({ expectedFinal: "SP2031", maxCredits: 16, includeSummer: true });
    expect(decoded.state.slots.ethics.course).toBe("PHIL 3222");
    expect(decoded.state.extras).toEqual([{ id: "x1", code: "CS 2531", term: "SU2028" }]);
    expect(decoded.state.bank).toEqual(["MATH 3280"]);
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
    if (decoded.ok) {
      expect(decoded.state).toEqual(state);
      expect(decoded.audit).toBeNull();
    }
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
    expect(decodePlan("GF2.").ok).toBe(false);
    const badEmoji = decodePlan("GF2.!!!!");
    expect(badEmoji.ok).toBe(false);
    if (!badEmoji.ok) expect(badEmoji.error).toContain("emoji seed code");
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

  test("a damaged embedded APAS payload is rejected with a clear error", () => {
    const bad = {
      a: 1,
      i: ["F2030", 15, 0],
      s: {},
      x: [],
      b: [],
      u: { version: 2, loadedAt: "not-a-date", sources: [] },
    };
    const seed = SEED_PREFIX + Buffer.from(JSON.stringify(bad)).toString("base64url");
    const decodedSeed = decodePlan(seed);
    expect(decodedSeed.ok).toBe(false);
    if (!decodedSeed.ok) expect(decodedSeed.error).toContain("APAS data");

    const decodedFile = decodePlan(
      JSON.stringify({
        app: "gradflow",
        version: 1,
        inputs: { expectedFinal: "F2030", maxCredits: 15, includeSummer: false },
        slots: {},
        extras: [],
        bank: [],
        audit: { version: 2, loadedAt: "2026-12-29T00:00:00.000Z", sources: [] },
      }),
    );
    expect(decodedFile.ok).toBe(false);
    if (!decodedFile.ok) expect(decodedFile.error).toContain("APAS data");
  });

  test("a saved APAS report with malformed generic requirement fields is rejected", () => {
    const malformedRequirements = [
      { kind: "bogus" },
      { codes: "WRIT 1120" },
      { excludeSubjects: {} },
    ];
    for (const patch of malformedRequirements) {
      const report = {
        kind: "major",
        program: "Biology BA - Life Sciences",
        taken: [],
        warnings: [],
        format: "generic",
        pools: { "gen:0": ["BIOL 1011"] },
        requirements: [
          {
            id: "gen-1",
            label: "Biology Core",
            section: "major",
            poolKeys: ["gen:0"],
            count: 1,
            description: "Needs 1 course.",
            ...patch,
          },
        ],
      };
      const compact = {
        a: 1,
        i: ["F2030", 15, 0],
        s: {},
        x: [],
        b: [],
        u: {
          version: 2,
          loadedAt: "2026-12-29T00:00:00.000Z",
          sources: [{ name: "bio.pdf", report }],
        },
      };
      const seed = SEED_PREFIX + Buffer.from(JSON.stringify(compact)).toString("base64url");
      const decoded = decodePlan(seed);
      expect(decoded.ok).toBe(false);
      if (!decoded.ok) expect(decoded.error).toContain("APAS data");
    }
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
