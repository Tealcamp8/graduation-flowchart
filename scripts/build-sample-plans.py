#!/usr/bin/env python3
"""Build src/data/samplePlans.json from https://sampleplan.umn.edu/duluth-sample-plans.

The UMD Duluth sample-plan page links each program to a Google Sheet. This
script fetches the page, reads each linked sheet as CSV (Google's gviz CSV
export), parses the Fall/Spring (and optional Summer) semester grid, and
writes a compact JSON file used by the browser app.

No third-party Python packages are needed. Network access is needed only when
this script is run; the app reads the generated JSON from the repo.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import re
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from html.parser import HTMLParser
from pathlib import Path

PAGE_URL = "https://sampleplan.umn.edu/duluth-sample-plans"
USER_AGENT = "Mozilla/5.0 (GradFlow sample plan builder)"
CODE_RE = re.compile(r"^[A-Z]{2,5}\s+\d{3,4}[A-Z]?$")
GID_RE = re.compile(r"(?:[?#&]gid=)(\d+)")
DOC_RE = re.compile(r"/spreadsheets/d/([^/?#]+)")


class LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[dict[str, str | None]] = []
        self._href: str | None = None
        self._text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "a":
            self._href = dict(attrs).get("href")
            self._text = []

    def handle_data(self, data: str) -> None:
        if self._href is not None:
            self._text.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag != "a" or self._href is None:
            return
        href = self._href
        title = clean(" ".join(self._text))
        self._href = None
        self._text = []
        if "docs.google.com/spreadsheets" not in href:
            return
        doc_match = DOC_RE.search(href)
        if not doc_match or not title:
            return
        gid_match = GID_RE.search(href)
        self.links.append(
            {
                "title": title,
                "doc": doc_match.group(1),
                "gid": gid_match.group(1) if gid_match else None,
                "href": href,
            }
        )


def clean(value: str | None) -> str:
    text = (value or "").replace("\u00a0", " ").replace("\n", " ")
    return re.sub(r"\s+", " ", text).strip()


def parse_number(value: str | None) -> float | None:
    text = clean(value)
    match = re.match(r"^(\d+(?:\.\d+)?)$", text)
    return float(match.group(1)) if match else None


def fetch_text(url: str, expect_csv: bool = True, retries: int = 3, timeout: int = 30) -> str:
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                data = response.read().decode("utf-8-sig", errors="replace")
            if expect_csv and data.lstrip().startswith("<"):
                raise ValueError("expected CSV but received HTML")
            return data
        except Exception as error:  # noqa: BLE001 - retry any network/parse error
            last_error = error
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Could not fetch {url}: {last_error}")


def sheet_csv_url(doc: str, gid: str | None) -> str:
    url = f"https://docs.google.com/spreadsheets/d/{doc}/gviz/tq?tqx=out:csv"
    if gid:
        url += f"&gid={gid}"
    return url


def clean_placeholder(course: str, title: str) -> str:
    if course.upper() == "LE" and title:
        label = f"LE {title}"
    else:
        label = course or title
    label = re.sub(r"\s*\(choose from list of approved courses\)", "", label, flags=re.I)
    label = re.sub(r"\s*\(3 Bio Elective courses must have a Lab portion\)", "", label, flags=re.I)
    return clean(label)


def parse_plan(link: dict[str, str | None], csv_text: str) -> dict | None:
    rows = list(csv.reader(io.StringIO(csv_text)))
    college = None
    sheet_title = None
    total_credits = None

    for row in rows[:8]:
        joined = " ".join(clean(cell) for cell in row if cell.strip())
        if college is None and "University of Minnesota Duluth" in joined:
            match = re.search(r"University of Minnesota Duluth\s+(.+?)(?:\s+The sample plan|$)", joined)
            if match:
                college = clean(match.group(1))
        for index, cell in enumerate(row):
            text = clean(cell)
            if "Sample Plan:" in text and sheet_title is None:
                sheet_title = clean(text.split("Sample Plan:", 1)[1])
            if "TOTAL CREDITS:" in text and total_credits is None:
                same_cell = re.search(r"TOTAL CREDITS:\s*(\d+)", text)
                if same_cell:
                    total_credits = int(same_cell.group(1))
                else:
                    for nxt in row[index + 1 :]:
                        nxt_clean = clean(nxt)
                        lead = re.match(r"^(\d+)", nxt_clean)
                        if lead:
                            total_credits = int(lead.group(1))
                            break

    # Standard sheets use three 5-column blocks: Fall (0..3), Spring (5..8),
    # and an optional Summer block (10..13). Empty cells keep the fixed offsets.
    bases = (0, 5, 10)
    block_terms: list[list[list[list]]] = [[], [], []]
    current: list[list[list]] = [[], [], []]
    started = [False, False, False]

    for row in rows:
        cells = [clean(cell) for cell in row] + [""] * 16
        for block, base in enumerate(bases):
            course, title, credit_text, le = cells[base], cells[base + 1], cells[base + 2], cells[base + 3]

            if course.lower() == "course" or title.lower() == "title":
                started[block] = True
                continue
            if "term credits" in title.lower() or "term credits" in course.lower():
                block_terms[block].append(current[block])
                current[block] = []
                started[block] = True
                continue

            if not (course or title):
                continue
            if any(
                marker in f"{course} {title}"
                for marker in (
                    "University of Minnesota Duluth",
                    "The sample plan below",
                    "Sample Plan:",
                    "TOTAL CREDITS",
                )
            ):
                continue
            if course == "Course" and ("Title" in title or "Semester" in title):
                continue
            if "Term credits" in f"{course} {title}":
                continue

            if not started[block]:
                if not (course or title or credit_text):
                    continue
                started[block] = True

            credits = parse_number(credit_text)
            if credits is None or credits <= 0:
                continue

            code = None
            placeholder = None
            normalized = re.sub(r"\s+", " ", course.upper()).strip()
            if CODE_RE.match(normalized):
                code = normalized
            else:
                placeholder = clean_placeholder(course, title)
                if not placeholder:
                    continue

            value: list = [code, int(credits) if credits.is_integer() else credits]
            if placeholder:
                value = [None, placeholder, value[1]]
            if le:
                value.append(clean(le))
            current[block].append(value)

    max_years = max((len(terms) for terms in block_terms), default=0)
    terms = []
    for year_index in range(max_years):
        for block, season in ((0, "fall"), (1, "spring"), (2, "summer")):
            if year_index < len(block_terms[block]) and block_terms[block][year_index]:
                terms.append(
                    {
                        "year": year_index + 1,
                        "season": season,
                        "courses": block_terms[block][year_index],
                    }
                )
    if not terms:
        return None

    title = clean(str(link["title"]))
    if "…" in title or title.endswith("..."):
        # The directory page truncates a few long link labels. Keep the visible
        # program name and label the alternate 2-year transfer plan clearly.
        base = re.sub(r"(?:…|\.\.\.)$", "", title).strip()
        base = re.sub(r"\s*\(\d+\s*yr\s*trans.*$", "", base, flags=re.I).strip()
        title = f"{base} (2-year transfer)" if base else (sheet_title or title)
    doc = str(link["doc"])
    gid = link["gid"] or "0"
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-") or "plan"
    return {
        "id": f"{slug}-{doc[-6:]}-{gid}",
        "title": title,
        "college": college,
        "totalCredits": total_credits,
        "sheet": f"https://docs.google.com/spreadsheets/d/{doc}/edit#gid={gid}",
        "terms": terms,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--out",
        default=str(Path(__file__).resolve().parents[1] / "src" / "data" / "samplePlans.json"),
        help="Output JSON path (default: src/data/samplePlans.json)",
    )
    parser.add_argument("--page-url", default=PAGE_URL, help="Sample plan directory page")
    parser.add_argument("--workers", type=int, default=6, help="Parallel sheet downloads")
    args = parser.parse_args()

    print(f"Fetching {args.page_url}", flush=True)
    page = fetch_text(args.page_url, expect_csv=False)
    link_parser = LinkParser()
    link_parser.feed(page)
    links = link_parser.links
    if not links:
        print("No Google Sheets sample-plan links found on the page.", file=sys.stderr)
        return 1
    print(f"Found {len(links)} sample-plan sheets", flush=True)

    def load(link: dict[str, str | None]) -> tuple[dict[str, str | None], dict | None]:
        csv_text = fetch_text(sheet_csv_url(str(link["doc"]), link["gid"]))
        return link, parse_plan(link, csv_text)

    results: list[dict] = []
    failures: list[str] = []
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {pool.submit(load, link): link for link in links}
        for done, future in enumerate(as_completed(futures), start=1):
            link = futures[future]
            try:
                _, plan = future.result()
            except Exception as error:  # noqa: BLE001
                failures.append(f"{link['title']}: {error}")
                continue
            if plan is None:
                failures.append(f"{link['title']}: no semester rows found")
                continue
            results.append(plan)
            if done % 25 == 0 or done == len(links):
                print(f"  parsed {done}/{len(links)}", flush=True)

    if failures:
        print(f"Failed to parse {len(failures)} sample plan(s):", file=sys.stderr)
        for failure in failures[:20]:
            print(f"  - {failure}", file=sys.stderr)
        return 1

    # Keep the page order for stable output.
    order = {link["title"]: index for index, link in enumerate(links)}
    results.sort(key=lambda plan: order.get(plan["title"], 10**9))
    payload = {
        "source": PAGE_URL,
        "generatedAt": time.strftime("%Y-%m-%d"),
        "plans": results,
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    total_terms = sum(len(plan["terms"]) for plan in results)
    total_rows = sum(len(term["courses"]) for plan in results for term in plan["terms"])
    print(f"Wrote {len(results)} plans, {total_terms} terms, {total_rows} course rows to {out_path}")
    print(f"File size: {out_path.stat().st_size / 1024:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
