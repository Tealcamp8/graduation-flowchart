import { describe, expect, test } from "bun:test";
import type { ScheduleBuilderData } from "./availability";
import {
  availabilityFilterOptions,
  availabilityScopeForTerm,
  availabilitySortScore,
  courseLevelOf,
  courseMatchesQuery,
  deliveryFilterOptions,
  disciplineOptions,
  levelOptions,
  matchesAvailabilityFilter,
  matchesDeliveryFilter,
  matchesDiscipline,
  matchesLevel,
  sortCourses,
} from "./courseFilters";

const DATA: ScheduleBuilderData = {
  source: "schedulebuilder.umn.edu",
  institution: "UMNDL",
  campus: "UMNDL",
  fetchedAt: "2026-01-15T12:00:00+00:00",
  note: "test snapshot",
  terms: {
    SP2027: {
      termCode: "1273",
      courses: {
        "MATH 1296": {
          sections: 4,
          open: 4,
          waitlist: 0,
          closed: 0,
          online: 2,
          onlineOpen: 2,
          inPerson: 2,
          inPersonOpen: 2,
        },
        "EE 2111": {
          sections: 3,
          open: 0,
          waitlist: 3,
          closed: 0,
          online: 0,
          onlineOpen: 0,
          inPerson: 3,
          inPersonOpen: 0,
        },
        "CS 1151": {
          sections: 2,
          open: 0,
          waitlist: 0,
          closed: 2,
          online: 2,
          onlineOpen: 0,
          inPerson: 0,
          inPersonOpen: 0,
        },
        "CS 1612": {
          sections: 1,
          open: 1,
          waitlist: 0,
          closed: 0,
          online: 1,
          onlineOpen: 1,
          inPerson: 0,
          inPersonOpen: 0,
        },
      },
    },
    SU2027: {
      termCode: "1275",
      courses: {
        "MATH 1296": {
          sections: 1,
          open: 1,
          waitlist: 0,
          closed: 0,
          online: 1,
          onlineOpen: 1,
          inPerson: 0,
          inPersonOpen: 0,
        },
        "ART 1001": {
          sections: 1,
          open: 0,
          waitlist: 1,
          closed: 0,
          online: 0,
          onlineOpen: 0,
          inPerson: 1,
          inPersonOpen: 0,
        },
      },
    },
  },
};

const SPRING = availabilityScopeForTerm("SP2027", DATA);
const SUMMER = availabilityScopeForTerm("SU2027", DATA);
const FALL = availabilityScopeForTerm("F2027", DATA);
const PUBLISHED = availabilityScopeForTerm(null, DATA);

describe("availability filter scopes", () => {
  test("detects exact, catalog-only and published-term scopes", () => {
    expect(SPRING).toEqual({ kind: "term", term: "SP2027", covered: true });
    expect(FALL).toEqual({ kind: "term", term: "F2027", covered: false });
    expect(PUBLISHED).toEqual({ kind: "published" });
  });

  test("labels options for each scope", () => {
    expect(availabilityFilterOptions(SPRING).map((o) => o.label)).toEqual([
      "All availability",
      "Offered in Spring 2027",
      "Open sections in Spring 2027",
      "Waitlist only in Spring 2027",
      "No open seats in Spring 2027",
      "Not offered in Spring 2027",
    ]);
    const fallLabels = availabilityFilterOptions(FALL).map((o) => o.label);
    expect(fallLabels).toContain("Offered in Fall 2027 (catalog pattern)");
    expect(fallLabels).toContain("Not offered in Fall 2027 (catalog pattern)");
    expect(fallLabels).toContain("Open sections (published terms)");
    const publishedLabels = availabilityFilterOptions(PUBLISHED).map((o) => o.label);
    expect(publishedLabels).toContain("Offered in a published term");
    expect(publishedLabels).toContain("Not offered in published terms");
  });
});

