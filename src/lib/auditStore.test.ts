import { afterEach, describe, expect, test } from "bun:test";
import {
  AUDIT_STORAGE_KEY,
  applyAuditOverride,
  buildAuditOverride,
  clearStoredAudit,
  mergeTaken,
  readStoredAudit,
  restoreBundledAudit,
  restoreStoredAudit,
  saveStoredAudit,
  upsertParsedSources,
} from "./auditStore";
import { decodePlan, encodeSeed, exportPlanFile } from "./serialize";
import type { ParsedSource } from "./auditStore";
import { REQUIRED_MAJOR_POOLS, REQUIRED_MINOR_POOLS } from "./apasParser";
import type { ParsedReport, ReportKind } from "./apasParser";
import {
  AUDIT,
  REQUIREMENTS,
  SECTION_META,
  SLOT_DEFS,
  TAKEN_LABELS,
  curriculumSignature,
} from "./curriculum";
import { createDefaultState, emptyRequirementPlan, planReducer } from "./state";
import type { TakenCourse } from "./types";
import { evaluatePlan } from "./validate";

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const ORIGINAL = clone({ taken: AUDIT.taken, pools: AUDIT.pools, meta: AUDIT.meta });

afterEach(() => {
  restoreBundledAudit();
  clearStoredAudit();
});

function row(code: string, term: string, grade: string, extra: Partial<TakenCourse> = {}): TakenCourse {
  return { code, term, credits: 4, grade, inProgress: false, title: code, ...extra };
}

function makeReport(kind: ReportKind, prefix: string, taken: TakenCourse[]): ParsedReport {
  const keys = kind === "major" ? REQUIRED_MAJOR_POOLS : REQUIRED_MINOR_POOLS;
  const pools: Record<string, string[]> = {};
  keys.forEach((key, i) => {
    pools[key] = [`${prefix} ${1000 + i}`];
  });
  return {
    kind,
    program: kind === "major" ? "Computer Engineering BSCpE" : "Arts in Media Minor",
    taken,
    pools,
    warnings: [],
  };
}

function source(id: string, name: string, report: ParsedReport): ParsedSource {
  return { id, name, report };
}

function basePools(kind: ReportKind): Record<string, string[]> {
  const keys = kind === "major" ? REQUIRED_MAJOR_POOLS : REQUIRED_MINOR_POOLS;
  return Object.fromEntries(keys.map((key) => [key, [...ORIGINAL.pools[key]]]));
}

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

describe("mergeTaken", () => {
  test("drops W attempts, prefers a real grade for the same course and sorts by term", () => {
    const merged = mergeTaken([
      [row("CS 1632", "SP27", "AF", { inProgress: true }), row("MATH 1296", "F 25", "A")],
      [row("CS 1632", "F 26", "W"), row("ART 1013", "SP26", "A-"), row("ART 1013", "F 25", "W")],
    ]);
    expect(merged.map((t) => `${t.code}|${t.term}|${t.grade}`)).toEqual([
      "MATH 1296|F 25|A",
      "ART 1013|SP26|A-",
      "CS 1632|SP27|AF",
    ]);
  });
});

