#!/usr/bin/env python3
"""Build the GradFlow data set from APAS reports and a UMD catalog export.

No AI is used here: everything is parsed with plain regular expressions and
small, deterministic rules.

Usage:
    python3 scripts/build-data.py \
        --ce ../APAS-CE.pdf --art ../APAS-ART.pdf \
        --catalog data/catalog-courses.csv \
        --out src/data/audit.json

Inputs
------
--ce       APAS report for the degree program (Computer Engineering BSCpE).
           Accepts the APAS HTML export or a PDF of the audit. PDFs are
           converted to layout text with `pdftotext` (poppler-utils).
--art      APAS report for the minor (Arts in Media Minor); optional. HTML or PDF.
--catalog  UMD "courses report" CSV export (markdown-style table or comma CSV)
--out      Where to write the audit JSON used by the web app

The HTML path reads <div class="requirement" rname="..."> blocks directly.
The PDF path (scripts/apas_pdf.py) reads "Requirement:" blocks, "Select from:"
lists and course tables from the layout text produced by pdftotext.
"""
from __future__ import annotations

import argparse
import csv
import datetime as _dt
import html as _html
import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from apas_pdf import parse_apas_pdf  # noqa: E402


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def norm_text(value: str) -> str:
    value = _html.unescape(value or "")
    value = re.sub(r"<[^>]+>", " ", value)
    return re.sub(r"\s+", " ", value).strip()


def norm_code(text: str, dept: str = "") -> str | None:
    """Normalise an APAS course label such as '3CS  1632' or '1632' to 'CS 1632'."""
    text = _html.unescape((text or "").strip())
    m = re.match(r"^[0-9]?\s*([A-Za-z]{2,5})\s*([0-9]{3,4}[A-Za-z]?)$", text)
    if m:
        return f"{m.group(1).upper()} {m.group(2).upper()}"
    if re.match(r"^[0-9]{3,4}[A-Za-z]?$", text):
        d = re.sub(r"^[0-9]", "", (dept or "").strip()).strip().upper()
        if re.match(r"^[A-Z]{2,5}$", d):
            num = text.upper()
            if len(num) == 3:
                num = "1" + num
            return f"{d} {num}"
    return None


def split_requirement_blocks(page: str) -> list[tuple[str, str]]:
    """Return (rname, block_html) for every top-level requirement block."""
    starts = []
    pattern = re.compile(
        r'<div class="requirement [^"]*" id="req-[^"]*" rname="([^"]+)"'
    )
    for m in pattern.finditer(page):
        starts.append((m.start(), m.group(1)))
    blocks = []
    for idx, (start, rname) in enumerate(starts):
        end = starts[idx + 1][0] if idx + 1 < len(starts) else len(page)
        blocks.append((rname, page[start:end]))
    return blocks


def parse_status(block_head: str) -> str:
    m = re.search(r'class="requirement[^"]*\b(Status_(?:OK|NO|IP|NONE))', block_head)
    if not m:
        m = re.search(r'class="(Status_(?:OK|NO|IP|NONE))', block_head)
    if not m:
        return "unknown"
    return {
        "Status_OK": "complete",
        "Status_IP": "in-progress",
        "Status_NO": "unfulfilled",
        "Status_NONE": "info",
    }.get(m.group(1), "unknown")


def parse_pools(block: str) -> list[list[str]]:
    pools: list[list[str]] = []
    for table in re.finditer(r'<table class="selectcourses".*?</table>', block, re.S):
        chunk = table.group(0)
        codes: list[str] = []
        for span in re.finditer(
            r'<span class="course draggable" number="([^"]*)" department="([^"]*)"[^>]*>\s*<span class="number">([^<]*)</span>',
            chunk,
        ):
            code = norm_code(_html.unescape(span.group(3)), span.group(2))
            if code and code not in codes:
                codes.append(code)
        if codes:
            pools.append(codes)
    return pools


