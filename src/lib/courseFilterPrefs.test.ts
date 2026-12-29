import { afterEach, describe, expect, test } from "bun:test";
import { availabilityScopeForTerm, PUBLISHED_AVAILABILITY_SCOPE } from "./courseFilters";
import {
  cleanCourseFilterPrefs,
  COURSE_FILTER_STORAGE_KEY,
  DEFAULT_COURSE_FILTER_PREFS,
  fitCourseFilterPrefs,
  loadCourseFilterPrefs,
  saveCourseFilterPrefs,
} from "./courseFilterPrefs";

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
  delete (globalThis as Record<string, unknown>).localStorage;
});

describe("course filter preferences", () => {
  test("loads defaults and saves the last chosen filters", () => {
    const cleanup = installFakeStorage();
    try {
      expect(loadCourseFilterPrefs()).toEqual(DEFAULT_COURSE_FILTER_PREFS);
      const chosen = {
        discipline: "CS",
        level: "4000" as const,
        delivery: "online" as const,
        availability: "open" as const,
        sort: "availability" as const,
      };
      saveCourseFilterPrefs(chosen);
      expect(loadCourseFilterPrefs()).toEqual(chosen);
      expect(JSON.parse(localStorage.getItem(COURSE_FILTER_STORAGE_KEY)!)).toEqual(chosen);
    } finally {
      cleanup();
    }
  });

  test("bad saved data falls back to valid or default values", () => {
    const cleanup = installFakeStorage();
    try {
      localStorage.setItem(COURSE_FILTER_STORAGE_KEY, "{not json");
      expect(loadCourseFilterPrefs()).toEqual(DEFAULT_COURSE_FILTER_PREFS);

      localStorage.setItem(
        COURSE_FILTER_STORAGE_KEY,
        JSON.stringify({ discipline: 42, level: "bad", delivery: "bad", availability: "bad", sort: "bad" }),
      );
      expect(loadCourseFilterPrefs()).toEqual(DEFAULT_COURSE_FILTER_PREFS);

      expect(
        cleanCourseFilterPrefs({ discipline: "MATH", level: "5000", delivery: "online", availability: "open", sort: "level" }),
      ).toEqual({
        discipline: "MATH",
        level: "5000",
        delivery: "online",
        availability: "open",
        sort: "level",
      });
    } finally {
      cleanup();
    }
  });

  test("drops discipline and level choices missing from the current picker", () => {
    const saved = {
      discipline: "EE",
      level: "9000" as const,
      delivery: "online" as const,
      availability: "open" as const,
      sort: "level" as const,
    };
    const fitted = fitCourseFilterPrefs(saved, ["CS 1151", "CS 2531"], availabilityScopeForTerm("F2027"));
    expect(fitted).toEqual({
      discipline: "all",
      level: "all",
      delivery: "online",
      availability: "open",
      sort: "level",
    });
  });

  test("keeps valid choices for a matching pool and scope", () => {
    const saved = {
      discipline: "EE",
      level: "3000" as const,
      delivery: "in-person" as const,
      availability: "offered" as const,
      sort: "discipline" as const,
    };
    expect(
      fitCourseFilterPrefs(saved, ["EE 2111", "EE 3111"], PUBLISHED_AVAILABILITY_SCOPE),
    ).toEqual(saved);
  });
});
