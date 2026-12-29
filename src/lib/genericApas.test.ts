import { afterEach, describe, expect, test } from "bun:test";
import { parseApasText } from "./apasParser";
import type { ParsedReport } from "./apasParser";
import {
  AUDIT_STORAGE_KEY,
  applyAuditOverride,
  buildAuditOverride,
  clearStoredAudit,
  readStoredAudit,
  restoreBundledAudit,
  saveStoredAudit,
  upsertParsedSources,
} from "./auditStore";
import {
  AUDIT,
  DEFAULT_INPUTS,
  REQUIREMENTS,
  SECTION_META,
  SLOT_DEFS,
  TAKEN_LABELS,
  activeSamplePlan,
  activeSamplePlanFinalTerm,
  curriculumSignature,
  takenLabels,
} from "./curriculum";
import { decodePlan, encodeSeed, exportPlanFile } from "./serialize";
import { createDefaultState, emptyRequirementPlan, planReducer } from "./state";
import { evaluatePlan } from "./validate";

// Synthetic generic APAS text (made-up student). No real APAS PII.
const BIO_TEXT = `Sample, Student
Biology BA - Life Sciences
Prepared On Program Code Catalog Year Student ID Expected Grad Term
1/1/2026 10:00 AM BIO123 Fall 2027 123456

Liberal Education Core (2026-2027 Catalog)
Oral Communication and Languages
1) Take 3 credits in 1 course
Needs: 3.00 credits 1 course
Select from: 3COMM 1112 , 3COMM 1222 3SPAN 1101
Writing and Information Literacy
Needs: 3.00 credits 1 course
Select from: 3WRIT 1120
Cultural Diversity in the United States
1) Take 3 credits in 1 course
Needs: 3.00 credits 1 course
Biology BA - Life Sciences - Major Requirements
Select from: 3AAAS 1104 3WS 1001 Sustainability
1) Take 3 credits in 1 course 4.00 credits used 1 course taken
Term Course Credit Grade Title
SP23 3BIOL1001 4.0 T3 BIOLOGY AP: AP20
Biology Core
1) General Biology I and II
Needs: 8.00 credits 2 courses
Select from: 3BIOL 1011 , 1012
Genetics
Needs: 3.00 credits 1 course
Select from: 3BIOL 2201
Chemistry Core
Needs: 2 courses
Select from: 3CHEM 1153 , 1154 , 1155 , 1156
Electives
Needs: 17.00 credits
1) Cell biology
Needs: 6.00 credits 2 courses
Select from: 3BIOL 3101 , 3102
2) Ecology
Needs: 3.00 credits 1 course
Select from: 3BIOL 3760
Degree-Applicable Program Credits
Term Course Credit Grade Title
SP23 3BIOL1001 4.0 T3 BIOLOGY AP: AP20
F 25 3CHEM1153 3.0 C+ General Chemistry I
F 25 3CHEM1154 1.0 A- General Chem Lab I
F 26 3CS 1632 0.0 W Data Structures and Analysis
SP27 3CS 1632 4.0 AF FT Data Structures and Analysis
Detail of Course Attempts
Term Course Credit Grade Title
SP23 3ART 1009 0.0 N1 Studio Art Drawing
`;

const ACCT_DENSE_TEXT = `Sample, Student Accounting BAcc - Pre-Major Prepared On Program Code Catalog Year 1/1/2026 10:00 AM ACC123 Spring 2027 123456 Liberal Education Core (2026-2027 Catalog) Fine Arts Needs: 3.00 credits 1) You must take at least 3 credits in 1 course. Select from: 3ART 1001 , 1002 2) Applicable repeatable courses Select from: 3DN 1111 3MU 1501 Humanities Needs: 1 course Select from: 3PHIL 1003 Accounting BAcc - Pre-Major Requirements Major Admission Requirements 1) Complete the pre-major. Learning in Community Take 1 course for a minimum of 1 credit 3.00 credits used 1 course taken Term Course Credit Grade Title F 25 3ES 1000 3.0 A Global Sustainability Core 1) You must complete ACCT 2001 and ACCT 2002 with a grade of C or better. 4.00 credits used 1 course taken Term Course Credit Grade Title F 24 3ACCT2001 4.0 A ACCOUNTING I Needs: 2.00 credits 1 course Select from: 3ACCT 2002 2) Needs: 23.00 credits 8 courses Select from: 3BLAW 2001 3ECON 1022 , 1023 , 2030 3LSBE 2000 3MIS 2201 3PSY 1003 3WRIT 1120 Foundations 1) Communications or World Languages Needs: 3.00 credits 1 course Select from: 3COMM 1112 , 1222 3AMIN 1103 2) Mathematics 4.00 credits used 1 course taken Term Course Credit Grade Title F 25 3MATH1296 4.0 A- Calculus I Non-Applicable to Pre-Major Credits Review of credits not currently required. ----- End of Report -----`;

