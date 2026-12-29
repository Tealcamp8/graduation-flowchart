import { describe, expect, test } from "bun:test";
import {
  availabilityCompactText,
  availabilityFor,
  availabilitySourceText,
  availabilityStatusText,
  availabilitySummaryText,
  deliveryLabel,
  scheduleBuilderCheckUrl,
  scheduleBuilderPreload,
  scheduleBuilderTermUrl,
  SCHEDULE_BUILDER,
} from "./availability";
import type { ScheduleBuilderData } from "./availability";
import { computeTermDragInfos } from "./dragTargets";
import { AUDIT, courseInfo } from "./curriculum";
import { createDefaultState, planReducer } from "./state";
import { courseAllowsTerm, evaluatePlan, offeringAllowsTerm } from "./validate";

const sampleData: ScheduleBuilderData = {
  source: "schedulebuilder.umn.edu",
  institution: "UMNDL",
  campus: "UMNDL",
  fetchedAt: "2026-12-28T12:00:00+00:00",
  note: "test snapshot",
  terms: {
    SP2027: {
      termCode: "1273",
      courseIds: { "ART 1001": 1182, "WRIT 1120": 116 },
      courses: {
        "ART 1001": {
          sections: 2,
          open: 1,
          waitlist: 1,
          closed: 0,
          online: 1,
          onlineOpen: 1,
          inPerson: 1,
          inPersonOpen: 0,
        },
        "WRIT 1120": {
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
    SU2027: {
      termCode: "1275",
      courseIds: { "ART 1001": 1182 },
      courses: {
        "ART 1001": {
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
  },
};

describe("ScheduleBuilder availability helpers", () => {
  test("reads exact term availability and reports missing or uncovered terms", () => {
    expect(availabilityFor("ART 1001", "SP2027", sampleData)).toMatchObject({
      term: "SP2027",
      termCode: "1273",
      offered: true,
      sections: 2,
      open: 1,
      waitlist: 1,
      closed: 0,
    });
    expect(availabilityFor("ECON 1022", "SP2027", sampleData)).toMatchObject({
      offered: false,
      sections: 0,
    });
    expect(availabilityFor("ART 1001", "F2027", sampleData)).toBeNull();
  });

  test("formats card labels and compact summaries", () => {
    expect(availabilityStatusText("ART 1001", "SP2027", sampleData)).toBe(
      "Spring 2027 · 1 of 2 sections open (1 waitlisted) · 1 of 2 sections online",
    );
    expect(availabilityStatusText("ART 1001", "SU2027", sampleData)).toBe(
      "Summer 2027 · 1 section open · online",
    );
    expect(availabilityStatusText("ECON 1022", "SU2027", sampleData)).toBe(
      "Summer 2027 · not offered",
    );
    expect(availabilityStatusText("ART 1001", "F2027", sampleData)).toBeNull();
    expect(availabilityCompactText("ART 1001", sampleData)).toBe(
      "ScheduleBuilder: Spring 2027: 1/2 open · 1/2 online · Summer 2027: 1/1 open · online",
    );
    expect(availabilitySummaryText("ART 1001", sampleData)).toContain("UMD ScheduleBuilder (2026-12-28");
    expect(availabilitySummaryText("ART 1001", sampleData)).toContain(
      "Spring 2027: 1 open, 1 waitlisted, 0 closed of 2 sections; 1 online, 1 in person",
    );
    expect(availabilitySummaryText("ART 1001", sampleData)).toContain(
      "Summer 2027: 1 open, 0 waitlisted, 0 closed of 1 section; all online",
    );
    expect(availabilitySourceText(sampleData)).toBe(
      "Course availability checked against UMD ScheduleBuilder for Spring 2027, Summer 2027 (fetched 2026-12-28). Other terms use catalog typical offering terms.",
    );
  });

  test("builds ScheduleBuilder links only for published terms", () => {
    expect(scheduleBuilderTermUrl("SP2027", sampleData)).toBe(
      "https://schedulebuilder.umn.edu/#redirect/UMNDL/explore/2027Spring/",
    );
    expect(scheduleBuilderCheckUrl("MATH 1296", "SU2027", sampleData)).toBe(
      "https://schedulebuilder.umn.edu/#redirect/UMNDL/explore/2027Summer/MATH/1296/",
    );
    expect(scheduleBuilderTermUrl("F2027", sampleData)).toBeNull();
    expect(scheduleBuilderCheckUrl("MATH 1296", "F2027", sampleData)).toBeNull();
    expect(scheduleBuilderPreload("SP2027", ["ART 1001", "WRIT 1120", "ART 1001"], sampleData)).toEqual({
      url: "https://schedulebuilder.umn.edu/preload/UMNDL/1273/1182,116",
      codes: ["ART 1001", "WRIT 1120"],
      skipped: [],
    });
    expect(scheduleBuilderPreload("SP2027", ["ART 1001", "ECON 1022", "ECON 1022"], sampleData)).toEqual({
      url: "https://schedulebuilder.umn.edu/preload/UMNDL/1273/1182",
      codes: ["ART 1001"],
      skipped: ["ECON 1022"],
    });
    expect(scheduleBuilderPreload("SP2027", ["ECON 1022"], sampleData)).toBeNull();
    expect(scheduleBuilderPreload("SP2027", [], sampleData)).toBeNull();
    expect(scheduleBuilderPreload("F2027", ["ART 1001"], sampleData)).toBeNull();
  });

  test("waitlisted-only and closed sections have clear labels", () => {
    expect(availabilityStatusText("WRIT 1120", "SP2027", sampleData)).toBe(
      "Spring 2027 · no open seats (1 waitlisted) · in person",
    );
    const closedData: ScheduleBuilderData = {
      ...sampleData,
      terms: {
        SP2027: {
          termCode: "1273",
          courses: {
            "WRIT 1120": {
              sections: 2,
              open: 0,
              waitlist: 0,
              closed: 2,
              online: 0,
              onlineOpen: 0,
              inPerson: 2,
              inPersonOpen: 0,
            },
          },
        },
      },
    };
    expect(availabilityStatusText("WRIT 1120", "SP2027", closedData)).toBe(
      "Spring 2027 · no open sections · in person",
    );
    expect(deliveryLabel({ sections: 3, open: 1, waitlist: 0, closed: 2, online: 0, inPerson: 0 })).toBe(
      "not online",
    );
    expect(deliveryLabel({ sections: 3, open: 1, waitlist: 0, closed: 2, online: 3, inPerson: 0 })).toBe(
      "online",
    );
  });
});

describe("ScheduleBuilder data in the logic engine", () => {
  test("the bundled snapshot has the expected source and covers Summer 2027", () => {
    expect(SCHEDULE_BUILDER.source).toBe("schedulebuilder.umn.edu");
    expect(SCHEDULE_BUILDER.institution).toBe("UMNDL");
    expect(Object.keys(SCHEDULE_BUILDER.terms)).toContain("SU2027");
    expect(Object.keys(SCHEDULE_BUILDER.terms).length).toBeGreaterThan(0);
    for (const termData of Object.values(SCHEDULE_BUILDER.terms)) {
      expect(Object.keys(termData.courseIds ?? {}).sort()).toEqual(Object.keys(termData.courses).sort());
    }
  });

  test("the bundled snapshot records online and in-person sections", () => {
    const courses = Object.values(SCHEDULE_BUILDER.terms.SU2027.courses);
    expect(courses.some((info) => (info.online ?? 0) > 0)).toBe(true);
    expect(courses.some((info) => (info.inPerson ?? 0) > 0)).toBe(true);
    const onlineCode = Object.keys(SCHEDULE_BUILDER.terms.SU2027.courses).find(
      (code) => (SCHEDULE_BUILDER.terms.SU2027.courses[code].online ?? 0) > 0,
    );
    expect(onlineCode).toBeDefined();
    if (onlineCode) expect(availabilityStatusText(onlineCode, "SU2027")).toContain("online");
  });

  test("a course missing from ScheduleBuilder is blocked even when the catalog lists summer", () => {
    const summerLabel = (code: string) => courseInfo(code).offered;
    const missingInSummer = Object.keys(AUDIT.catalog)
      .filter((code) => !AUDIT.taken.some((t) => t.code === code))
      .find(
        (code) =>
          offeringAllowsTerm(summerLabel(code), "SU2027") === true &&
          availabilityFor(code, "SU2027")?.offered === false,
      );
    expect(missingInSummer).toBeDefined();
    if (!missingInSummer) return;

    expect(offeringAllowsTerm(summerLabel(missingInSummer), "SU2027")).toBe(true);
    expect(courseAllowsTerm(missingInSummer, "SU2027")).toBe(false);
    expect(availabilityStatusText(missingInSummer, "SU2027")).toBe("Summer 2027 · not offered");

    const base = planReducer(createDefaultState(), { type: "setInputs", patch: { includeSummer: true } });
    const baseEvaluation = evaluatePlan(base);
    const drag = computeTermDragInfos(
      base,
      baseEvaluation,
      { kind: "bank", code: missingInSummer },
      ["SU2027"],
    ).get("SU2027");
    expect(drag?.eligible).toBe(false);
    expect(drag?.reason).toBe("Not offered in this term. Try another term.");
    expect(drag?.checkCatalog).toBe(false);

    const state = planReducer(base, { type: "addExtra", code: missingInSummer, term: "SU2027" });
    const evaluation = evaluatePlan(state);
    expect(
      evaluation.errors.some(
        (e) =>
          e.kind === "offering" &&
          e.message.includes(missingInSummer) &&
          e.message.includes("ScheduleBuilder does not list it for Summer 2027"),
      ),
    ).toBe(true);
  });

  test("a course listed by ScheduleBuilder passes the Summer 2027 offering check", () => {
    const offeredInSummer = Object.keys(SCHEDULE_BUILDER.terms.SU2027?.courses ?? {})
      .filter((code) => SCHEDULE_BUILDER.terms.SU2027.courses[code].sections > 0)
      .find((code) => AUDIT.catalog[code] && !AUDIT.taken.some((t) => t.code === code));
    expect(offeredInSummer).toBeDefined();
    if (!offeredInSummer) return;
    expect(courseAllowsTerm(offeredInSummer, "SU2027")).toBe(true);
    const state = planReducer(createDefaultState(), { type: "setInputs", patch: { includeSummer: true } });
    const drag = computeTermDragInfos(
      state,
      evaluatePlan(state),
      { kind: "bank", code: offeredInSummer },
      ["SU2027"],
    ).get("SU2027");
    expect(drag?.reason).not.toBe("Not offered in this term. Try another term.");
    expect(drag?.checkCatalog).toBe(false);
  });
});
