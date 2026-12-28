import { describe, expect, test } from "bun:test";
import {
  REQUIRED_MAJOR_POOLS,
  REQUIRED_MINOR_POOLS,
  parseApasText,
  tokenizePool,
} from "./apasParser";

// Synthetic APAS-style text: same headings, tables and "Select from:" pools as
// the real Audit Results printout, with made-up student rows (no real PII).
const MAJOR_TEXT = `Sample Student
Computer Engineering BSCpE
Audit Results

Oral Communication and Languages
Take 1 course.
Needs: 3.00 credits
Select from: 3COMM 1112, 3COMM 1222
3AMIN 1103,1104

Writing and Information Literacy
Select from:
3ENGL 1101,1108,1112

Theorizing Race, Power, and Justice
Select from: 3AMIN 1514 3HIST 2001,2002

Fine Arts
Applicable repeatable courses
Select from: 3ARTT 1101,1102
Applicable repeatable courses
2) Select from: 3MUSC 1101,1102

Humanities
Select from: 3PHIL 1101,1102

Social Sciences
Select from: 3ECON 1111 3PSYC 1001

Natural Sciences
Select from: 3BIOL 1101,1102 3CHEM 1101

Natural Sciences Lab
Select from: 3BIOL 1103 3CHEM 1103

Cultural Diversity in the United States
Select from: 3AMST 1101 3WMST 1101

Foundations
4.00 credits used 1 course taken
Term Course Credit Grade Title
F 26 3EE 1315 4.0 A Digital Logic
Needs:
4.00 credits 1 course
Select from:
3EE 2006 3EE 2325

Advanced Mathematics and Statistics
Select from: 3MATH 3355 3STAT 3611

Advanced Computer Science
Needs:
4.00 credits
Select from:
Title
Digital Logic
3CS 4312

Economics Foundations
Select from: 3ECON 1022,1023

Engineering Core
Core I
Select from: 3EE 2111,2212 3EE 2006
Core II
Select from: 3EE 3325,4115

Ethics
Select from: 3PHIL 3410 3ENEE 4085

EE Electives
Category 1
Select from: 3EE 4746 or 4745,4765
Category 2
Select from: 3EE 4951,4899 & 4999
Category 3
Select from: 3ENEE 408A 3ENEE 459A

Advanced Writing
Select from: 3ENGL 3930 3WRIT 3130

Senior Design
Select from: 3EE 4910,4920

Degree-Applicable Program Credits
Term Course Credit Grade Title
SP23 3BIOL1001 4.0 T3 BIOLOGY
F 25 3MATH1296 4.0 A- Calculus I
F 26 3CS 1632 0.0 W Data Structures and Analysis
SP27 3CS 1632 4.0 AF FT Data Structures and Analysis
SP26 3MATH1297 4.0 A Calculus II

Elective Credits Summary
F 20 3HIST 9999 3.0 A Should Not Appear
`;

const MINOR_TEXT = `Sample Student
Arts in Media Minor
Audit Results

University of Minnesota Duluth Upper-Division Minor
Select from: 3ART 1101,1102

Core
Terms Course Credit Grade Title
F 25 3ART 1013 0.0 W Digital Design Foundations
SP26 3ART 1013 3.0 A- Digital Design Foundations
F 26 3ART 2016 3.0 A- Digital Arts: Mixed-Media Studio
SP27 3ART 2030 3.0 IP Digital Arts: Time-based Media

Needs:
Select from: 3ART 1900 3ART 2900

Interdisciplinary Electives
Select from: 3ART 2100,2200

Experiential Electives
Select from: 3ART 3100,3200
`;

describe("tokenizePool", () => {
  test("reads department prefixes, comma lists and shared departments", () => {
    expect(tokenizePool("3AMIN 1103,1104 3COMM 1112 3EE 4746 or 4745,4765")).toEqual([
      "AMIN 1103",
      "AMIN 1104",
      "COMM 1112",
      "EE 4746",
      "EE 4745",
      "EE 4765",
    ]);
    expect(tokenizePool("3EE 4951,4899 & 4999 3ENEE 408A 3ENEE 459A")).toEqual([
      "EE 4951",
      "EE 4899",
      "EE 4999",
      "ENEE 408A",
      "ENEE 459A",
    ]);
    expect(tokenizePool("3EES 3EES 1110,1610 3EES 1110")).toEqual(["EES 1110", "EES 1610"]);
    expect(tokenizePool("FAART H 3ART 1101")).toEqual(["ART 1101"]);
  });
});

