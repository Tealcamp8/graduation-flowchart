import { describe, expect, test } from "bun:test";
import {
  coursePriorityScore,
  isRequiredPrereq,
  requiredPrereqScore,
  requirementCoverageCount,
} from "./priorities";

describe("course priority helpers", () => {
  test("finds prerequisites for required courses, including chains", () => {
    expect(isRequiredPrereq("EE 2006")).toBe(true);
    expect(isRequiredPrereq("EE 2111")).toBe(true);
    expect(isRequiredPrereq("MATH 1296")).toBe(true);
    expect(isRequiredPrereq("ART 1013")).toBe(true);
    expect(isRequiredPrereq("PHIL 3222")).toBe(false);
    expect(requiredPrereqScore("EE 2006")).toBeGreaterThan(requiredPrereqScore("MATH 1296"));
  });

  test("counts multiple requirements and scores prerequisites first", () => {
    expect(requirementCoverageCount("PHIL 3242")).toBe(2);
    expect(requirementCoverageCount("PHIL 3222")).toBe(1);
    expect(coursePriorityScore("EE 2111")).toBeGreaterThan(coursePriorityScore("PHIL 3242"));
    expect(coursePriorityScore("PHIL 3242")).toBeGreaterThan(coursePriorityScore("PHIL 3222"));
    expect(coursePriorityScore("PHIL 3242", 3)).toBeGreaterThan(coursePriorityScore("PHIL 3242"));
  });
});
