import type { PrereqRule } from "./types";

/**
 * Prerequisite rules from the UMD Duluth catalog (course descriptions in the
 * supplied catalog export, plus the official BSCpE sample plan for courses
 * that were cut off in the export). "or instructor consent" wording is left
 * out: consent is always possible and cannot be checked by logic.
 *
 * Each rule is a list of groups. Every group must be satisfied by a course in
 * the plan (completed, in progress, or planned earlier). `concurrent: true`
 * means the group may also be taken in the same term.
 */
export const PREREQS: Record<string, PrereqRule> = {
  // ---- Computer Science -------------------------------------------------
  "CS 1622": {
    groups: [{ anyOf: ["CS 1612", "CS 1521"] }],
  },
  "CS 1632": {
    groups: [{ anyOf: ["CS 1622", "CS 1521"] }],
  },
  "CS 2521": {
    groups: [{ anyOf: ["CS 1622", "CS 1521"] }],
    note: "Catalog: CS 1521 or CS 1622 (C- or better).",
  },
  "CS 3111": {
    groups: [
      {
        anyOf: [
          "WRIT 3100",
          "WRIT 3110",
          "WRIT 3121",
          "WRIT 3130",
          "WRIT 3140",
          "WRIT 3150",
          "WRIT 3160",
          "ENGR 4001",
        ],
        note: "WRIT 31xx or ENGR 4001",
      },
    ],
    minCredits: 60,
    minCreditsNote: "60 credits",
  },
  "CS 4312": {
    groups: [
      { anyOf: ["CS 2521"] },
      { anyOf: ["CS 1632", "CS 2511"] },
      { anyOf: ["CS 2531", "MATH 3355"] },
    ],
    note: "CS 2521, (CS 1632 or CS 2511), and (CS 2531 or MATH 3355).",
  },
  "CS 4232": {
    groups: [
      { anyOf: ["CS 1632", "CS 2511"] },
      { anyOf: ["CS 2531", "MATH 3355"] },
      { anyOf: ["STAT 3611", "STAT 3411"] },
      { anyOf: ["MATH 3280", "MATH 3326"] },
    ],
    note: "(CS 1632 or CS 2511), (CS 2531 or MATH 3355), (STAT 3611 or STAT 3411), (MATH 3280 or MATH 3326).",
  },
  "CS 4332": {
    groups: [
      { anyOf: ["CS 2531"] },
      { anyOf: ["CS 1632", "CS 2511"] },
    ],
    note: "CS 2531 and (CS 1632 or CS 2511).",
  },

  // ---- Electrical Engineering -------------------------------------------
  "EE 2006": {
    groups: [
      { anyOf: ["PHYS 2015"], concurrent: true },
      { anyOf: ["MATH 3280"], concurrent: true },
    ],
    note: "PHYS 2015 and MATH 3280; both may be taken concurrently.",
  },
  "EE 2111": { groups: [{ anyOf: ["EE 2006"] }] },
  "EE 2212": { groups: [{ anyOf: ["EE 2006"] }] },
  "EE 2325": { groups: [{ anyOf: ["EE 1315"] }] },
  "EE 3151": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 3325": { groups: [{ anyOf: ["EE 2325"] }] },
  "EE 4305": { groups: [{ anyOf: ["EE 2325"] }] },
  "EE 4311": { groups: [{ anyOf: ["EE 2212"] }] },
  "EE 4321": { groups: [{ anyOf: ["EE 2325"] }] },
  "EE 4341": { groups: [{ anyOf: ["EE 2325"] }] },
  "EE 4371": { groups: [{ anyOf: ["EE 2325"] }] },
  "EE 4621": { groups: [{ anyOf: ["EE 2212"] }] },
  "EE 4742": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 4745": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 4746": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 4765": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 4151": { groups: [{ anyOf: ["EE 3151"] }] },
  "EE 4161": { groups: [{ anyOf: ["EE 3151"] }] },
  "EE 4171": { groups: [{ anyOf: ["EE 2111"] }] },
  "EE 4477": { groups: [{ anyOf: ["EE 3445"] }] },
  "EE 5479": {
    groups: [{ anyOf: ["EE 4477", "EE 5477"], concurrent: true }],
    note: "EE 4477 or EE 5477 (pre- or co-requisite).",
  },
  "EE 4801": { groups: [{ anyOf: ["EE 3151"] }] },
  "EE 4899": {
    groups: [{ anyOf: ["WRIT 3130"] }],
    note: "WRIT 3130 plus department consent.",
  },
  "EE 4951": {
    groups: [{ anyOf: ["WRIT 3130"], concurrent: true }],
    note: "WRIT 3130 previous or concurrent, plus department consent.",
  },
  "EE 4999": {
    groups: [{ anyOf: ["EE 4899"] }],
    note: "EE 4899 plus instructor consent.",
  },

  // ---- Math, Statistics, Writing ---------------------------------------
  "MATH 1297": { groups: [{ anyOf: ["MATH 1296"] }] },
  "MATH 3280": { groups: [{ anyOf: ["MATH 1297", "MATH 1298"] }] },
  "MATH 3326": { groups: [{ anyOf: ["MATH 1296"] }] },
  "MATH 3355": { groups: [{ anyOf: ["MATH 1297", "MATH 1298"] }] },
  "STAT 3611": { groups: [{ anyOf: ["MATH 1290", "MATH 1296"] }] },
  "WRIT 3130": {
    groups: [{ anyOf: ["WRIT 1120"] }],
    minCredits: 60,
    minCreditsNote: "60 credits",
  },

  // ---- Arts in Media minor ----------------------------------------------
  "ART 2014": { groups: [{ anyOf: ["ART 1013"] }] },
  "ART 2016": { groups: [{ anyOf: ["ART 1013"] }] },
  "ART 2030": { groups: [{ anyOf: ["ART 1013"] }] },
  "ART 2040": { groups: [{ anyOf: ["ART 1013"] }] },
  "ART 2600": { groups: [{ anyOf: ["ART 1013"] }] },
  "ART 3040": { groups: [{ anyOf: ["ART 2030", "ART 2040"] }] },
  "ART 4016": { groups: [{ anyOf: ["ART 2030"] }] },

  // ---- Physics (paired lecture/lab sequence) -----------------------------
  "PHYS 2015": { groups: [{ anyOf: ["PHYS 2013"] }] },
};

/** Human-readable prerequisite summary for tooltips and picker rows. */
export function prereqText(code: string): string | null {
  const rule = PREREQS[code];
  if (!rule) return null;
  const parts = rule.groups.map((g) => {
    const options = g.anyOf.join(" or ");
    return g.concurrent ? `${options} (before or with)` : options;
  });
  const credit = rule.minCredits ? ` + ${rule.minCreditsNote ?? `${rule.minCredits} credits`}` : "";
  return `Prerequisite: ${parts.join("; ")}${credit}.`;
}