describe("availability filters", () => {
  test("filters an exact ScheduleBuilder term", () => {
    expect(matchesAvailabilityFilter("MATH 1296", "open", SPRING, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("EE 2111", "open", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("EE 2111", "waitlist", SPRING, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "waitlist", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("CS 1151", "waitlist", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("CS 1151", "no-open", SPRING, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "no-open", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("EE 2111", "offered", SPRING, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("HIST 1099", "offered", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("HIST 1099", "not-offered", SPRING, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "not-offered", SPRING, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("HIST 1099", "all", SPRING, DATA)).toBe(true);
  });

  test("filters across published ScheduleBuilder terms", () => {
    expect(matchesAvailabilityFilter("MATH 1296", "open", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("CS 1151", "open", PUBLISHED, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("ART 1001", "waitlist", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("EE 2111", "waitlist", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "waitlist", PUBLISHED, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("CS 1151", "no-open", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "no-open", PUBLISHED, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("ART 1001", "offered", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("HIST 1099", "not-offered", PUBLISHED, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("ART 1001", "not-offered", PUBLISHED, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("ART 1001", "waitlist", SUMMER, DATA)).toBe(true);
  });

  test("uses catalog typical offering for uncovered terms", () => {
    expect(matchesAvailabilityFilter("EE 4311", "offered", FALL, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("EE 4311", "not-offered", FALL, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("ART 1001", "offered", FALL, DATA)).toBe(false);
    expect(matchesAvailabilityFilter("ART 1001", "not-offered", FALL, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("MATH 1296", "open", FALL, DATA)).toBe(true);
    expect(matchesAvailabilityFilter("CS 1151", "open", FALL, DATA)).toBe(false);
  });
});

describe("delivery filters", () => {
  test("labels options for covered and published scopes", () => {
    expect(deliveryFilterOptions(SPRING).map((o) => o.label)).toEqual([
      "All delivery modes",
      "Online in Spring 2027",
      "In person in Spring 2027",
      "Not online in Spring 2027",
    ]);
    expect(deliveryFilterOptions(SUMMER).map((o) => o.label)).toContain("Online in Summer 2027");
    expect(deliveryFilterOptions(FALL).map((o) => o.label)).toContain("Online (published terms)");
    expect(deliveryFilterOptions(PUBLISHED).map((o) => o.label)).toContain("In person (published terms)");
  });

  test("filters online and in-person sections in an exact term", () => {
    expect(matchesDeliveryFilter("MATH 1296", "online", SPRING, DATA)).toBe(true);
    expect(matchesDeliveryFilter("EE 2111", "online", SPRING, DATA)).toBe(false);
    expect(matchesDeliveryFilter("CS 1151", "online", SPRING, DATA)).toBe(true);
    expect(matchesDeliveryFilter("MATH 1296", "in-person", SPRING, DATA)).toBe(true);
    expect(matchesDeliveryFilter("CS 1151", "in-person", SPRING, DATA)).toBe(false);
    expect(matchesDeliveryFilter("EE 2111", "not-online", SPRING, DATA)).toBe(true);
    expect(matchesDeliveryFilter("MATH 1296", "not-online", SPRING, DATA)).toBe(false);
    expect(matchesDeliveryFilter("HIST 1099", "online", SPRING, DATA)).toBe(false);
    expect(matchesDeliveryFilter("HIST 1099", "not-online", SPRING, DATA)).toBe(false);
    expect(matchesDeliveryFilter("MATH 1296", "all", SPRING, DATA)).toBe(true);
  });

  test("filters delivery across published terms for bank and other terms", () => {
    expect(matchesDeliveryFilter("MATH 1296", "online", PUBLISHED, DATA)).toBe(true);
    expect(matchesDeliveryFilter("MATH 1296", "in-person", PUBLISHED, DATA)).toBe(true);
    expect(matchesDeliveryFilter("CS 1612", "online", PUBLISHED, DATA)).toBe(true);
    expect(matchesDeliveryFilter("CS 1612", "in-person", PUBLISHED, DATA)).toBe(false);
    expect(matchesDeliveryFilter("EE 2111", "not-online", PUBLISHED, DATA)).toBe(true);
    expect(matchesDeliveryFilter("CS 1151", "not-online", PUBLISHED, DATA)).toBe(false);
    expect(matchesDeliveryFilter("HIST 1099", "not-online", PUBLISHED, DATA)).toBe(false);
    expect(matchesDeliveryFilter("CS 1612", "online", FALL, DATA)).toBe(true);
    expect(matchesDeliveryFilter("MATH 1296", "in-person", FALL, DATA)).toBe(true);
  });
});

describe("course level filters", () => {
  test("reads course level from the catalog number", () => {
    expect(courseLevelOf("CS 1151")).toBe("1000");
    expect(courseLevelOf("MATH 1296")).toBe("1000");
    expect(courseLevelOf("MATH 3355")).toBe("3000");
    expect(courseLevelOf("EE 4311")).toBe("4000");
    expect(courseLevelOf("CS 8993")).toBe("8000");
    expect(courseLevelOf("GRAD 999")).toBe("other");
    expect(courseLevelOf("CS 98")).toBe("other");
  });

  test("lists course levels with counts in ascending order", () => {
    const options = levelOptions(["MATH 3355", "CS 1151", "ART 1001", "CS 1612", "ART 901", "EE 4311"]);
    expect(options).toEqual([
      { value: "all", label: "All course levels" },
      { value: "1000", label: "1000 level (3)" },
      { value: "3000", label: "3000 level (1)" },
      { value: "4000", label: "4000 level (1)" },
      { value: "other", label: "Other (1)" },
    ]);
  });

  test("matches one course level or all levels", () => {
    expect(matchesLevel("CS 1151", "1000")).toBe(true);
    expect(matchesLevel("CS 1151", "3000")).toBe(false);
    expect(matchesLevel("CS 1151", "all")).toBe(true);
    expect(matchesLevel("CS 98", "other")).toBe(true);
  });
});

describe("discipline filters", () => {
  test("lists subjects with counts in alphabetical order", () => {
    const options = disciplineOptions(["MATH 1296", "ART 1001", "CS 1151", "CS 1612"]);
    expect(options).toEqual([
      { value: "all", label: "All disciplines" },
      { value: "ART", label: "ART (1)" },
      { value: "CS", label: "CS (2)" },
      { value: "MATH", label: "MATH (1)" },
    ]);
  });

  test("matches one discipline or all disciplines", () => {
    expect(matchesDiscipline("CS 1151", "CS")).toBe(true);
    expect(matchesDiscipline("CS 1151", "MATH")).toBe(false);
    expect(matchesDiscipline("CS 1151", "all")).toBe(true);
  });
});

describe("sorting courses", () => {
  test("sorts by exact-term availability, open seats first", () => {
    const sorted = sortCourses(["EE 2111", "CS 1151", "MATH 1296", "HIST 1099"], "availability", SPRING, DATA);
    expect(sorted).toEqual(["MATH 1296", "EE 2111", "CS 1151", "HIST 1099"]);
    expect(availabilitySortScore("MATH 1296", SPRING, DATA)).toBe(304);
    expect(availabilitySortScore("MATH 1296", SPRING, DATA)).toBeGreaterThan(
      availabilitySortScore("EE 2111", SPRING, DATA),
    );
  });

  test("sorts by published-term availability", () => {
    const sorted = sortCourses(
      ["CS 1151", "ART 1001", "HIST 1099", "EE 2111", "MATH 1296"],
      "availability",
      PUBLISHED,
      DATA,
    );
    expect(sorted).toEqual(["MATH 1296", "EE 2111", "ART 1001", "CS 1151", "HIST 1099"]);
  });

  test("sorts uncovered terms by catalog pattern, then published availability", () => {
    const sorted = sortCourses(["ART 1001", "EE 4311"], "availability", FALL, DATA);
    expect(sorted).toEqual(["EE 4311", "ART 1001"]);
  });

  test("sorts by discipline, then numeric course number", () => {
    const codes = ["MATH 1296", "CS 1612", "ART 1001", "CS 1151"];
    expect(sortCourses(codes, "discipline", PUBLISHED, DATA)).toEqual([
      "ART 1001",
      "CS 1151",
      "CS 1612",
      "MATH 1296",
    ]);
    expect(sortCourses(codes, "default", PUBLISHED, DATA)).toEqual(codes);
    expect(codes).toEqual(["MATH 1296", "CS 1612", "ART 1001", "CS 1151"]);
  });

  test("sorts by priority: required prerequisites, then multi-requirement courses", () => {
    const sorted = sortCourses(["PHIL 3222", "PHIL 3242", "EE 2111"], "priority", PUBLISHED, DATA);
    expect(sorted).toEqual(["EE 2111", "PHIL 3242", "PHIL 3222"]);
  });

  test("sorts by course level, then course code", () => {
    const codes = ["MATH 3355", "CS 1612", "ART 901", "CS 1151", "ART 1001", "EE 4311"];
    expect(sortCourses(codes, "level", PUBLISHED, DATA)).toEqual([
      "ART 1001",
      "CS 1151",
      "CS 1612",
      "MATH 3355",
      "EE 4311",
      "ART 901",
    ]);
  });
});

describe("course search", () => {
  test("matches code, title and availability text", () => {
    expect(courseMatchesQuery("MATH 1296", "calculus", DATA)).toBe(true);
    expect(courseMatchesQuery("MATH 1296", "math 1296", DATA)).toBe(true);
    expect(courseMatchesQuery("MATH 1296", "summer 2027 open", DATA)).toBe(true);
    expect(courseMatchesQuery("MATH 1296", "online", DATA)).toBe(true);
    expect(courseMatchesQuery("MATH 1296", "not-a-match", DATA)).toBe(false);
    expect(courseMatchesQuery("MATH 1296", "   ", DATA)).toBe(true);
  });
});
