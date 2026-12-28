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
} from "./auditStore";
import type { ParsedSource } from "./auditStore";
import { REQUIRED_MAJOR_POOLS, REQUIRED_MINOR_POOLS } from "./apasParser";
import type { ParsedReport, ReportKind } from "./apasParser";
import { AUDIT, TAKEN_LABELS } from "./curriculum";
import { createDefaultState } from "./state";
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

    expect(override.version).toBe(1);
    expect(override.sources).toEqual([
      { name: "major.pdf", kind: "major" },
      { name: "minor.pdf", kind: "minor" },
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
    expect(override.sources).toEqual([{ name: "major.pdf", kind: "major" }]);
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
    const majorPools = Object.fromEntries(REQUIRED_MAJOR_POOLS.map((k) => [k, [...ORIGINAL.pools[k]]]));
    const minorPools = Object.fromEntries(REQUIRED_MINOR_POOLS.map((k) => [k, [...ORIGINAL.pools[k]]]));
    const override = buildAuditOverride([
      source("m", "ce.pdf", {
        kind: "major",
        program: "Computer Engineering BSCpE",
        taken: majorTaken,
        pools: majorPools,
        warnings: [],
      }),
      source("n", "art.pdf", {
        kind: "minor",
        program: "Arts in Media Minor",
        taken: minorTaken,
        pools: minorPools,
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
});

describe("localStorage persistence", () => {
  test("saves, reads, restores and clears an override; rejects invalid payloads", () => {
    const uninstall = installFakeStorage();
    try {
      const major = makeReport("major", "MAJOR", [row("CS 2500", "SP27", "A", { inProgress: true })]);
      const override = buildAuditOverride([source("1", "major.pdf", major)]);

      expect(readStoredAudit()).toBeNull();
      saveStoredAudit(override);
      expect(localStorage.getItem(AUDIT_STORAGE_KEY)).toContain("major.pdf");
      expect(readStoredAudit()).toEqual(override);

      restoreBundledAudit();
      const restored = restoreStoredAudit();
      expect(restored).toEqual(override);
      expect(AUDIT.taken).toEqual(override.taken);

      localStorage.setItem(AUDIT_STORAGE_KEY, "{not json");
      expect(readStoredAudit()).toBeNull();
      localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify({ version: 1, sources: [], taken: [], pools: {} }));
      expect(readStoredAudit()).toBeNull();

      clearStoredAudit();
      expect(readStoredAudit()).toBeNull();
    } finally {
      uninstall();
    }
  });
});