describe("buildAuditOverride", () => {
  test("uses both uploaded reports when major and minor are present", () => {
    const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true }), row("MATH 1296", "F 25", "A")]);
    const minor = makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+"), row("ART 3301", "F 25", "W")]);
    const override = buildAuditOverride([
      source("1", "major.pdf", major),
      source("2", "minor.pdf", minor),
    ]);

    expect(override.version).toBe(2);
    expect(override.sources.map((s) => ({ name: s.name, kind: s.report.kind, program: s.report.program }))).toEqual([
      { name: "major.pdf", kind: "major", program: "Computer Engineering BSCpE" },
      { name: "minor.pdf", kind: "minor", program: "Arts in Media Minor" },
    ]);
    expect(override.taken.map((t) => t.code)).toEqual(["MATH 1296", "ART 3300", "CS 2500"]);
    expect(override.pools["ORALCOMM:0"]).toEqual(["MAJOR 1000"]);
    expect(override.pools["MADV-3130:0"]).toEqual(["MAJOR 1021"]);
    expect(override.pools["NCOREARTM:0"]).toEqual(["MINOR 1000"]);
    expect(override.pools["NRES-ARTM:0"]).toEqual(["MINOR 1003"]);
  });

  test("major-only upload keeps the bundled minor pools and minor taken courses", () => {
    const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
    const override = buildAuditOverride([source("1", "major.pdf", major)]);

    expect(override.pools["ORALCOMM:0"]).toEqual(["MAJOR 1000"]);
    expect(override.pools["NCOREARTM:0"]).toEqual(ORIGINAL.pools["NCOREARTM:0"]);
    expect(override.taken.map((t) => t.code).sort()).toEqual(["ART 1013", "ART 2016", "ART 2030", "CS 2500"]);
    expect(override.taken.some((t) => t.code === "MATH 3280")).toBe(false);
    expect(override.sources.map((s) => s.name)).toEqual(["major.pdf"]);
  });

  test("minor-only upload keeps the bundled major pools and major taken courses", () => {
    const minor = makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+")]);
    const override = buildAuditOverride([source("1", "minor.pdf", minor)]);

    expect(override.pools["NCOREARTM:0"]).toEqual(["MINOR 1000"]);
    expect(override.pools["ORALCOMM:0"]).toEqual(ORIGINAL.pools["ORALCOMM:0"]);
    expect(override.taken.some((t) => t.code === "MATH 3280")).toBe(true);
    expect(override.taken.some((t) => t.code === "ART 3300")).toBe(true);
    expect(override.taken.some((t) => t.code === "ART 1013")).toBe(false);
    const majorBundledCount = ORIGINAL.taken.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section !== "minor").length;
    expect(override.taken).toHaveLength(majorBundledCount + 1);
  });

  test("a generic major combines its uploaded generic minor requirements and taken courses", () => {
    const genericMajor: ParsedReport = {
      kind: "major",
      program: "Biology BA - Life Sciences",
      taken: [row("BIOL 1011", "F 25", "A", { title: "General Biology I" })],
      pools: { "gen-1:0": ["BIOL 2201", "BIOL 3101"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "gen-1",
          label: "Biology Core",
          section: "major",
          poolKeys: ["gen-1:0"],
          count: 1,
          description: "Needs 1 course.",
        },
      ],
    };
    const genericMinor: ParsedReport = {
      kind: "minor",
      program: "Chemistry Minor",
      taken: [row("CHEM 3411", "SP26", "B", { title: "Organic Chemistry II" })],
      pools: { "gen-1:0": ["CHEM 3325", "CHEM 3411"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "gen-1",
          label: "Chemistry Electives",
          section: "minor",
          poolKeys: ["gen-1:0"],
          count: 1,
          description: "Needs 1 course.",
        },
      ],
    };

    const override = buildAuditOverride([
      source("1", "bio.pdf", genericMajor),
      source("2", "chem-minor.pdf", genericMinor),
    ]);

    expect(override.generic?.program).toBe("Biology BA - Life Sciences");
    expect(override.generic?.minorProgram).toBe("Chemistry Minor");
    expect(override.sources.map((s) => s.name)).toEqual(["bio.pdf", "chem-minor.pdf"]);
    expect(override.taken.map((t) => t.code)).toEqual(["BIOL 1011", "CHEM 3411"]);
    expect(override.generic?.requirements.map((r) => `${r.section}:${r.label}`)).toEqual([
      "major:Biology Core",
      "minor:Chemistry Electives",
    ]);
    const reqPools = override.generic!.requirements.flatMap((r) => r.poolKeys);
    expect(new Set(reqPools).size).toBe(2);
    expect(reqPools.flatMap((key) => override.pools[key])).toEqual([
      "BIOL 2201",
      "BIOL 3101",
      "CHEM 3325",
      "CHEM 3411",
    ]);

    applyAuditOverride(override);
    expect(REQUIREMENTS.map((r) => `${r.section}:${r.label}`)).toEqual([
      "major:Biology Core",
      "minor:Chemistry Electives",
    ]);
    expect(SECTION_META.minor.blurb).toBe("Chemistry Minor");
    expect(curriculumSignature()).toContain("+Chemistry Minor");
  });

  test("a generic major keeps an uploaded curated Arts in Media minor", () => {
    const genericMajor: ParsedReport = {
      kind: "major",
      program: "Marine Biology BS - Test Track",
      taken: [row("BIOL 1011", "F 25", "A", { title: "General Biology I" })],
      pools: { "gen-1:0": ["BIOL 2201"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "gen-1",
          label: "Biology Core",
          section: "major",
          poolKeys: ["gen-1:0"],
          count: 1,
          description: "Needs 1 course.",
        },
      ],
    };
    const artsMinor = makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+")]);
    const override = buildAuditOverride([
      source("1", "bio.pdf", genericMajor),
      source("2", "art.pdf", artsMinor),
    ]);

    expect(override.generic?.minorProgram).toBe("Arts in Media Minor");
    expect(override.sources.map((s) => `${s.report.kind}:${s.name}`)).toEqual(["major:bio.pdf", "minor:art.pdf"]);
    expect(override.pools["NCOREARTM:0"]).toEqual(["MINOR 1000"]);
    expect(override.taken.map((t) => t.code)).toEqual(["BIOL 1011", "ART 3300"]);

    applyAuditOverride(override);
    expect(REQUIREMENTS.filter((r) => r.section === "major").map((r) => r.label)).toEqual(["Biology Core"]);
    expect(REQUIREMENTS.filter((r) => r.section === "minor").map((r) => r.label)).toEqual([
      "Core",
      "Interdisciplinary Electives",
      "Experiential Electives",
      "Upper-Division Minor Credits",
    ]);
    expect(SECTION_META.minor.blurb).toBe("Arts in Media Minor");
  });

  test("a curated major keeps its requirements and taken courses when paired with a generic minor", () => {
    const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
    const minor: ParsedReport = {
      kind: "minor",
      program: "Chemistry Minor",
      taken: [row("CHEM 3411", "SP26", "B", { title: "Organic Chemistry II" })],
      pools: { "chem:0": ["CHEM 3325", "CHEM 3411"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "chem",
          label: "Chemistry Electives",
          section: "minor",
          poolKeys: ["chem:0"],
          count: 2,
          description: "Needs 2 courses.",
        },
      ],
    };
    const override = buildAuditOverride([
      source("1", "ce.pdf", major),
      source("2", "chem.pdf", minor),
    ]);

    expect(override.generic?.curatedMajor).toBe(true);
    expect(override.generic?.program).toBe("Computer Engineering BSCpE");
    expect(override.generic?.minorProgram).toBe("Chemistry Minor");
    expect(override.sources.map((s) => s.name)).toEqual(["ce.pdf", "chem.pdf"]);
    expect(override.taken.map((t) => t.code).sort()).toEqual(["CHEM 3411", "CS 2500"]);
    expect(override.generic?.requirements.some((r) => r.label === "Engineering Core I" && r.section === "major")).toBe(
      true,
    );
    expect(override.generic?.requirements.some((r) => r.label === "Chemistry Electives" && r.section === "minor")).toBe(
      true,
    );
    expect(override.pools["ORALCOMM:0"]).toEqual(["MAJOR 1000"]);

    applyAuditOverride(override);
    expect(curriculumSignature()).toBe("generic:Computer Engineering BSCpE+Chemistry Minor");
    expect(REQUIREMENTS.some((r) => r.label === "Engineering Core I" && r.section === "major")).toBe(true);
    expect(REQUIREMENTS.some((r) => r.label === "Chemistry Electives" && r.section === "minor")).toBe(true);
    expect(REQUIREMENTS.some((r) => r.section === "minor" && r.label === "Core")).toBe(false);
    expect(SLOT_DEFS.some((slot) => slot.id === "ethics")).toBe(true);
    expect(SLOT_DEFS.some((slot) => slot.section === "minor" && slot.requirementId === "minor-gen-1")).toBe(true);
    expect(AUDIT.taken.some((t) => t.code === "CS 2500")).toBe(true);
    expect(TAKEN_LABELS["CHEM 3411"]).toBeDefined();

    const state = emptyRequirementPlan(createDefaultState());
    const slotIds = SLOT_DEFS.map((slot) => slot.id);
    const seed = encodeSeed(state, override);
    const file = exportPlanFile(state, override);
    restoreBundledAudit();
    const decoded = decodePlan(file);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.audit?.generic?.curatedMajor).toBe(true);
      expect(decoded.audit?.generic?.program).toBe("Computer Engineering BSCpE");
      expect(decoded.audit?.generic?.minorProgram).toBe("Chemistry Minor");
      expect(decoded.state).toEqual(state);
      applyAuditOverride(decoded.audit!);
      expect(SLOT_DEFS.map((slot) => slot.id)).toEqual(slotIds);
      expect(REQUIREMENTS.some((r) => r.label === "Engineering Core I")).toBe(true);
    }
    restoreBundledAudit();
    const decodedSeed = decodePlan(seed);
    expect(decodedSeed.ok).toBe(true);
    if (decodedSeed.ok) expect(decodedSeed.state).toEqual(state);
  });

  test("saving a curated override while a generic program is active still uses the saved layout", () => {
    const curated = buildAuditOverride([
      source("1", "ce.pdf", makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A")])),
      source("2", "art.pdf", makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+")])),
    ]);
    restoreBundledAudit();
    const curatedState = emptyRequirementPlan(createDefaultState());
    const genericMajor: ParsedReport = {
      kind: "major",
      program: "Biology BA - Life Sciences",
      taken: [row("BIOL 1011", "F 25", "A")],
      pools: { "gen-1:0": ["BIOL 1011"] },
      warnings: [],
      format: "generic",
      requirements: [
        {
          id: "gen-1",
          label: "Biology Core",
          section: "major",
          poolKeys: ["gen-1:0"],
          count: 1,
          description: "Needs 1 course.",
        },
      ],
    };
    const generic = buildAuditOverride([source("3", "bio.pdf", genericMajor)]);
    applyAuditOverride(generic);
    expect(curriculumSignature()).toBe("generic:Biology BA - Life Sciences");

    const seed = encodeSeed(curatedState, curated);
    const decoded = decodePlan(seed);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.audit?.generic).toBeUndefined();
      expect(decoded.state).toEqual(curatedState);
    }
  });
});