describe("parseApasText", () => {
  test("parses the Computer Engineering report: pools, taken rows, W and flags", () => {
    const outcome = parseApasText(MAJOR_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.reports).toHaveLength(1);
    const report = outcome.reports[0];
    expect(report.kind).toBe("major");
    expect(report.program).toBe("Computer Engineering BSCpE");
    expect(report.warnings).toEqual([]);
    expect(Object.keys(report.pools).sort()).toEqual([...REQUIRED_MAJOR_POOLS].sort());

    expect(report.pools["ORALCOMM:0"]).toEqual(["COMM 1112", "COMM 1222", "AMIN 1103", "AMIN 1104"]);
    expect(report.pools["FINEARTS2:0"]).toEqual(["ARTT 1101", "ARTT 1102"]);
    expect(report.pools["FINEARTS2:1"]).toEqual(["MUSC 1101", "MUSC 1102"]);
    expect(report.pools["MCOR3CPE:0"]).toEqual(["CS 4312"]);
    expect(report.pools["MCOR4CPE:0"]).toEqual(["EE 2111", "EE 2212", "EE 2006"]);
    expect(report.pools["MCOR4CPE:1"]).toEqual(["EE 3325", "EE 4115"]);
    expect(report.pools["MELE-CPE:0"]).toEqual(["EE 4746", "EE 4745", "EE 4765"]);
    expect(report.pools["MELE-CPE:1"]).toEqual(["EE 4951", "EE 4899", "EE 4999"]);
    expect(report.pools["MELE-CPE:2"]).toEqual(["ENEE 408A", "ENEE 459A"]);

    expect(report.taken.map((t) => `${t.code}|${t.term}|${t.grade}|${t.credits}`)).toEqual([
      "BIOL 1001|SP23|T3|4",
      "MATH 1296|F 25|A-|4",
      "MATH 1297|SP26|A|4",
      "CS 1632|SP27|AF|4",
    ]);
    const cs = report.taken.find((t) => t.code === "CS 1632");
    expect(cs).toMatchObject({
      term: "SP27",
      credits: 4,
      grade: "AF",
      inProgress: true,
      title: "Data Structures and Analysis",
    });
    // Rows after the "Elective Credits Summary" stop heading are ignored.
    expect(report.taken.some((t) => t.code === "HIST 9999")).toBe(false);
  });

  test("parses the Arts in Media Minor report, including in-progress Core rows", () => {
    const outcome = parseApasText(MINOR_TEXT);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.reports).toHaveLength(1);
    const report = outcome.reports[0];
    expect(report.kind).toBe("minor");
    expect(report.program).toBe("Arts in Media Minor");
    expect(report.warnings).toEqual([]);
    expect(Object.keys(report.pools).sort()).toEqual([...REQUIRED_MINOR_POOLS].sort());
    expect(report.pools["NRES-ARTM:0"]).toEqual(["ART 1101", "ART 1102"]);
    expect(report.pools["NCOREARTM:0"]).toEqual(["ART 1900", "ART 2900"]);
    expect(report.pools["NELE1ARTM:0"]).toEqual(["ART 2100", "ART 2200"]);
    expect(report.pools["NELE2ARTM:0"]).toEqual(["ART 3100", "ART 3200"]);
    expect(report.taken.map((t) => `${t.code}|${t.term}|${t.grade}|${t.inProgress}`)).toEqual([
      "ART 1013|SP26|A-|false",
      "ART 2016|F 26|A-|false",
      "ART 2030|SP27|IP|true",
    ]);
  });

  test("parses a combined paste with both reports", () => {
    const outcome = parseApasText(`${MAJOR_TEXT}\n\n${MINOR_TEXT}`);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.reports.map((r) => r.kind)).toEqual(["major", "minor"]);
    expect(outcome.reports[0].taken).toHaveLength(4);
    expect(outcome.reports[1].taken).toHaveLength(3);
  });

  test("returns clear errors for empty, unrelated and incomplete text", () => {
    const empty = parseApasText("   \n\n ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toContain("no text");

    const unrelated = parseApasText("Hello world\nThis is not an audit report.");
    expect(unrelated.ok).toBe(false);
    if (!unrelated.ok) expect(unrelated.error).toContain("No APAS requirement lists");

    const incomplete = parseApasText(MAJOR_TEXT.replace(/Senior Design[\s\S]*?Degree-Applicable/, "Degree-Applicable"));
    expect(incomplete.ok).toBe(false);
    if (!incomplete.ok) {
      expect(incomplete.error).toContain("Computer Engineering BSCpE report looks incomplete");
      expect(incomplete.error).toContain("MCOR5CPE:0");
    }

    const partialMinor = parseApasText("Core\nSelect from: 3ART 1900\n");
    expect(partialMinor.ok).toBe(false);
    if (!partialMinor.ok) expect(partialMinor.error).toContain("Arts in Media Minor report looks incomplete");
  });

  test("warns when a report has course lists but no taken-course table", () => {
    const noTaken = MAJOR_TEXT.replace(/Degree-Applicable Program Credits[\s\S]*$/, "");
    const outcome = parseApasText(noTaken);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.reports[0].taken).toEqual([]);
    expect(outcome.reports[0].warnings[0]).toContain("No taken courses were found");
  });
});