def parse_course_rows(block: str) -> list[dict]:
    """Course tables in APAS have rows: Term | Course | Credit | Grade | Status | Title."""
    rows: list[dict] = []
    terms = {"SP23", "F 23", "SP24", "F 24", "SP25", "F 25", "SP26", "F 26",
             "SP27", "F 27", "SP28", "F 28", "SP29", "F 29", "SP30", "F 30",
             "SU23", "SU24", "SU25", "SU26", "SU27", "SU28"}
    for tr in re.finditer(r"<tr[^>]*>(.*?)</tr>", block, re.S):
        tds = [norm_text(td) for td in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr.group(1), re.S)]
        if len(tds) < 5:
            continue
        term = tds[0].strip()
        if term not in terms:
            continue
        code = norm_code(tds[1])
        if not code:
            continue
        def num(x: str) -> float:
            try:
                return float(re.sub(r"[^0-9.]", "", x) or 0)
            except ValueError:
                return 0.0
        rows.append({
            "term": re.sub(r"\s+", " ", term).strip(),
            "code": code,
            "credits": num(tds[2]),
            "grade": tds[3],
            "flags": tds[4],
            "title": tds[5] if len(tds) > 5 else "",
        })
    return rows


def parse_apas_page(path: str) -> dict:
    page = open(path, encoding="utf-8", errors="replace").read()
    reqs: dict[str, dict] = {}
    for rname, block in split_requirement_blocks(page):
        if rname in reqs:  # the page contains a second, collapsed copy
            continue
        title_m = re.search(r"<h4[^>]*>(.*?)</h4>", block, re.S)
        title = norm_text(title_m.group(1)) if title_m else rname
        head = block[:1200]
        status = parse_status(head)
        hours_m = re.search(r'rqdhours="([0-9.]+)"', block[:600])
        credits = float(hours_m.group(1)) if hours_m else 0.0
        gpa_m = re.search(r'rqdgpa="([0-9.]+)"', block[:600])
        gpa = float(gpa_m.group(1)) if gpa_m else 0.0
        needs_m = re.search(r'<tr class="reqNeeds">(.*?)</tr>', block, re.S)
        needs = norm_text(needs_m.group(1)) if needs_m else ""
        earned_m = re.search(r'<tr class="reqEarned">(.*?)</tr>', block, re.S)
        earned = norm_text(earned_m.group(1)) if earned_m else ""
        subreqs = [norm_text(m.group(1)) for m in re.finditer(r'<span class="subreqTitle[^"]*">(.*?)</span>', block, re.S)]
        reqs[rname] = {
            "id": rname,
            "title": title,
            "status": status,
            "credits": credits,
            "gpa": gpa,
            "needs": needs,
            "earned": earned,
            "subreqs": subreqs[:5],
            "pools": parse_pools(block),
            "courses": parse_course_rows(block),
        }
    # page-level labels
    headers = [norm_text(m.group(1)) for m in re.finditer(r'<div class="reqHeader">\s*<h3[^>]*>(.*?)</h3>', page, re.S)]
    m = re.search(r"Student ID.*?<t[dh][^>]*>\s*([0-9]+)", page, re.S)
    meta = {
        "headers": headers[:6],
    }
    return {"path": path, "page": page, "requirements": reqs, "meta": meta}


def parse_apas(path: str) -> dict:
    """Parse an APAS report. Accepts the HTML export or a PDF of the audit."""
    with open(path, "rb") as fh:
        magic = fh.read(5)
    if path.lower().endswith(".pdf") or magic.startswith(b"%PDF"):
        return parse_apas_pdf(path)
    return parse_apas_page(path)


