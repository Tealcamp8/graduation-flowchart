#!/usr/bin/env python3
"""Parse APAS audit reports saved as PDF (or printed HTML) into the same
structure that build-data.py reads from the HTML export.

The PDF is converted to layout text with `pdftotext -layout` (poppler-utils),
then parsed with plain regular expressions and deterministic rules. No AI.

What is extracted
-----------------
* requirement blocks ("Requirement: <title>") with status,
* "Select from:" course pools, normalised to "DEPT 1234" codes,
* course tables (term, course, credits, grade, status) for the
  degree-applicable list and the minor core list.

The PDF text has no stable `rname` attributes, so requirement titles are mapped
to the same keys used by the HTML parser (TITLE_KEYS). Unknown titles get a
slug key; they do not affect the web app, which only reads known keys.
"""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

# Requirement title (as printed in the audit) -> key used in audit.json.
# Both APAS reports (BSCpE major, Arts in Media minor) are covered.
TITLE_KEYS = {
    "Oral Communication and Languages": "ORALCOMM",
    "Writing and Information Literacy": "WRIT",
    "Theorizing Race, Power, and Justice": "RACEJUST",
    "Fine Arts": "FINEARTS2",
    "Humanities": "HUMAN",
    "Social Sciences": "SOCSCI",
    "Natural Sciences": "NATSCI2",
    "Natural Sciences Lab": "NATSCILAB",
    "Global Perspectives": "GLOBAL",
    "Cultural Diversity in the United States": "CULTDIV",
    "Sustainability": "SUSTAIN",
    "Introduction to Electrical and Computer Engineering": "MCOR1CPE",
    "Foundations": "MCOR2CPE",
    "Calculus I and II": "MFND0CPE",
    "Physics Foundations": "MFND1CPE",
    "Advanced Mathematics and Statistics": "MFND4CPE",
    "Advanced Computer Science": "MCOR3CPE",
    "Economics Foundations": "MFND5CPE",
    "Engineering Core": "MCOR4CPE",
    "Ethics": "MFND6CPE",
    "EE Electives": "MELE-CPE",
    "Advanced Writing": "MADV-3130",
    "Senior Design": "MCOR5CPE",
    "Core": "NCOREARTM",
    "Interdisciplinary Electives": "NELE1ARTM",
    "Experiential Electives": "NELE2ARTM",
    "University of Minnesota Duluth Upper-Division Minor": "NRES-ARTM",
    "University of Minnesota Duluth Upper-Division Major": "NRES-CPE",
    "Degree-Applicable Program Credits": "NEEDTOTHR",
    "Minimum Degree Credits": "DEGCR124",
}

STATUS_MAP = {
    "Complete": "complete",
    "In Progress": "in-progress",
    "Unfulfilled": "unfulfilled",
}

# Words that appear in page headers / body text and never in a course list.
_NOT_LIST_WORDS = {
    "term", "course", "courses", "credit", "credits", "grade", "grades",
    "status", "indicator", "title", "requirement", "requirements", "needs",
    "select", "from", "sub-requirement", "subrequirement", "category",
    "applicable", "repeatable", "unfulfilled", "complete", "progress",
    "summary", "detail", "attempts", "and", "or",
}

_NUM_RE = re.compile(r"^[0-9]{3,4}[A-Z]?$")
_DEPT_RE = re.compile(r"^([0-9]?)([A-Z]{2,5})$")
_BLOCK_START = re.compile(r"^Requirement:\s+(\S.*?)\s*$")
_COURSE_ROW = re.compile(
    r"^(SP|SU|F)\s?([0-9]{2})\s+([0-9]?)([A-Z]{2,5})\s?([0-9]{3,4}[A-Z]?)\s+"
    r"([0-9]+\.[0-9]+)\s+([A-F][+-]?|AF|IP|FT|T[0-9]|W)(?=\s|$)(.*)$"
)