describe("upsertParsedSources", () => {
  test("replaces only the same kind, so uploading a new major keeps an uploaded minor", () => {
    const firstMajor = makeReport("major", "OLD", [row("CS 2500", "F 25", "A")]);
    const secondMajor = makeReport("major", "NEW", [row("CS 2501", "SP27", "A", { inProgress: true })]);
    const minor = makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+")]);
    const applied = buildAuditOverride([
      source("1", "ce-old.pdf", firstMajor),
      source("2", "art.pdf", minor),
    ]);

    // Opening the dialog preloads the applied reports, then a new major arrives.
    const prefilled: ParsedSource[] = applied.sources.map((s) => ({
      id: `applied-${s.report.kind}`,
      name: s.name,
      report: s.report,
    }));
    const updated = upsertParsedSources(prefilled, [secondMajor], "ce-new.pdf");
    expect(updated.map((s) => `${s.report.kind}:${s.name}`)).toEqual(["major:ce-new.pdf", "minor:art.pdf"]);

    const next = buildAuditOverride(updated);
    expect(next.sources.map((s) => s.name)).toEqual(["ce-new.pdf", "art.pdf"]);
    expect(next.taken.map((t) => t.code)).toEqual(["ART 3300", "CS 2501"]);
    expect(next.taken.some((t) => t.code === "CS 2500")).toBe(false);
  });

  test("a combined paste upserts both kinds and collapses duplicates", () => {
    const major = makeReport("major", "MAJOR", [row("CS 2500", "F 25", "A")]);
    const minor = makeReport("minor", "MINOR", [row("ART 3300", "SP26", "B+")]);
    const first = upsertParsedSources([], [minor], "first.txt");
    const second = upsertParsedSources(first, [major, minor], "combined.txt");
    expect(second.map((s) => `${s.report.kind}:${s.name}`)).toEqual(["major:combined.txt", "minor:combined.txt"]);
  });
});

