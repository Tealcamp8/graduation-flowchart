# GradFlow

Turn APAS degree audits into an interactive graduation plan flow chart.

GradFlow is a small React + TypeScript web app. It shows each semester as a column, each course as a card inside its requirement box, and each prerequisite as an arrow. Every decision is made by plain deterministic rules (APAS course pools, catalog offering text, credit arithmetic). **No AI model is used.**

The bundled data set is the University of Minnesota Duluth **Computer Engineering BSCpE** plan with the **Arts in Media Minor** and UMD Liberal Education requirements. You can also upload or paste an APAS Audit Results report for **any major or minor** — for example **Biology BA - Life Sciences** or **Accounting BAcc - Pre-Major** — and GradFlow builds the flow chart from that report in the browser.

---

## Plan analysis (bundled sample)

| Item | Result |
| --- | --- |
| APAS records recognized | 20 courses: 15 completed, 5 in progress (Spring 2027, 15 cr) |
| APAS credit summary | 74 credits earned, 35 credits left for the 124-credit minimum |
| Arts in Media minor | 21 credits (7 courses) inside the plan |
| Recommended plan | 105 credits over 7 terms, 15 credits each |
| Requirements met | 22 / 22 |
| Earliest finish | **Fall 2030** with 15 cr/term, no summer |
| 4-semester finish | Infeasible: needs about 26.3 cr/term (limit 15) |
| Without the minor | Spring 2030 (21 fewer credits) |
| Prerequisite arrows | 34 (7 come from completed/transfer work) |

The sample plan is feasible by default. It uses three double-duty courses to save credits: ART 1900 (Minor Core + Fine Arts), PHIL 3242 (Ethics + Humanities) and ECON 1022 (Economics + 2nd Social Sciences).

The default 105 credits match 15 credits in each term from Fall 2027 to Fall 2030. A lower credit cap or a target before Fall 2030 is flagged at once, so the trade-off is visible. Summer terms add Summer 2028/2029/2030 columns and can shorten the plan.

---

## Features