def table_to_rows(text: str) -> list[list[str]]:
    """Parse either markdown-pipe tables or ordinary CSV course reports."""
    lines = text.splitlines()
    rows = []
    for line in lines:
        if not line.strip():
            continue
        if line.lstrip().startswith("|"):
            parts = [p.strip() for p in line.strip().strip("|").split("|")]
        else:
            try:
                parts = next(csv.reader(io.StringIO(line)))
            except StopIteration:
                continue
            parts = [p.strip() for p in parts]
        if len(parts) >= 13:
            rows.append(parts[:13])
    return rows


def parse_catalog(path: str) -> dict[str, dict]:
    raw = open(path, encoding="utf-8", errors="replace").read()
    cat: dict[str, dict] = {}
    header_seen = False
    for parts in table_to_rows(raw):
        if not header_seen and "Course subject code" in parts[0]:
            header_seen = True
            continue
        subject, number, name, campus, desc, cmin, cmax = parts[0], parts[1], parts[2], parts[3], parts[4], parts[5], parts[6]
        if not re.match(r"^[A-Z]{2,5}$", subject.strip()) or not re.match(r"^[0-9]{3,4}[A-Z]?$", number.strip()):
            continue
        code = f"{subject.strip()} {number.strip()}"
        try:
            credits = float(cmin)
        except ValueError:
            credits = 0.0
        offered = parts[12] if len(parts) > 12 else ""
        cat[code] = {
            "code": code,
            "title": name.strip(),
            "credits": credits,
            "offered": offered.strip(),
            "desc": re.sub(r"\s+", " ", desc.strip()),
        }
    return cat


# Courses that live after "MBA" in the course report, so they are missing when
# only a partial export is available. Values come from the UMD Duluth catalog
# (catalog.prod.coursedog.com) and the official BSCpE sample plan.
MANUAL_CATALOG = {
    "PHIL 3222": {"title": "Medical Ethics", "credits": 4, "offered": "Periodic Fall & Spring",
                  "desc": "prereq: none listed in supplied data"},
    "PHIL 3242": {"title": "Values and Technology", "credits": 3, "offered": "Every Fall",
                  "desc": "Engineering ethics and technology (UMD Applied Ethics list, LE Humanities)."},
    "PHIL 3325": {"title": "Environmental Ethics", "credits": 4, "offered": "Periodic Fall & Spring",
                  "desc": "prereq: none listed in supplied data"},
    "STAT 3611": {"title": "Introduction to Probability and Statistics", "credits": 4,
                  "offered": "Every Fall, Spring & Summer",
                  "desc": "prereq: Math 1290 or 1296 (UMD catalog)."},
    "WRIT 1120": {"title": "Writing and Information Literacy", "credits": 3,
                  "offered": "Every Fall, Spring & Summer", "desc": "College writing (UMD catalog)."},
    "WRIT 3130": {"title": "Advanced Writing: Engineering", "credits": 3,
                  "offered": "Every Fall, Spring & Summer",
                  "desc": "pre-req: WRIT 1120 (or MNTC/AA) and 60 credits (UMD catalog)."},
    "PHYS 2013": {"title": "General Physics I", "credits": 3, "offered": "Every Fall & Spring",
                  "desc": "Calculus-based physics I."},
    "PHYS 2014": {"title": "General Physics Lab I", "credits": 1, "offered": "Every Fall & Spring",
                  "desc": "Physics I lab."},
    "PHYS 2015": {"title": "General Physics II", "credits": 3, "offered": "Every Fall & Spring",
                  "desc": "Calculus-based physics II."},
    "PHYS 2016": {"title": "General Physics Lab II", "credits": 1, "offered": "Every Fall & Spring",
                  "desc": "Physics II lab."},
    "CD 4222": {"title": "Machine Learning (cross-listed / consent)", "credits": 3, "offered": "Check catalog",
                "desc": "Listed in the APAS EE elective category 2 pool; not found in the supplied catalog export."},
    "POL 1011": {"title": "US Government & Politics", "credits": 3, "offered": "Every Fall & Spring",
                  "desc": "Taken course from the APAS report (P subject is after MBA in the truncated catalog export)."},
}