describe("applyAuditOverride / restoreBundledAudit", () => {
  test("applies parsed data in memory, reports bundled sources for the missing kind, and restores cleanly", () => {
    const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
    const override = buildAuditOverride([source("1", "major.pdf", major)]);
    applyAuditOverride(override);

    expect(AUDIT.taken).toEqual(override.taken);
    expect(AUDIT.pools).toEqual(override.pools);
    expect(AUDIT.meta.sources.map((s) => s.file)).toEqual(["major.pdf", "APAS-ART.html", "catalog-courses.csv"]);
    expect(AUDIT.meta.note).toContain("browser");

    restoreBundledAudit();
    expect(AUDIT.taken).toEqual(ORIGINAL.taken);
    expect(AUDIT.pools).toEqual(ORIGINAL.pools);
    expect(AUDIT.meta).toEqual(ORIGINAL.meta);
  });

  test("evaluation changes when an uploaded report drops a taken course", () => {
    const baseState = createDefaultState();
    expect(evaluatePlan(baseState).feasible).toBe(true);

    const majorTaken = ORIGINAL.taken.filter(
      (t) => TAKEN_LABELS[t.code]?.[0]?.section !== "minor" && t.code !== "MATH 3280",
    );
    const minorTaken = ORIGINAL.taken.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section === "minor");
    const override = buildAuditOverride([
      source("m", "ce.pdf", {
        kind: "major",
        program: "Computer Engineering BSCpE",
        taken: majorTaken,
        pools: basePools("major"),
        warnings: [],
      }),
      source("n", "art.pdf", {
        kind: "minor",
        program: "Arts in Media Minor",
        taken: minorTaken,
        pools: basePools("minor"),
        warnings: [],
      }),
    ]);

    applyAuditOverride(override);
    const evaluation = evaluatePlan(baseState);
    expect(AUDIT.taken.some((t) => t.code === "MATH 3280")).toBe(false);
    expect(evaluation.feasible).toBe(false);
    expect(evaluation.issues.length).toBeGreaterThan(0);
    expect(evaluation.issues.some((i) => /MATH 3280/.test(i.message))).toBe(true);
  });

  test("a newer audit reconciles planned copies of newly taken courses", () => {
    const baseState = createDefaultState();
    const slotId = Object.keys(baseState.slots).find((id) => baseState.slots[id].course === "EE 2006");
    expect(slotId).toBeDefined();
    const withExtra = planReducer(baseState, { type: "addExtra", code: "EE 2006", term: "SP2029" });
    expect(withExtra.extras).toHaveLength(1);

    const majorTaken = ORIGINAL.taken
      .filter((t) => TAKEN_LABELS[t.code]?.[0]?.section !== "minor")
      .concat([row("EE 2006", "SP27", "A", { inProgress: true, title: "Electrical Circuit Analysis" })]);
    const minorTaken = ORIGINAL.taken.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section === "minor");
    const override = buildAuditOverride([
      source("m", "ce.pdf", {
        kind: "major",
        program: "Computer Engineering BSCpE",
        taken: majorTaken,
        pools: basePools("major"),
        warnings: [],
      }),
      source("n", "art.pdf", {
        kind: "minor",
        program: "Arts in Media Minor",
        taken: minorTaken,
        pools: basePools("minor"),
        warnings: [],
      }),
    ]);
    applyAuditOverride(override);

    const reconciled = planReducer(withExtra, {
      type: "removeTakenFromPlan",
      codes: override.taken.map((t) => t.code),
    });
    expect(reconciled.slots[slotId!]).toMatchObject({ course: null, hidden: true });
    expect(reconciled.extras).toHaveLength(0);
    const evaluation = evaluatePlan(reconciled);
    expect(evaluation.issues.some((i) => i.kind === "duplicate")).toBe(false);
    expect(evaluation.feasible).toBe(true);
  });
});