def pdf_to_text(path: str) -> str:
    """Run `pdftotext -layout` and return the text. Raises if unavailable."""
    exe = shutil.which("pdftotext")
    if not exe:
        raise RuntimeError(
            "pdftotext was not found. Install poppler-utils to read APAS PDFs, "
            "or pass the APAS HTML export instead."
        )
    result = subprocess.run(
        [exe, "-layout", "-enc", "UTF-8", str(path), "-"],
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"pdftotext failed for {path}: {result.stderr.strip()}")
    return result.stdout


def _clean_lines(text: str) -> list[str]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\f", "\n")
    return [line.rstrip() for line in text.split("\n")]


def _key_for(title: str) -> str:
    if title in TITLE_KEYS:
        return TITLE_KEYS[title]
    slug = re.sub(r"[^A-Z0-9]+", "-", title.upper()).strip("-")
    return slug or "UNKNOWN"


def _is_list_line(line: str) -> bool:
    """True if the line looks like part of a 'Select from:' course list."""
    text = line.strip()
    if not text or ":" in text:
        return False
    words = text.split()
    for raw in words:
        for piece in raw.split(","):
            word = piece.strip(";&()")
            if not word or word in {"or", "and", "&"}:
                continue
            low = word.lower()
            if low in _NOT_LIST_WORDS:
                return False
            # Course-like token: optional campus digit + department letters,
            # or a course number, or a department-prefixed number.
            if re.fullmatch(r"[0-9]?[A-Za-z]{1,5}[0-9]{0,4}", word):
                continue
            if re.fullmatch(r"[0-9]{3,4}[A-Za-z]?", word):
                continue
            return False
    return True


def _norm_number(num: str) -> str:
    num = num.upper()
    if len(num) == 3:
        num = "1" + num
    return num


def tokenize_pool(text: str) -> list[str]:
    """Turn list text like '3AMIN 1103,1104 3COMM 1112 or 3ILSA 4255' into
    normalised codes. Bare numbers after 'or'/commas reuse the last department."""
    codes: list[str] = []
    last_dept = ""
    pending_dept = ""
    for raw in text.split():
        word = raw.strip(",;")
        if not word or word in {"or", "and", "&"}:
            continue
        if _NUM_RE.match(word):
            dept = pending_dept or last_dept
            pending_dept = ""
            if dept and dept != "FAART":
                code = f"{dept} {_norm_number(word)}"
                if code not in codes:
                    codes.append(code)
            continue
        m = _DEPT_RE.match(word)
        if m:
            dept = m.group(2)
            pending_dept = dept
            last_dept = dept
            continue
        # comma / ampersand-separated groups with a trailing comma
        parts = [p for p in re.split(r"[,&]", word) if p]
        if len(parts) > 1:
            for part in parts:
                if _NUM_RE.match(part):
                    dept = pending_dept or last_dept
                    pending_dept = ""
                    if dept and dept != "FAART":
                        code = f"{dept} {_norm_number(part)}"
                        if code not in codes:
                            codes.append(code)
            continue
        # Unknown token: break any bare-number department context.
        pending_dept = ""
        last_dept = ""
    return codes


def _extract_block_pools(lines: list[str]) -> list[list[str]]:
    pools: list[list[str]] = []
    i = 0
    n = len(lines)
    while i < n:
        if lines[i].strip() != "Select from:":
            i += 1
            continue
        collected: list[str] = []
        j = i + 1
        while j < n:
            raw = lines[j]
            stripped = raw.strip()
            if not stripped:
                j += 1
                continue
            if stripped == "Select from:":
                break
            if re.match(r"^(Sub-Requirement|Requirement:|Needs:|Category\s+\d|Term\b)", stripped):
                break
            if _is_list_line(stripped):
                collected.append(stripped)
                j += 1
                continue
            # Page headers ("Term Course Credit Grade...") may split a list.
            low = stripped.lower()
            if ("course" in low and "credit" in low) or ("credit" in low and "grade" in low):
                j += 1
                continue
            if collected:
                break
            j += 1
        i = j if j > i else i + 1
        if collected:
            codes = tokenize_pool(" ".join(collected))
            if codes:
                pools.append(codes)
    return pools