- **Semesters as columns.** Classes in the same semester sit in one column (`Transfer & AP`, past locked terms, then future editable terms F2027 …). Summer columns appear when summer classes are on or when a summer term holds a course.
- **Dotted choice boxes.** Clear a course and the box becomes a dotted box with the requirement name. Click it to open a picker with only the courses that satisfy that requirement. Search, see tags for other requirements a course also meets, see why an option is blocked, then click a row to fill the box.
- **Drag free courses between semesters.** Planned courses in future terms can be dropped on another term column or moved with the arrow buttons. Taken courses are locked: no drag, no clear.
- **Prerequisite arrows.** An SVG layer draws arrows between cards. Hard prerequisites are solid arrows; concurrent prerequisites are dashed. Hover or click a card to trace its arrows. A toggle shows or hides arrows from completed work. Broken orders turn red and are listed as issues.
- **Requirement outer box, course number, title, grade.** Every card sits in a section-colored frame whose chip names the requirement it fills. The card shows course number, title, credits, and the grade for taken courses. Extra rules a course also satisfies appear as small "also" chips.
- **Locked taken courses.** Completed cards are green-tinted with a lock icon; in-progress cards are amber-tinted. They stay in their real term.
- **Dark / light mode toggle** in the header (top of the page). The choice is saved in `localStorage` and applied before first paint.
- **APAS reports for any major or minor.** Click **APAS PDFs / paste text** in Plan inputs. Drop in or choose an APAS **Audit Results** PDF, or paste the report text, then apply. `pdf.js` reads the text locally in the page and a deterministic parser rebuilds the taken courses and requirement pools. Generic reports (any major or minor, such as Biology BA - Life Sciences or Accounting BAcc - Pre-Major) replace the active curriculum with empty dotted choice boxes for each remaining requirement; the bundled Computer Engineering + Arts in Media Minor reports keep their detailed layout and merge rules. **Restore bundled APAS data** brings the shipped data back.
- **Logic only.** Requirement pools, double-duty coverage, prerequisites, offering terms, credit caps, target term and summer rules are all computed in `src/lib/*.ts` with no AI calls. PDF upload and paste are parsed in the browser; files are never uploaded (only the app's own `pdf.js` assets load from its static host).
- **Save and load.** Download `gradflow-plan.json`, import it back, or copy a compact **seed code** (`GF1.` + base64url JSON). The seed dialog also accepts pasted JSON. The working plan autosaves to `localStorage`.

Plan inputs (top of the page):

| Input | Effect |
| --- | --- |
| APAS reports | **APAS PDFs / paste text** button: upload Audit Results PDFs or paste report text in the browser; the bundled `src/data/audit.json` is built offline by `scripts/build-data.py` |
| Expected final semester | Terms after it are flagged (cards get an "After target" chip) |
| Max credits per semester | Future terms over the limit get a credit issue |
| Summer classes | Adds Summer 2028+ columns between Spring and Fall |

### Checks the app runs

1. Prerequisite order and concurrency (including "or" options and min-credit rules such as WRIT 3130 and CS 3111 needing 60 credits).
2. Missing prerequisites (on or before the dependent term).
3. Offering terms from the catalog ("Every Fall", "Every Spring", "Periodic …", plus Odd/Even Year rules such as "Fall Odd Year" or "Fall Even, Spr & Summer Odd Yr").
4. Credit cap per future term.
5. Terms placed after the expected final semester.
6. Summer classes while summer terms are off.
7. Duplicate or retaken courses.
8. Courses with no catalog metadata (warning only).
9. Open choice boxes: a plan is feasible only when every requirement is met, no issue blocks it, and no dotted choice box is still open.

---

## Quick start

Prerequisites: [Bun](https://bun.sh) 1.1+ (used for install, scripts and `bun test`). Python 3.10+ and `pdftotext` (poppler-utils) are needed only to rebuild the data set.

```bash
cd graduation-flowchart
bun install
bun run dev        # http://127.0.0.1:5173
```

| Command | Purpose |
| --- | --- |
| `bun run dev` | Start the Vite dev server on 127.0.0.1 |
| `bun run build` | Type-check (`tsc --noEmit`) and build `dist/` |
| `bun run preview` | Serve the production build locally |
| `bun test` | Run the parser, storage, logic and serialization tests (62 tests) |
| `bun run typecheck` | Type-check only |
| `bun run data` | Rebuild `src/data/audit.json` from APAS reports |

No environment variables, accounts, backend or API keys are needed. Everything runs in the browser.

---

## Save formats

**Plan file (`gradflow-plan.json`)** — readable, pretty-printed JSON:

```json
{
  "app": "gradflow",
  "version": 1,
  "inputs": { "expectedFinal": "F2030", "maxCredits": 15, "includeSummer": false },
  "slots": { "core1-ee2212": { "course": "EE 2212", "term": "SP2028", "origin": "default" } },
  "extras": [{ "id": "x1", "code": "ART 1003", "term": "F2029" }]
}
```

**Seed code** — `GF1.` followed by base64url-encoded compact JSON of the same plan. It is plain text: copy it into notes, a message, or another browser.

`Import` and the seed dialog accept either form. Loading a plan replaces the current one. Invalid text shows an error and leaves the plan unchanged. `Reset to sample plan` restores the recommended 7-semester plan (inputs are kept).

`localStorage` keys: `gradflow-plan-v1` (plan), `gradflow-theme` (`light` / `dark`) and `gradflow-audit-v1` (APAS data loaded from a PDF or pasted text; absent when the bundled data is in use). Plan files and seed codes contain only the plan, not uploaded APAS data.

---

## APAS reports in the browser (PDF upload or copy-paste)

1. Click **APAS PDFs / paste text** in the Plan inputs card.
2. Do one or both of these:
   - **Upload PDFs:** drop an APAS Audit Results PDF on the drop area, or click **Choose PDF files** and select it.
   - **Paste text:** open the Audit Results PDF or page, select all text (Ctrl+A, Ctrl+C), paste it into the text box and click **Parse pasted text**.
3. Review the parsed report card: program name, number of taken courses, requirement count and any warnings.
4. Click **Apply APAS data** (or **Apply and replace data**). The taken cards, choice-box pools, requirements and checks update immediately.

Two report paths are supported, both with plain rules and no AI:

- **Bundled layout — Computer Engineering BSCpE and Arts in Media Minor.** You can load the Computer Engineering report, the Arts in Media Minor report, or both. Reports already applied are preloaded, so uploading a newer major keeps an applied minor (and the reverse); a newer report of the same kind replaces the earlier one in the dialog. Both reports present replace both bundled reports; if only one kind is loaded, the other kind stays from the bundled data. The Computer Engineering report needs all 22 expected lists and the minor report needs all 4; missing lists or unrelated text show a clear error. Planned copies of newly taken courses are removed automatically (their box becomes hidden).
- **Any other major or minor — generic APAS reports.** The parser reads the program name, requirement headings, sections, `Needs:` course counts and minimum credits, and every `Select from:` pool. It accepts both normal line-based text and densely flattened single-line exports, wrapped lines, repeated category blocks and page breaks inside a requirement. Applying a generic report replaces the whole active curriculum: requirements become `pool` requirements (count and/or minimum credits, where the report gives them), and empty dotted choice boxes are generated for the remaining requirements across future terms F2027–F2030. The plan is reset to those empty boxes because the old major's slots no longer apply. **Restore bundled APAS data** returns to Computer Engineering + Arts in Media Minor.

What the browser parser reads, with no AI:

- Requirement headings and `Select from:` course pools from the Audit Results printout (including wrapped lines and repeated category blocks).
- Course rows from **Degree-Applicable Program Credits**, the minor **Core** table or the report's program credit table: term, course, credits, grade, `AF` / `IP` / `FT` in-progress flags and titles. `W` attempts are dropped when a retake exists. Transfer grades such as `T3` and `T5` are kept. A zero-taken report needs a confirmation checkbox before it can be applied.

Course titles, credits and offering terms always come from the bundled catalog (`src/data/audit.json`). Courses that are missing from that catalog still appear in choice lists and taken cards, but have unknown-metadata warnings and zero credits; count-based requirements can still be met by filling their boxes, and credit-based requirements show how many credits are still needed. Prerequisite arrows remain limited to the curated prerequisite table, so generic programs only show arrows for overlapping known courses.

Privacy: text extraction uses the bundled `pdfjs-dist` worker in the browser. Files are not uploaded anywhere, and no APAS content is sent to a server. Uploaded data is saved only in this browser's `localStorage` (`gradflow-audit-v1`) so a refresh keeps it; **Restore bundled APAS data** removes that key. Real APAS files contain student PII and must not be committed to the repo.

Limits: generic parsing assumes the UMD APAS Audit Results heading and `Select from:` layout. It stores pool courses per requirement and does not infer cross-requirement exceptions (for example an AP or transfer course accepted outside a pool may still leave that requirement open). Scanned/image-only PDFs have no text layer and are rejected with a hint to paste text instead. Generic plans use the same fixed Fall 2027–Fall 2030 future-term grid and may place several boxes in one term when a report has many requirements.

---

## Data pipeline (APAS PDFs and HTML)

```bash
# From the project folder. APAS reports can be HTML exports or PDFs.
python3 scripts/build-data.py \
  --ce ../APAS-CE.pdf --art ../APAS-ART.pdf \
  --catalog data/catalog-courses.csv \
  --out src/data/audit.json
```

- `--ce` — APAS report for the degree program (Computer Engineering BSCpE). HTML export or PDF.
- `--art` — APAS report for the minor (Arts in Media Minor). HTML export or PDF.
- `--catalog` — UMD courses report CSV (`data/catalog-courses.csv`, subjects A–MBA).

How it works, with no AI:

1. **HTML input:** `scripts/build-data.py` reads each `<div class="requirement" rname="…">` block: status, "Select from" pools and course tables.
2. **PDF input:** `scripts/apas_pdf.py` runs `pdftotext -layout` and parses text blocks: `Requirement: <title>`, `Select from:` lists, and course rows (`Term Course Credit Grade Status Title`). Requirement titles map to the same keys as the HTML `rname` values. `pdftotext` comes from poppler-utils (`apt install poppler-utils`, `brew install poppler`). This offline parser expects the `Requirement:`-prefixed layout used by the parity-check PDFs; real APAS Audit Results PDFs (plain headings without `Requirement:`) are read by the in-browser importer instead.
3. Pools are normalized to `DEPT 1234` codes. Taken courses come from the degree-applicable credits table (major) and the minor Core table.
4. `MANUAL_CATALOG` in `build-data.py` fills a few courses missing from the truncated catalog export (WRIT 1120/3130, STAT 3611, PHIL 3222/3242/3325, PHYS 2013–2016, CD 4222, POL 1011).
5. A sanity check stops with a clear error if the expected pools or course tables are missing, so a wrong or unreadable file does not silently produce an incomplete `audit.json`.
6. Output: `src/data/audit.json` with `taken` (20), `pools` (26 lists, 475 slots, 411 unique courses), `requirementsSummary`, `catalog` (1,822 entries) and `meta`.

**Parity check:** building from PDFs generated from the sample APAS reports gives the same 20 taken courses (terms, credits, grades, in-progress flags), the same 26 pool keys with identical course sets, and the same catalog as the HTML path. The repo ships the HTML-derived `src/data/audit.json`.

Notes:

- Raw APAS files contain personal student data. They are **not** committed here and are listed in `.gitignore`. Put your own reports anywhere and pass their paths.
- The bundled data set is built offline by `scripts/build-data.py`. The app can also load APAS reports at runtime in the browser (**APAS PDFs / paste text**) without rebuilding; that path parses real Audit Results PDFs and pasted text and stores the override only in this browser. The offline pipeline still needs to be rerun to change the shipped `src/data/audit.json` and catalog.
- The catalog CSV is truncated at subject MBA, so 133 of the 411 pool courses have no catalog title/credits/offering. The picker still lists them and marks unknown metadata; the sample plan does not need them.

---

## Logic engine

| File | Role |
| --- | --- |
| `src/lib/curriculum.ts` | Bundled requirement definitions (22 degree + 1 support), 31 template slots, default plan, pool lookup, catalog lookup, section labels; generic runtime curriculum builder, active-program signature and restore snapshot |
| `src/lib/coverage.ts` | Decides which requirements a set of courses meets (credit totals, category minimums, pool counts, double-duty "also" tags) |
| `src/lib/prereqs.ts` | Hand-curated prerequisite and concurrency table for EE, CS, MATH, PHYS, WRIT, ART and related courses |
| `src/lib/validate.ts` | `evaluatePlan`: requirements, issues, credit-by-term, arrows, feasibility |
| `src/lib/terms.ts` | Term IDs (`F2027`, `SP2028`, …), labels, ordering, past/future tests |
| `src/lib/state.ts` | Reducer: inputs, fill/clear/hide slot, move slot, add/move/remove extra, load, reset |
| `src/lib/board.ts` | Builds the semester columns shown on the board |
| `src/lib/serialize.ts` | Seed encode/decode, plan file export/import, storage JSON |
| `src/lib/apasParser.ts` | Deterministic parser for APAS Audit Results text from PDFs or paste: bundled CE/Arts layout and generic any-major/minor requirements, pools and taken rows |
| `src/lib/pdfExtract.ts` | Browser PDF text extraction with `pdfjs-dist`; loaded lazily on first PDF upload |
| `src/lib/pdfLines.ts` | Rebuilds readable text rows from pdf.js text items (baselines, left-to-right order, gaps) |
| `src/lib/auditStore.ts` | Bundled data snapshot, per-report validation, bundled merge rules, generic report storage/apply/restore, `localStorage` persistence |

Double-duty courses are handled globally: a course placed once can satisfy several requirements at the same time. The small "also" chips on the outer boxes are derived from the coverage result, so they change with the chosen course (for example PHIL 3242 covers Humanities, but PHIL 3222 does not). Senior Design is special-cased: EE 4951 hides the EE 4899 + EE 4999 slots, and clearing it restores them.

---

## Project structure

```
graduation-flowchart/
├── index.html                  # Page shell + pre-paint theme script + inline favicon
├── package.json / bun.lock
├── tsconfig.json / vite.config.ts   # base "./" so dist/ works on GitHub Pages
├── data/
│   └── catalog-courses.csv     # UMD courses report (A–MBA)
├── scripts/
│   ├── build-data.py           # APAS (HTML/PDF) + catalog -> src/data/audit.json
│   └── apas_pdf.py             # APAS PDF text parser (pdftotext -layout)
├── src/
│   ├── App.tsx / main.tsx
│   ├── styles.css              # Theme tokens, layout, cards, edges, modals
│   ├── components/             # Header, PlanInputs, SummaryPanel, Board, BoardCard,
│   │                           # ChoiceSlot, CoursePicker, PrereqArrows, SeedDialog,
│   │                           # ApasImportDialog, icons
│   ├── data/audit.json         # Generated data set (do not edit by hand)
│   └── lib/                    # Logic modules and tests (logic, serialize, apasParser, auditStore, pdfLines)
└── .github/workflows/ci.yml    # bun install, bun test, bun run build
```

---

## Tests

`bun test` runs 62 tests in `src/lib/logic.test.ts`, `src/lib/serialize.test.ts`, `src/lib/apasParser.test.ts`, `src/lib/auditStore.test.ts`, `src/lib/pdfLines.test.ts` and `src/lib/genericApas.test.ts`. The logic and serialization suites cover requirement coverage, double-duty courses and their derived "also" chips, the default plan (105 credits, 7 terms, 34 edges), clearing slots and open-box feasibility, prerequisite violations, Odd/Even Year offering rules, credit limits, target term overshoot, summer rules, duplicates, seed round-trips, invalid input and plan-file compatibility. The APAS parser/store/PDF-line suites cover realistic synthetic major and minor reports, wrapped and inline pools, course-row flags and `W` retakes, combined pastes, incomplete/unrelated text errors, same-kind replacement that keeps an uploaded report of the other kind, single-report merge rules, apply/restore, plan reconciliation for newly taken courses, malformed stored overrides, `localStorage` persistence, re-evaluation after an uploaded report changes taken courses, and PDF text-item row reconstruction. The generic APAS suite covers Biology-style and dense Accounting-style reports, missing-requirement errors, generic runtime slots and taken labels, requirement evaluation with counts and minimum credits, restoring the bundled curriculum, and validation of stored generic audits.

---

## Limitations and good practice

- The detailed rules in `curriculum.ts` and `prereqs.ts` describe the bundled UMD Computer Engineering + Arts in Media Minor + Liberal Education plan. Generic APAS reports use the requirements parsed from that report as simpler pool requirements (count and/or minimum credits), with empty choice boxes distributed across future terms; they do not reconstruct the bundled program's hand-curated slot layout or special cases such as Senior Design.
- In generic mode, prerequisite and concurrency arrows exist only for courses in the curated `PREREQS` table; other courses show no arrows. Always confirm prerequisites, "or" options, exceptions and consent requirements with an advisor.
- Course titles, credits and offering terms stay on the bundled catalog for both bundled and generic reports. New courses from a later catalog year show unknown-metadata warnings and zero credits, and AP/transfer exceptions outside the listed pools may leave boxes open. Scanned PDFs need pasted text.
- A generic upload replaces the whole active curriculum and resets the plan to empty choice boxes; save a plan or seed code first if you want to keep it. Only one generic report is active at a time.
- Always click `Save .json` or copy a seed code before changing plans; browser storage is per browser and can be cleared.
- The app does not write to APAS or register you for classes.

---

## Publish on GitHub Pages

`vite.config.ts` sets `base: "./"`, so the built files use relative paths.

1. Run `bun run build`.
2. Push the project to GitHub.
3. Either enable **Settings → Pages → Deploy from a branch** with a `gh-pages`/`docs` branch that contains `dist/`, or add an Actions workflow that uploads `dist/` with `actions/upload-pages-artifact` and deploys it with `actions/deploy-pages`.

The included CI workflow runs `bun test` and `bun run build` on pushes and pull requests.

---

## License

MIT — see [LICENSE](LICENSE).