describe("localStorage persistence", () => {
  test("saves, reads, restores and clears an override; rejects invalid payloads", () => {
    const uninstall = installFakeStorage();
    try {
      const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
      const override = buildAuditOverride([source("1", "major.pdf", major)]);

      expect(readStoredAudit()).toBeNull();
      saveStoredAudit(override);
      const storedRaw = localStorage.getItem(AUDIT_STORAGE_KEY);
      expect(storedRaw).toContain("major.pdf");
      expect(JSON.parse(storedRaw!).version).toBe(2);
      expect(JSON.parse(storedRaw!).taken).toBeUndefined();
      expect(readStoredAudit()).toEqual(override);

      restoreBundledAudit();
      const restored = restoreStoredAudit();
      expect(restored).toEqual(override);
      expect(AUDIT.taken).toEqual(override.taken);

      localStorage.setItem(AUDIT_STORAGE_KEY, "{not json");
      expect(readStoredAudit()).toBeNull();
      expect(localStorage.getItem(AUDIT_STORAGE_KEY)).toBeNull();

      clearStoredAudit();
      expect(readStoredAudit()).toBeNull();
    } finally {
      uninstall();
    }
  });

  test("malformed generic requirement fields are rejected", () => {
    const uninstall = installFakeStorage();
    try {
      const genericMajor: ParsedReport = {
        kind: "major",
        program: "Biology BA - Life Sciences",
        taken: [row("BIOL 1011", "F 25", "A")],
        pools: { "gen-1:0": ["BIOL 1011"] },
        warnings: [],
        format: "generic",
        requirements: [
          {
            id: "gen-1",
            label: "Biology Core",
            section: "major",
            poolKeys: ["gen-1:0"],
            count: 1,
            description: "Needs 1 course.",
          },
        ],
      };
      const override = buildAuditOverride([source("1", "bio.pdf", genericMajor)]);
      saveStoredAudit(override);
      const base = JSON.parse(localStorage.getItem(AUDIT_STORAGE_KEY)!);
      const patches = [{ kind: "bogus" }, { codes: "WRIT 1120" }, { excludeSubjects: {} }];
      for (const patch of patches) {
        const payload = clone(base);
        payload.sources[0].report.requirements[0] = {
          ...payload.sources[0].report.requirements[0],
          ...patch,
        };
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(payload));
        expect(readStoredAudit()).toBeNull();
        expect(localStorage.getItem(AUDIT_STORAGE_KEY)).toBeNull();
      }
    } finally {
      uninstall();
    }
  });

  test("malformed or incomplete stored overrides fail safely and are cleared", () => {
    const uninstall = installFakeStorage();
    try {
      const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
      const override = buildAuditOverride([source("1", "major.pdf", major)]);
      saveStoredAudit(override);
      const base = JSON.parse(localStorage.getItem(AUDIT_STORAGE_KEY)!);
      const badPools = { ...base.sources[0].report.pools };
      delete badPools["ORALCOMM:0"];
      const badTaken = [{ code: "CS 2500", term: "SP27", credits: 4, inProgress: false, title: "x" }];

      const badPayloads = [
        { version: 1, loadedAt: base.loadedAt, sources: base.sources },
        { ...base, sources: [null] },
        { ...base, sources: [base.sources[0], base.sources[0]] },
        { ...base, sources: [] },
        { ...base, loadedAt: "not-a-date" },
        { ...base, sources: [{ ...base.sources[0], report: { ...base.sources[0].report, taken: badTaken } }] },
        { ...base, sources: [{ ...base.sources[0], report: { ...base.sources[0].report, pools: badPools } }] },
        { ...base, sources: [{ ...base.sources[0], report: { ...base.sources[0].report, warnings: [1] } }] },
      ];
      for (const payload of badPayloads) {
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(payload));
        expect(readStoredAudit()).toBeNull();
        expect(localStorage.getItem(AUDIT_STORAGE_KEY)).toBeNull();
      }

      // A corrupted override must never break startup: bundled data is kept.
      localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify({ ...base, sources: [null] }));
      expect(() => restoreStoredAudit()).not.toThrow();
      expect(restoreStoredAudit()).toBeNull();
      expect(AUDIT.taken).toEqual(ORIGINAL.taken);
    } finally {
      uninstall();
    }
  });
});