// Same synthetic report with a program name that is not in the UMD sample-plan directory.
const NON_UMD_BIO_TEXT = BIO_TEXT.replace(/Biology BA - Life Sciences/g, "Marine Biology BS - Test Track");

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const ORIGINAL = clone({ taken: AUDIT.taken, pools: AUDIT.pools, meta: AUDIT.meta });

function installFakeStorage(): () => void {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    clear: () => memory.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage;
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  return () => {
    delete (globalThis as Record<string, unknown>).localStorage;
  };
}

afterEach(() => {
  restoreBundledAudit();
  clearStoredAudit();
});

describe("generic APAS parser", () => {
  test("parses a Biology-style report: program, pools, counts, dense headings and taken rows", () => {
    const outcome = parseApasText(BIO_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.reports).toHaveLength(1);
    const report = outcome.reports[0];
    expect(report.format).toBe("generic");
    expect(report.program).toBe("Biology BA - Life Sciences");
    expect(report.kind).toBe("major");

    const reqs = report.requirements ?? [];
    expect(reqs.map((r) => `${r.section}:${r.label}`)).toEqual([
      "lided:Oral Communication and Languages",
      "lided:Writing and Information Literacy",
      "lided:Cultural Diversity in the United States",
      "major:Biology Core",
      "major:Genetics",
      "major:Chemistry Core",
      "major:Electives",
    ]);

    const byLabel = Object.fromEntries(reqs.map((r) => [r.label, r]));
    expect(byLabel["Biology Core"]).toMatchObject({ count: 2, minCredits: 8 });
    expect(byLabel["Biology Core"].poolKeys.flatMap((k) => report.pools[k])).toEqual(["BIOL 1011", "BIOL 1012"]);
    expect(byLabel["Genetics"].poolKeys.flatMap((k) => report.pools[k])).toEqual(["BIOL 2201"]);
    expect(byLabel["Chemistry Core"]).toMatchObject({ count: 2 });
    expect(byLabel["Electives"]).toMatchObject({ count: undefined, minCredits: 17 });
    expect(byLabel["Electives"].poolKeys.flatMap((k) => report.pools[k])).toEqual([
      "BIOL 3101",
      "BIOL 3102",
      "BIOL 3760",
    ]);
    expect(byLabel["Writing and Information Literacy"]).toMatchObject({ count: 1, minCredits: 3 });
    expect(byLabel["Writing and Information Literacy"].poolKeys.flatMap((k) => report.pools[k])).toEqual([
      "WRIT 1120",
    ]);

    expect(report.taken.map((t) => `${t.code}|${t.term}|${t.grade}|${t.inProgress}`)).toEqual([
      "BIOL 1001|SP23|T3|false",
      "CHEM 1153|F 25|C+|false",
      "CHEM 1154|F 25|A-|false",
      "CS 1632|SP27|AF|true",
    ]);
    // The attempt-history appendix is not read as taken courses.
    expect(report.taken.some((t) => t.code === "ART 1009")).toBe(false);
  });

  test("parses a dense single-line Accounting-style report with Core subparts and Foundations", () => {
    const outcome = parseApasText(ACCT_DENSE_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const report = outcome.reports[0];
    expect(report.format).toBe("generic");
    expect(report.program).toBe("Accounting BAcc - Pre-Major");
    expect(report.kind).toBe("major");
    expect(report.taken.map((t) => t.code)).toEqual(["ACCT 2001", "ES 1000", "MATH 1296"]);

    const reqs = report.requirements ?? [];
    const labels = reqs.map((r) => r.label);
    expect(labels).toContain("Fine Arts");
    expect(labels).toContain("Humanities");
    expect(labels).toContain("Core");
    expect(labels).toContain("Core (2)");
    expect(labels).toContain("Foundations");
    const byLabel = Object.fromEntries(reqs.map((r) => [r.label, r]));
    expect(byLabel["Fine Arts"].poolKeys.flatMap((k) => report.pools[k])).toEqual([
      "ART 1001",
      "ART 1002",
      "DN 1111",
      "MU 1501",
    ]);
    expect(byLabel["Core"]).toMatchObject({ section: "major", count: 1, minCredits: 2 });
    expect(byLabel["Core (2)"]).toMatchObject({ section: "major", count: 8, minCredits: 23 });
    expect(byLabel["Core (2)"].poolKeys.flatMap((k) => report.pools[k])).toContain("BLAW 2001");
    expect(byLabel["Foundations"].poolKeys.flatMap((k) => report.pools[k])).toEqual([
      "COMM 1112",
      "COMM 1222",
      "AMIN 1103",
    ]);
  });

  test("an unrelated or empty upload still gives the clear APAS error", () => {
    const empty = parseApasText("  \n\n ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("no text");
    const unrelated = parseApasText("Prepared On\nThis is not an audit.");
    expect(unrelated.ok).toBe(false);
    if (!unrelated.ok) expect(unrelated.error).toContain("No APAS requirement lists");
  });
});

describe("generic APAS runtime", () => {
  test("an unmatched generic report builds requirements and empty choice boxes", () => {
    const outcome = parseApasText(NON_UMD_BIO_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const override = buildAuditOverride(upsertParsedSources([], outcome.reports, "bio.pdf"));
    expect(override.generic?.program).toBe("Marine Biology BS - Test Track");
    applyAuditOverride(override);

    expect(activeSamplePlan()).toBeNull();
    expect(curriculumSignature()).toBe("generic:Marine Biology BS - Test Track");
    expect(SECTION_META.major.blurb).toBe("Marine Biology BS - Test Track");
    expect(REQUIREMENTS.map((r) => r.label)).toEqual([
      "Oral Communication and Languages",
      "Writing and Information Literacy",
      "Cultural Diversity in the United States",
      "Biology Core",
      "Genetics",
      "Chemistry Core",
      "Electives",
    ]);
    // 1 oral + 1 writing + 1 cultural + 2 biology core + 1 genetics + 6 elective boxes (17 cr / 3).
    expect(SLOT_DEFS).toHaveLength(12);
    expect(SLOT_DEFS.every((s) => s.defaultCourse === null)).toBe(true);
    expect(new Set(SLOT_DEFS.map((s) => s.defaultTerm))).toEqual(
      new Set(["F2027", "SP2028", "F2028", "SP2029", "F2029", "SP2030"]),
    );

    const state = createDefaultState();
    expect(Object.keys(state.slots)).toHaveLength(SLOT_DEFS.length);
    expect(Object.values(state.slots).every((s) => s.course === null)).toBe(true);
    expect(state.extras).toEqual([]);

    const before = evaluatePlan(state);
    expect(before.requirements).toHaveLength(REQUIREMENTS.length);
    expect(before.openBoxes).toBe(SLOT_DEFS.length);
    expect(before.feasible).toBe(false);
    expect(before.requirements.find((r) => r.def.label === "Biology Core")?.statusText).toBe(
      "Needs 2 courses from the list",
    );
    expect(before.requirements.find((r) => r.def.label === "Chemistry Core")?.satisfied).toBe(true);
    expect(before.requirements.find((r) => r.def.label === "Chemistry Core")?.matched).toEqual([
      "CHEM 1153",
      "CHEM 1154",
    ]);

    // Fill the writing box with the one course in its pool.
    const writingSlot = SLOT_DEFS.find((s) => s.boxLabel === "Writing and Information Literacy");
    expect(writingSlot).toBeDefined();
    const filled = planReducer(state, {
      type: "fillSlot",
      slotId: writingSlot!.id,
      code: "WRIT 1120",
    });
    const after = evaluatePlan(filled);
    expect(after.openBoxes).toBe(before.openBoxes - 1);
    expect(after.requirements.find((r) => r.def.label === "Writing and Information Literacy")?.satisfied).toBe(true);
    expect(after.requirements.find((r) => r.def.label === "Writing and Information Literacy")?.matched).toEqual([
      "WRIT 1120",
    ]);
    expect(takenLabels("BIOL 1001")[0]).toMatchObject({ section: "support", text: "Prior credit" });
    expect(TAKEN_LABELS["CHEM 1153"]).toEqual([{ section: "major", text: "Chemistry Core" }]);
  });

  test("a Biology report keeps the matched sample plan separate and starts from empty boxes", () => {
    const outcome = parseApasText(BIO_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const override = buildAuditOverride(upsertParsedSources([], outcome.reports, "bio.pdf"));
    applyAuditOverride(override);

    // The official sample plan is still available for the read-only Sample
    // plans view, but its courses are never loaded into the working boxes.
    expect(activeSamplePlan()?.title).toBe("Biology B.A. - Life Sciences");
    expect(activeSamplePlanFinalTerm()).toBeNull();
    expect(SLOT_DEFS.length).toBeGreaterThan(0);
    expect(SLOT_DEFS.every((s) => s.defaultCourse === null)).toBe(true);
    expect(SLOT_DEFS.some((s) => s.defaultCourse === "WRIT 1120")).toBe(false);

    const state = createDefaultState();
    expect(state.extras).toEqual([]);
    expect(Object.values(state.slots).every((s) => s.course === null)).toBe(true);
    expect(state.inputs.expectedFinal).toBe(DEFAULT_INPUTS.expectedFinal);

    const evaluation = evaluatePlan(state);
    expect(evaluation.openBoxes).toBe(SLOT_DEFS.length);
    expect(evaluation.requirements.find((r) => r.def.label === "Writing and Information Literacy")?.satisfied).toBe(false);
    expect(evaluation.requirements.find((r) => r.def.label === "Biology Core")?.satisfied).toBe(false);

    const reset = planReducer(state, { type: "resetPlan" });
    expect(reset.extras).toEqual([]);
    expect(Object.values(reset.slots).every((s) => s.course === null)).toBe(true);
  });

  test("restore bundled APAS data puts the CE curriculum, slots and labels back", () => {
    const outcome = parseApasText(BIO_TEXT);
    if (!outcome.ok) throw new Error(outcome.error);
    applyAuditOverride(buildAuditOverride(upsertParsedSources([], outcome.reports, "bio.pdf")));
    expect(REQUIREMENTS).toHaveLength(7);

    restoreBundledAudit();
    expect(curriculumSignature()).toBe("bundled");
    expect(REQUIREMENTS).toHaveLength(23);
    expect(SLOT_DEFS.filter((s) => !s.optional)).toHaveLength(31);
    expect(SLOT_DEFS.filter((s) => s.optional)).toHaveLength(5);
    expect(AUDIT.taken).toEqual(ORIGINAL.taken);
    expect(AUDIT.pools).toEqual(ORIGINAL.pools);
    expect(AUDIT.meta).toEqual(ORIGINAL.meta);
    expect(SECTION_META.major.blurb).toBe("Computer Engineering BSCpE");
    const state = createDefaultState();
    expect(state.slots["core1-ee2212"]).toEqual({ course: "EE 2212", term: "SP2028" });
    expect(evaluatePlan(state).feasible).toBe(true);
  });

  test("applying APAS data leaves every requirement box empty and keeps inputs", () => {
    const outcome = parseApasText(BIO_TEXT);
    if (!outcome.ok) throw new Error(outcome.error);
    const override = buildAuditOverride(upsertParsedSources([], outcome.reports, "bio.pdf"));
    applyAuditOverride(override);
    const withInputs = planReducer(createDefaultState(), {
      type: "setInputs",
      patch: { maxCredits: 18, includeSummer: true },
    });
    const empty = emptyRequirementPlan(withInputs);
    expect(empty.inputs).toEqual({ ...DEFAULT_INPUTS, maxCredits: 18, includeSummer: true });
    expect(Object.keys(empty.slots)).toHaveLength(SLOT_DEFS.length);
    expect(Object.values(empty.slots).every((slot) => slot.course === null)).toBe(true);
    expect(Object.values(empty.slots).every((slot) => !slot.hidden)).toBe(true);
    expect(empty.extras).toEqual([]);
    expect(empty.bank).toEqual([]);
    const evaluation = evaluatePlan(empty);
    expect(evaluation.openBoxes).toBe(SLOT_DEFS.length);
    expect(evaluation.plannedCredits).toBe(0);
  });

  test("saved seed codes and JSON files carry APAS major/minor data and restore the curriculum", () => {
    const outcome = parseApasText(BIO_TEXT);
    if (!outcome.ok) throw new Error(outcome.error);
    const minorReport: ParsedReport = {
      kind: "minor",
      program: "Chemistry Minor",
      taken: [{ code: "CHEM 3411", term: "SP26", credits: 3, grade: "B", inProgress: false, title: "Organic Chemistry II" }],
      pools: { "chem-req:0": ["CHEM 3325", "CHEM 3411"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "chem-req",
          label: "Chemistry Electives",
          section: "minor",
          poolKeys: ["chem-req:0"],
          count: 1,
          description: "Needs 1 course.",
        },
      ],
    };
    const override = buildAuditOverride(upsertParsedSources([], [...outcome.reports, minorReport], "bio-chem.pdf"));
    applyAuditOverride(override);
    const state = emptyRequirementPlan(createDefaultState());
    const slotIds = SLOT_DEFS.map((slot) => slot.id);
    const seed = encodeSeed(state, override);
    const file = exportPlanFile(state, override);
    expect(seed.startsWith("GF2.")).toBe(true);
    expect(file).toContain('"audit"');
    expect(file).toContain('"Chemistry Minor"');

    restoreBundledAudit();
    expect(curriculumSignature()).toBe("bundled");

    const fromSeed = decodePlan(seed);
    expect(fromSeed.ok).toBe(true);
    if (!fromSeed.ok) return;
    expect(fromSeed.state).toEqual(state);
    expect(fromSeed.audit?.generic?.program).toBe("Biology BA - Life Sciences");
    expect(fromSeed.audit?.generic?.minorProgram).toBe("Chemistry Minor");
    applyAuditOverride(fromSeed.audit!);
    expect(curriculumSignature()).toBe("generic:Biology BA - Life Sciences+Chemistry Minor");
    expect(SLOT_DEFS.map((slot) => slot.id)).toEqual(slotIds);
    expect(REQUIREMENTS.some((r) => r.label === "Chemistry Electives" && r.section === "minor")).toBe(true);

    restoreBundledAudit();
    const fromFile = decodePlan(file);
    expect(fromFile.ok).toBe(true);
    if (!fromFile.ok) return;
    expect(fromFile.state).toEqual(state);
    expect(fromFile.audit?.generic?.program).toBe("Biology BA - Life Sciences");
    expect(fromFile.audit?.generic?.minorProgram).toBe("Chemistry Minor");
    applyAuditOverride(fromFile.audit!);
    expect(curriculumSignature()).toBe("generic:Biology BA - Life Sciences+Chemistry Minor");
    expect(SLOT_DEFS.map((slot) => slot.id)).toEqual(slotIds);
  });

  test("generic overrides persist in localStorage and malformed generic reports are rejected", () => {
    const uninstall = installFakeStorage();
    try {
      const outcome = parseApasText(BIO_TEXT);
      if (!outcome.ok) throw new Error(outcome.error);
      const override = buildAuditOverride(upsertParsedSources([], outcome.reports, "bio.pdf"));
      saveStoredAudit(override);
      const raw = localStorage.getItem(AUDIT_STORAGE_KEY)!;
      expect(raw).toContain('"format":"generic"');
      expect(JSON.parse(raw).version).toBe(2);
      expect(JSON.parse(raw).taken).toBeUndefined();
      expect(readStoredAudit()).toEqual(override);

      const base = JSON.parse(raw);
      const report = base.sources[0].report;
      const badPayloads = [
        { ...base, sources: [{ ...base.sources[0], report: { ...report, requirements: [] } }] },
        {
          ...base,
          sources: [
            { ...base.sources[0], report: { ...report, requirements: [{ ...report.requirements[0], section: "bad" }] } },
          ],
        },
        {
          ...base,
          sources: [
            {
              ...base.sources[0],
              report: { ...report, requirements: [{ ...report.requirements[0], count: "two" }] },
            },
          ],
        },
        {
          ...base,
          sources: [
            {
              ...base.sources[0],
              report: { ...report, requirements: [{ ...report.requirements[0], poolKeys: ["missing:0"] }] },
            },
          ],
        },
      ];
      for (const payload of badPayloads) {
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(payload));
        expect(readStoredAudit()).toBeNull();
        expect(localStorage.getItem(AUDIT_STORAGE_KEY)).toBeNull();
      }
    } finally {
      uninstall();
    }
  });
});