# Pool keys the web app reads for each report. If a PDF/HTML parse does not
# produce them, the input layout or program is wrong, so fail with a clear
# error instead of silently writing an incomplete audit.json.
REQUIRED_CE_POOLS = [
    "ORALCOMM:0", "WRIT:0", "RACEJUST:0", "FINEARTS2:0", "FINEARTS2:1",
    "HUMAN:0", "SOCSCI:0", "CULTDIV:0", "NATSCI2:0", "NATSCILAB:0",
    "MCOR2CPE:0", "MCOR3CPE:0", "MCOR4CPE:0", "MCOR4CPE:1", "MCOR5CPE:0",
    "MFND4CPE:0", "MFND5CPE:0", "MFND6CPE:0", "MELE-CPE:0", "MELE-CPE:1",
    "MELE-CPE:2", "MADV-3130:0",
]
REQUIRED_ART_POOLS = ["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"]


def check_apas(page: dict, label: str, required_pools: list[str], taken_key: str) -> None:
    reqs = page.get("requirements", {})
    problems: list[str] = []
    if not reqs:
        problems.append("no requirements found")
    pool_keys = {
        f"{rname}:{idx}"
        for rname, req in reqs.items()
        for idx, _pool in enumerate(req.get("pools", []))
    }
    missing = [key for key in required_pools if key not in pool_keys]
    if missing:
        problems.append("missing course pools: " + ", ".join(missing))
    taken = reqs.get(taken_key, {}).get("courses", [])
    if not taken:
        problems.append(f"no course rows found for the {taken_key} table")
    if problems:
        raise SystemExit(
            f"error: could not read the expected requirements from {label}:\n  - "
            + "\n  - ".join(problems)
            + "\nCheck that the file is a complete APAS audit report for the expected program (HTML export or PDF)."
        )


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument(    "--ce", default=os.environ.get("APAS_CE", "../APAS-CE.html"))
    ap.add_argument("--art", default=os.environ.get("APAS_ART", "../APAS-ART.html"))
    ap.add_argument("--catalog", default="data/catalog-courses.csv")
    ap.add_argument("--out", default="src/data/audit.json")
    args = ap.parse_args()

    here = os.path.dirname(os.path.abspath(__file__))
    root = os.path.dirname(here)
    def abspath(p: str) -> str:
        return p if os.path.isabs(p) else os.path.join(root, p)

    ce = parse_apas(abspath(args.ce))
    art = parse_apas(abspath(args.art)) if os.path.exists(abspath(args.art)) else None
    check_apas(ce, os.path.basename(ce["path"]), REQUIRED_CE_POOLS, "NEEDTOTHR")
    if art:
        check_apas(art, os.path.basename(art["path"]), REQUIRED_ART_POOLS, "NCOREARTM")
    catalog = parse_catalog(abspath(args.catalog))

    # apply manual catalog entries where the export is missing or thin
    for code, info in MANUAL_CATALOG.items():
        base = catalog.get(code, {})
        catalog[code] = {
            "code": code,
            "title": info["title"],
            "credits": info["credits"],
            "offered": info["offered"],
            "desc": info.get("desc", base.get("desc", "")),
        }

    # ---- requirement pools -------------------------------------------------
    pools: dict[str, list[str]] = {}
    for page_name, page in (("ce", ce), ("art", art)):
        if not page:
            continue
        for rname, req in page["requirements"].items():
            if not req["pools"]:
                continue
            for idx, pool in enumerate(req["pools"]):
                pools[f"{rname}:{idx}"] = pool

    # ---- taken / locked courses -------------------------------------------
    # Degree-applicable credits list from the CE audit + minor core table.
    taken_rows: list[dict] = []
    if ce:
        taken_rows += ce["requirements"].get("NEEDTOTHR", {}).get("courses", [])
    if art:
        taken_rows += art["requirements"].get("NCOREARTM", {}).get("courses", [])
    # fall back to the full credit table if NEEDTOTHR is not present
    if not taken_rows and ce:
        taken_rows = ce["requirements"].get("DEGCR124", {}).get("courses", [])

    by_code: dict[str, dict] = {}
    for row in taken_rows:
        code = row["code"]
        if code in by_code:
            # prefer a non-withdrawn, later record
            prev = by_code[code]
            if prev["grade"] == "W" and row["grade"] != "W":
                by_code[code] = row
            continue
        by_code[code] = row
    # grade/term from the Minimum Degree Credits table can be more up-to-date
    if ce:
        for row in ce["requirements"].get("DEGCR124", {}).get("courses", []):
            if row["code"] in by_code and row["grade"] != "W":
                prev = by_code[row["code"]]
                if prev["grade"] in ("AF", "T3", "T4", "T5") or prev["flags"] in ("FT", "IP"):
                    by_code[row["code"]] = {**prev, "term": row["term"], "grade": row["grade"],
                                            "flags": row["flags"], "credits": row["credits"]}
    term_order = ["SP23", "F 23", "SP24", "F 24", "SP25", "F 25", "SP26", "F 26", "SP27", "F 27",
                  "SP28", "F 28", "SP29", "F 29", "SP30", "F 30"]
    taken = []
    for code, row in by_code.items():
        flags = (row.get("flags") or "").upper()
        grade = (row.get("grade") or "").upper()
        in_progress = any(f in flags for f in ("IP", "FT")) or grade in ("AF", "IP", "FT")
        title = row.get("title", "") or catalog.get(code, {}).get("title", "")
        taken.append({
            "code": code,
            "term": row["term"],
            "credits": row["credits"],
            "grade": grade,
            "inProgress": in_progress,
            "title": title,
        })
    taken.sort(key=lambda r: (term_order.index(r["term"]) if r["term"] in term_order else 99, r["code"]))

    # ---- catalog lookup table (title, credits, typical offering) ----------
    # Every course in the catalog export is kept so the "Add course" picker can
    # search the whole catalog, not only the APAS lists. Unknown metadata is
    # stored as empty/None so the UI can show a clear "not in export" note.
    catalog_out = {}
    for code in sorted(catalog):
        info = catalog[code]
        catalog_out[code] = {"title": info["title"], "credits": info["credits"], "offered": info["offered"]}

    # ---- requirement summaries for the audit panel -------------------------
    req_summary = []
    for page in (ce, art):
        if not page:
            continue
        for rname, req in page["requirements"].items():
            if req["title"] in (None, "", rname):
                continue
            req_summary.append({
                "id": rname,
                "title": req["title"],
                "status": req["status"],
                "credits": req["credits"],
                "gpa": req["gpa"],
                "needs": req["needs"],
                "earned": req["earned"],
            })

    out = {
        "meta": {
            "generatedAt": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds"),
            "generator": "scripts/build-data.py",
            "note": "Parsed deterministically from APAS reports (HTML export or PDF via pdftotext) and the UMD catalog export. No AI involved.",
            "sources": [
                {"file": os.path.basename(ce["path"]), "kind": "apas", "program": "Computer Engineering BSCpE"},
                *([{"file": os.path.basename(art["path"]), "kind": "apas", "program": "Arts in Media Minor"}] if art else []),
                {"file": os.path.basename(args.catalog), "kind": "catalog", "program": "UMD courses report"},
            ],
        },
        "taken": taken,
        "pools": pools,
        "requirementsSummary": req_summary,
        "catalog": catalog_out,
    }

    out_path = abspath(args.out)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
        fh.write("\n")
    print(f"wrote {out_path}: {len(taken)} taken courses, {len(pools)} pools, {len(catalog_out)} catalog entries")
    return 0


if __name__ == "__main__":
    sys.exit(main())
