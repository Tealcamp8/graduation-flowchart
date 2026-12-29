#!/usr/bin/env python3
"""Fetch UMD Duluth course availability from ScheduleBuilder.

ScheduleBuilder is the University of Minnesota class-planning site
(https://schedulebuilder.umn.edu). Its public web app reads course sections
from https://schedulebuilder.umn.edu/api.php. This script uses that same
endpoint to record which catalog courses have sections in each published UMD
Duluth term, how many sections are open, waitlisted or closed, how many
sections use online or in-person instruction, and each course's ScheduleBuilder
ID for preload plan links.

Usage:
    python3 scripts/fetch-schedulebuilder.py [--out src/data/schedulebuilder.json]

The output is a static snapshot. Re-run the script when new terms are
published or when you want fresher seat counts. No login or API key is used.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as _dt
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API_URL = "https://schedulebuilder.umn.edu/api.php"
SITE_URL = "https://schedulebuilder.umn.edu/"
INSTITUTION = "UMNDL"
CAMPUS = "UMNDL"
MIN_TERM = "SP2027"
MAX_YEAR_AHEAD = 3
WORKERS = 5
BATCH_SIZE = 100

TERM_SEASONS = {
    3: ("SP", "Spring"),
    5: ("SU", "Summer"),
    9: ("F", "Fall"),
}


def term_order(term_id: str) -> tuple[int, int]:
    m = re.match(r"^(SP|SU|F)(\d{4})$", term_id)
    if not m:
        return (9999, 9999)
    season = {"SP": 0, "SU": 1, "F": 2}[m.group(1)]
    return (int(m.group(2)), season)


def term_from_code(code: str) -> str | None:
    """Convert a PeopleSoft term code such as 1273 to SU/SP/F + year."""
    if not re.match(r"^\d{4}$", code):
        return None
    year = 2000 + int(code[1:3])
    season = TERM_SEASONS.get(int(code[3]))
    return f"{season[0]}{year}" if season else None


def code_for_term(year: int, season_digit: int) -> str:
    return f"{1000 + (year - 2000) * 10 + season_digit}"


def api_get(params: dict[str, str]) -> object:
    query = urllib.parse.urlencode(params)
    url = f"{API_URL}?{query}"
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "User-Agent": "GradFlow data builder (https://schedulebuilder.umn.edu)",
                    "Referer": SITE_URL,
                    "X-Requested-With": "XMLHttpRequest",
                },
            )
            with urllib.request.urlopen(req, timeout=40) as resp:
                return json.loads(resp.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as exc:
            last_error = exc
            if exc.code in (400, 404):
                raise
            time.sleep(0.6 * (attempt + 1))
        except Exception as exc:  # noqa: BLE001 - retry network failures
            last_error = exc
            time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"ScheduleBuilder request failed: {url}: {last_error}")


def published_terms() -> list[str]:
    """Find the terms ScheduleBuilder currently publishes for UMD Duluth."""
    today = _dt.date.today()
    terms: list[str] = []
    for year in range(today.year - 1, today.year + MAX_YEAR_AHEAD + 1):
        for season_digit in (3, 5, 9):
            code = code_for_term(year, season_digit)
            term_id = term_from_code(code)
            if not term_id or term_order(term_id) < term_order(MIN_TERM):
                continue
            try:
                api_get(
                    {
                        "type": "course",
                        "institution": INSTITUTION,
                        "campus": CAMPUS,
                        "term": code,
                        "subject": "MATH",
                        "catalog_nbr": "1296",
                    }
                )
            except urllib.error.HTTPError as exc:
                if exc.code == 400:
                    continue
                raise
            terms.append(term_id)
    return sorted(set(terms), key=term_order)


def load_catalog_codes(path: str) -> tuple[set[str], set[str]]:
    if path.endswith(".json"):
        data = json.load(open(path, encoding="utf-8"))
        codes = set(data.get("catalog", {}).keys())
    else:
        raw = open(path, encoding="utf-8", errors="replace").read()
        codes = set()
        for line in raw.splitlines():
            if line.lstrip().startswith("|"):
                parts = [p.strip() for p in line.strip().strip("|").split("|")]
                if len(parts) >= 2 and re.match(r"^[A-Z]{2,5}$", parts[0]) and re.match(r"^\d{2,4}[A-Z]?$", parts[1]):
                    codes.add(f"{parts[0]} {parts[1]}")
    subjects = {code.split()[0] for code in codes if " " in code}
    return codes, subjects


def fetch_subject_ids(term_code: str, subject: str) -> list[int]:
    try:
        data = api_get(
            {
                "type": "courses_wildcard",
                "institution": INSTITUTION,
                "campus": CAMPUS,
                "term": term_code,
                "subject": subject,
                "catalog_nbr": "",
            }
        )
    except urllib.error.HTTPError as exc:
        if exc.code == 400:
            return []
        raise
    if not isinstance(data, list):
        return []
    return [int(item) for item in data if str(item).isdigit()]


def fetch_courses(term_code: str, course_ids: list[int]) -> list[dict]:
    out: list[dict] = []
    for start in range(0, len(course_ids), BATCH_SIZE):
        chunk = course_ids[start:start + BATCH_SIZE]
        data = api_get(
            {
                "type": "courses",
                "institution": INSTITUTION,
                "campus": CAMPUS,
                "term": term_code,
                "crse_ids": ",".join(str(i) for i in chunk),
            }
        )
        if isinstance(data, list):
            out.extend(item for item in data if isinstance(item, dict))
    return out


def fetch_sections(term_code: str, section_ids: list[int]) -> list[dict]:
    out: list[dict] = []
    for start in range(0, len(section_ids), BATCH_SIZE):
        chunk = section_ids[start:start + BATCH_SIZE]
        data = api_get(
            {
                "type": "sections",
                "institution": INSTITUTION,
                "campus": CAMPUS,
                "term": term_code,
                "class_nbrs": ",".join(str(i) for i in chunk),
            }
        )
        if isinstance(data, list):
            out.extend(item for item in data if isinstance(item, dict) and item.get("valid"))
    return out


def fetch_term(term_id: str, term_code: str, subjects: set[str], catalog_codes: set[str]) -> tuple[str, dict]:
    # 1. Collect course ids for every catalog subject.
    course_ids: set[int] = set()
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
        futures = [pool.submit(fetch_subject_ids, term_code, subject) for subject in sorted(subjects)]
        for fut in concurrent.futures.as_completed(futures):
            course_ids.update(fut.result())
    courses = fetch_courses(term_code, sorted(course_ids))

    # 2. Keep only courses in the app catalog, then get their section details.
    wanted: dict[str, dict] = {}
    section_ids: set[int] = set()
    for course in courses:
        if not course.get("valid"):
            continue
        subject = str(course.get("subject", "")).upper()
        number = str(course.get("catalog_nbr", "")).strip()
        code = f"{subject} {number}"
        if code not in catalog_codes:
            continue
        wanted[code] = course
        for sid in course.get("sections", []) or []:
            if isinstance(sid, int):
                section_ids.add(sid)
    sections = fetch_sections(term_code, sorted(section_ids))

    by_code: dict[str, dict[str, int]] = {}
    for section in sections:
        if section.get("canceled"):
            continue
        subject = str(section.get("subject", "")).upper()
        number = str(section.get("catalog_nbr", "")).strip()
        code = f"{subject} {number}"
        if code not in wanted:
            continue
        entry = by_code.setdefault(
            code,
            {
                "sections": 0,
                "open": 0,
                "waitlist": 0,
                "closed": 0,
                "online": 0,
                "onlineOpen": 0,
                "inPerson": 0,
                "inPersonOpen": 0,
            },
        )
        entry["sections"] += 1
        status = str(section.get("status", "")).lower()
        is_open = section.get("open") is True or status == "open"
        if is_open:
            entry["open"] += 1
        elif section.get("waitlisted") is True or status == "waitlisted":
            entry["waitlist"] += 1
        else:
            entry["closed"] += 1
        mode = str(section.get("instruction_mode", "")).strip().lower()
        attrs = " ".join(
            str(attr.get("attribute_value") or attr.get("name") or "")
            for attr in (section.get("attributes") or [])
            if isinstance(attr, dict)
        ).lower()
        if "online" in mode or "online" in attrs or "remote" in attrs:
            entry["online"] += 1
            if is_open:
                entry["onlineOpen"] += 1
        elif mode == "in person":
            entry["inPerson"] += 1
            if is_open:
                entry["inPersonOpen"] += 1

    course_ids: dict[str, int] = {}
    for code in sorted(by_code):
        if by_code[code]["sections"] <= 0:
            continue
        course = wanted.get(code)
        raw_id = course.get("id") if isinstance(course, dict) else None
        if isinstance(raw_id, int) or (isinstance(raw_id, str) and raw_id.isdigit()):
            course_ids[code] = int(raw_id)

    term_data = {
        "termCode": term_code,
        "courseIds": course_ids,
        "courses": {code: by_code[code] for code in sorted(by_code) if by_code[code]["sections"] > 0},
    }
    return term_id, term_data


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="src/data/schedulebuilder.json")
    ap.add_argument("--audit", default="src/data/audit.json", help="Audit JSON whose catalog defines the course codes to keep")
    ap.add_argument("--terms", default="", help="Optional comma-separated term ids (for example SP2027,SU2027); default auto-detects published terms")
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(here)
    def abspath(p: str) -> str:
        return p if os.path.isabs(p) else os.path.join(root, p)

    audit_path = abspath(args.audit)
    if os.path.exists(audit_path):
        catalog_codes, subjects = load_catalog_codes(audit_path)
    else:
        catalog_codes, subjects = load_catalog_codes(abspath("data/catalog-courses.csv"))

    if args.terms:
        term_ids = [t.strip().upper() for t in args.terms.split(",") if t.strip()]
        term_codes = {tid: code for tid in term_ids if (code := next((c for c in (code_for_term(y, d) for y in range(2020, 2035) for d in TERM_SEASONS) if term_from_code(c) == tid), ""))}
    else:
        term_ids = published_terms()
        term_codes = {}
        for tid in term_ids:
            m = re.match(r"^(SP|SU|F)(\d{4})$", tid)
            if m:
                season_digit = {"SP": 3, "SU": 5, "F": 9}[m.group(1)]
                term_codes[tid] = code_for_term(int(m.group(2)), season_digit)
    if not term_ids:
        print("No published UMD Duluth terms found.", file=sys.stderr)
        return 1

    out_terms: dict[str, dict] = {}
    for term_id in sorted(set(term_ids), key=term_order):
        term_code = term_codes.get(term_id)
        if not term_code:
            print(f"error: unknown term id {term_id}", file=sys.stderr)
            return 1
        started = time.time()
        _, term_data = fetch_term(term_id, term_code, subjects, catalog_codes)
        out_terms[term_id] = term_data
        course_count = len(term_data["courses"])
        open_count = sum(1 for c in term_data["courses"].values() if c["open"] > 0)
        print(f"{term_id} (term {term_code}): {course_count} catalog courses, {open_count} with open sections ({time.time() - started:.1f}s)")

    out = {
        "source": "schedulebuilder.umn.edu",
        "institution": INSTITUTION,
        "campus": CAMPUS,
        "fetchedAt": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds"),
        "note": "Deterministic ScheduleBuilder snapshot: courses listed per published UMD Duluth term, with section status, instruction-mode counts and ScheduleBuilder course IDs for preload plan links. Online counts include completely, primarily and partially online sections; canceled sections skipped.",
        "terms": out_terms,
    }
    out_path = abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
        fh.write("\n")
    print(f"wrote {out_path}: {len(out_terms)} terms, {sum(len(t['courses']) for t in out_terms.values())} course-term rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
