import { describe, expect, test } from "bun:test";
import {
  UMD_SAMPLE_PLANS,
  UMD_SAMPLE_PLANS_SOURCE,
  findSamplePlan,
  normalizeProgramName,
  scoreSamplePlanMatch,
} from "./samplePlans";

describe("UMD Duluth sample plans", () => {
  test("bundles the plans fetched from sampleplan.umn.edu", () => {
    expect(UMD_SAMPLE_PLANS_SOURCE).toBe("https://sampleplan.umn.edu/duluth-sample-plans");
    expect(UMD_SAMPLE_PLANS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(UMD_SAMPLE_PLANS.map((plan) => plan.id)).size).toBe(UMD_SAMPLE_PLANS.length);
    for (const plan of UMD_SAMPLE_PLANS) {
      expect(plan.title.length).toBeGreaterThan(0);
      expect(plan.terms.length).toBeGreaterThan(0);
      expect(plan.sheet).toContain("docs.google.com/spreadsheets");
      expect(plan.terms.some((term) => term.courses.length > 0)).toBe(true);
    }

    const biology = UMD_SAMPLE_PLANS.find((plan) => plan.title === "Biology B.A. - Life Sciences");
    expect(biology).toBeDefined();
    expect(biology!.terms).toHaveLength(8);
    expect(biology!.terms[0].courses.some((row) => row.code === "BIOL 1011")).toBe(true);
    expect(biology!.terms.some((term) => term.courses.some((row) => row.code === null && row.label.includes("LE")))).toBe(
      true,
    );

    const accounting = UMD_SAMPLE_PLANS.find((plan) => plan.title === "Accounting B.Acc.");
    expect(accounting).toBeDefined();
    expect(accounting!.terms).toHaveLength(8);
    expect(accounting!.terms.some((term) => term.courses.some((row) => row.code === "ACCT 3101"))).toBe(true);
  });

  test("matches the two example APAS program names and ignores unrelated names", () => {
    expect(normalizeProgramName("Biology BA - Life Sciences")).toBe("biology ba life sciences");
    expect(normalizeProgramName("Accounting BAcc - Pre-Major")).toBe("accounting bacc");
    expect(findSamplePlan("Biology BA - Life Sciences")?.title).toBe("Biology B.A. - Life Sciences");
    expect(findSamplePlan("Accounting BAcc - Pre-Major")?.title).toBe("Accounting B.Acc.");
    expect(findSamplePlan("Computer Engineering BSCpE")?.title).toBe("Computer Engineering B.S.Cp.E.");
    expect(findSamplePlan("Underwater Basket Weaving BA")).toBeNull();
  });

  test("respects degree type and prefers the standard plan over study-abroad variants", () => {
    expect(scoreSamplePlanMatch("Biology BA - Life Sciences", "Biology B.S. - Ecology, Evolution, and the Environment")).toBe(0);
    expect(findSamplePlan("Anthropology BA")?.title).toBe("Anthropology B.A.");
    expect(findSamplePlan("Spanish Studies BA - Study Abroad (one term)")?.title).toContain("Study Abroad");
  });

  test("every bundled plan title resolves back to itself", () => {
    for (const plan of UMD_SAMPLE_PLANS) {
      expect(findSamplePlan(plan.title)?.title).toBe(plan.title);
    }
  });
});