def _extract_course_rows(lines: list[str]) -> list[dict]:
    rows: list[dict] = []
    for line in lines:
        m = _COURSE_ROW.match(line.strip())
        if not m:
            continue
        prefix, year, _campus, dept, number, credits, grade, rest = m.groups()
        term = f"{prefix} {year}" if prefix == "F" else f"{prefix}{year}"
        flags = ""
        rest_clean = rest.strip()
        if re.search(r"\b(FT|IP)\b", rest_clean):
            flags = re.search(r"\b(FT|IP)\b", rest_clean).group(1)
        code = f"{dept} {number.upper()}"
        rows.append({
            "term": term,
            "code": code,
            "credits": float(credits),
            "grade": grade.upper(),
            "flags": flags,
            "title": "",
        })
    return rows


def parse_apas_text(text: str, source: str = "APAS PDF") -> dict:
    lines = _clean_lines(text)
    blocks: list[tuple[str, list[str]]] = []
    current_title: str | None = None
    current_lines: list[str] = []
    for line in lines:
        m = _BLOCK_START.match(line.strip())
        if m:
            if current_title is not None:
                blocks.append((current_title, current_lines))
            current_title = m.group(1).strip()
            current_lines = []
        elif current_title is not None:
            current_lines.append(line)
    if current_title is not None:
        blocks.append((current_title, current_lines))

    reqs: dict[str, dict] = {}
    for title, block_lines in blocks:
        key = _key_for(title)
        head = "\n".join(block_lines[:40])
        status_m = re.search(r"^Requirement\s+(Complete|In Progress|Unfulfilled)\b", head, re.M)
        status = STATUS_MAP.get(status_m.group(1), "info") if status_m else "info"
        pools = _extract_block_pools(block_lines)
        courses = _extract_course_rows(block_lines)
        needs_m = re.search(r"Needs:\s*(.+)", "\n".join(block_lines))
        needs = needs_m.group(1).strip() if needs_m else ""

        entry = reqs.get(key)
        if entry is None:
            reqs[key] = {
                "id": key,
                "title": title,
                "status": status,
                "credits": 0.0,
                "gpa": 0.0,
                "needs": needs,
                "earned": "",
                "subreqs": [],
                "pools": pools,
                "courses": courses,
            }
        else:
            # The PDF prints the audit twice (detail + summary). Merge: keep the
            # richer pool for each position and union the course rows.
            for idx, pool in enumerate(pools):
                if idx >= len(entry["pools"]):
                    entry["pools"].append(pool)
                elif len(pool) > len(entry["pools"][idx]):
                    entry["pools"][idx] = pool
            seen = {row["code"] for row in entry["courses"]}
            for row in courses:
                if row["code"] not in seen:
                    entry["courses"].append(row)
                    seen.add(row["code"])
            if entry["status"] == "info" and status != "info":
                entry["status"] = status
            if not entry["needs"] and needs:
                entry["needs"] = needs

    return {
        "path": source,
        "kind": "pdf",
        "requirements": reqs,
        "meta": {"headers": []},
    }


def parse_apas_pdf(path: str) -> dict:
    text = pdf_to_text(path)
    parsed = parse_apas_text(text, source=path)
    parsed["raw_text"] = text
    return parsed


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("usage: apas_pdf.py <APAS.pdf>", file=sys.stderr)
        sys.exit(2)
    result = parse_apas_pdf(sys.argv[1])
    for key, req in result["requirements"].items():
        if req["pools"] or req["courses"]:
            print(f"{key:12} pools={len(req['pools'])} courses={len(req['courses'])} title={req['title']}")
