# GradFlow

Turn APAS degree audits into an interactive graduation plan flow chart.

GradFlow is a small React + TypeScript web app. It shows each semester as a column, each course as a card inside its requirement box, and each prerequisite as an arrow. Every decision is made by plain deterministic rules (APAS course pools, catalog offering text, credit arithmetic). **No AI model is used.**

The bundled data set is the University of Minnesota Duluth **Computer Engineering BSCpE** plan with the **Arts in Media Minor** and UMD Liberal Education requirements. You can also upload or paste an APAS Audit Results report for **any major or minor** — for example **Biology BA - Life Sciences** or **Accounting BAcc - Pre-Major** — and GradFlow builds the flow chart from that report in the browser, then smart-fills the open requirement boxes. Official [UMD Duluth sample plans](https://sampleplan.umn.edu/duluth-sample-plans) live in a separate read-only **Sample plans** view and never overwrite your working plan.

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

- **Semesters as columns.** Classes in the same semester sit in one column (`Transfer & AP`, past locked terms, then future editable terms starting Summer 2027). Summer columns appear from Summer 2027 when summer classes are on or when a summer term holds a course.
- **Dotted choice boxes.** Clear a course and the box becomes a dotted box with the requirement name. Click it to open a picker with only the courses that satisfy that requirement. Search, see tags for other requirements a course also meets, see why an option is blocked, then click a row to fill the box.
- **Drag free courses between semesters.** Planned courses in future terms can be dropped on another term column or moved with the arrow buttons. Taken courses are locked: no drag, no clear.
- **Prerequisite arrows.** An SVG layer draws arrows between cards. Hard prerequisites are solid arrows; concurrent prerequisites are dashed. Hover or click a card to trace its arrows. A toggle shows or hides arrows from completed work. Broken orders turn red and are listed as issues.
- **Requirement outer box, course number, title, grade.** Every card sits in a section-colored frame whose chip names the requirement it fills. The card shows course number, title, credits, and the grade for taken courses. Extra rules a course also satisfies appear as small "also" chips.
- **Locked taken courses.** Completed cards are green-tinted with a lock icon; in-progress cards are amber-tinted. They stay in their real term.
- **Dark / light mode toggle** in the header (top of the page). The choice is saved in `localStorage` and applied before first paint.
- **APAS reports for any major or minor.** Click **APAS PDFs / paste text** in Plan inputs. Drop in or choose an APAS **Audit Results** PDF, or paste the report text, then apply. `pdf.js` reads the text locally in the page and a deterministic parser rebuilds the taken courses and requirement pools. Applying a report starts from empty requirement boxes (keeping your inputs) and immediately runs **smart fill**, placing valid classes with the same credit limit, target term, offering checks, prerequisites and summer setting, then shows the result note with placed classes and remaining gaps. Generic reports (any major or minor, such as Biology BA - Life Sciences or Accounting BAcc - Pre-Major) replace the active curriculum with empty dotted choice boxes; the bundled Computer Engineering + Arts in Media Minor reports keep their detailed layout and merge rules. **Restore bundled APAS data** brings the shipped data back.
- **Official UMD Duluth sample plans in a separate read-only view.** **Sample plans** in the header opens a searchable browser of the 203 bundled UMD Duluth sample plans from [sampleplan.umn.edu/duluth-sample-plans](https://sampleplan.umn.edu/duluth-sample-plans). Search by program or college, select a plan, and see its terms and courses (titles and placeholders) without changing your working plan or inputs. When an uploaded generic program matches a plan by normalized title, that plan is highlighted as the closest match and selected first; uploading never loads its courses into your boxes. `src/data/samplePlans.json` still holds the source data used by this preview.
- **Delete future classes and fill from the requirements checklist.** **Delete future classes** in Plan inputs removes every scheduled future class and additional course at once (locked history cards, inputs, hidden boxes and the class bank stay), leaving the requirement boxes open. Open **Requirement checklist** in the summary card to use **Smart fill requirements** for all unmet requirements and open boxes, or use the **Smart fill** button on any unmet requirement row to fill just that requirement with valid classes.
- **Requirements bank docked at the bottom.** The fixed bottom dock shows **Open requirements** derived from the live requirement results and open choice boxes, plus a **Saved courses** tab for extra or unscheduled classes; **Hide / Show** collapses it. Each requirement card names its section, status, open boxes and a ranked list of unused courses that can fill it (courses covering other unmet requirements are favored). Drag a course chip into a term to place it, use **Choose** to open the picker for an open box, or use **Smart fill** on that card to fill just that requirement. **Smart fill** in the dock header fills all open requirements and places checked saved courses; **Add class** searches the catalog; **Auto-place selected** in Saved courses schedules checked classes. Drag a planned card down to the dock to unschedule it into Saved courses. Saved courses are saved in plans, seed codes and `localStorage`.
- **Eligible terms light up while dragging.** While dragging a requirement chip, saved course, or planned card, each future semester column shows whether it can accept it. Eligible columns turn green and show the credit arithmetic (`before + course = after / max cr`), the requirement the course fills, and **Check catalog** when offering data is unknown. Blocked columns show the reason (offering term, credit cap, prerequisite, target term, summer setting, already completed/planned, or current term), and drops are refused on blocked columns. Moving a planned card also simulates the move so prerequisite chains on dependent courses stay valid.
- **Logic only.** Requirement pools, double-duty coverage, prerequisites, offering terms, credit caps, target term, summer rules and auto-placement are all computed in `src/lib/*.ts` with no AI calls. PDF upload and paste are parsed in the browser; files are never uploaded (only the app's own `pdf.js` assets load from its static host).
- **Save and load.** Download `gradflow-plan.json`, import it back, or copy a compact **seed code** (`GF1.` + base64url JSON). The seed dialog also accepts pasted JSON. The working plan autosaves to `localStorage`.

Plan inputs (top of the page):

| Input | Effect |
| --- | --- |
| APAS reports | **APAS PDFs / paste text** button: upload Audit Results PDFs or paste report text in the browser; the bundled `src/data/audit.json` is built offline by `scripts/build-data.py`, and `src/data/samplePlans.json` is built by `scripts/build-sample-plans.py` |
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

Prerequisites: [Bun](https://bun.sh) 1.1+ (used for install, scripts and `bun test`). Python 3.10+ and `pdftotext` (poppler-utils) are needed only to rebuild the data set. Network access is needed only to rebuild the UMD sample plans.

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
| `bun test` | Run the parser, sample-plan, storage, logic, bank UI and serialization tests (90 tests) |
| `bun run typecheck` | Type-check only |
| `bun run data` | Rebuild `src/data/audit.json` from APAS reports |
| `bun run sample-plans` | Rebuild `src/data/samplePlans.json` from sampleplan.umn.edu (needs network) |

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
  "extras": [{ "id": "x1", "code": "ART 1003", "term": "F2029" }],
  "bank": ["EE 3151"]
}
```

**Seed code** — `GF1.` followed by base64url-encoded compact JSON of the same plan. It is plain text: copy it into notes, a message, or another browser.

`Import` and the seed dialog accept either form. Loading a plan replaces the current one. Invalid text shows an error and leaves the plan unchanged. `Reset to sample plan` restores the recommended 7-semester bundled plan (inputs are kept, saved courses cleared). For an uploaded generic program, `Reset choice boxes` clears the plan back to empty requirement boxes (inputs are kept) so you can smart-fill again; official sample plans stay in the separate read-only Sample plans view. Saved plans without a `bank` field load with an empty bank.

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
- **Any other major or minor — generic APAS reports.** The parser reads the program name, requirement headings, sections, `Needs:` course counts and minimum credits, and every `Select from:` pool. It accepts both normal line-based text and densely flattened single-line exports, wrapped lines, repeated category blocks and page breaks inside a requirement. Applying a generic report replaces the whole active curriculum: requirements become `pool` requirements (count and/or minimum credits, where the report gives them), and the plan is reset to empty dotted choice boxes across future terms F2027–F2030 (inputs are kept). Smart fill then runs automatically from the requirements, and the result banner and toast show how many classes were placed and how many requirements remain open. The dialog may show the closest official UMD Duluth sample plan (for example Biology B.A. - Life Sciences for `Biology BA - Life Sciences`); that plan is only highlighted in the separate Sample plans view and is not loaded into your boxes. **Restore bundled APAS data** returns to Computer Engineering + Arts in Media Minor.

What the browser parser reads, with no AI:

- Requirement headings and `Select from:` course pools from the Audit Results printout (including wrapped lines and repeated category blocks).
- Course rows from **Degree-Applicable Program Credits**, the minor **Core** table or the report's program credit table: term, course, credits, grade, `AF` / `IP` / `FT` in-progress flags and titles. `W` attempts are dropped when a retake exists. Transfer grades such as `T3` and `T5` are kept. A zero-taken report needs a confirmation checkbox before it can be applied.

Course titles, credits and offering terms always come from the bundled catalog (`src/data/audit.json`). Courses that are missing from that catalog still appear in choice lists and taken cards, but have unknown-metadata warnings and zero credits; count-based requirements can still be met by filling their boxes, and credit-based requirements show how many credits are still needed. Prerequisite arrows remain limited to the curated prerequisite table, so generic programs only show arrows for overlapping known courses.

Privacy: text extraction uses the bundled `pdfjs-dist` worker in the browser. Files are not uploaded anywhere, and no APAS content is sent to a server. Uploaded data is saved only in this browser's `localStorage` (`gradflow-audit-v1`) so a refresh keeps it; **Restore bundled APAS data** removes that key. Real APAS files contain student PII and must not be committed to the repo.

Limits: generic parsing assumes the UMD APAS Audit Results heading and `Select from:` layout. It stores pool courses per requirement and does not infer cross-requirement exceptions (for example an AP or transfer course accepted outside a pool may still leave that requirement open). Scanned/image-only PDFs have no text layer and are rejected with a hint to paste text instead. Generic plans use the fixed Fall 2027–Fall 2030 future-term grid with your current inputs; smart fill may leave a requirement open with a reason when the catalog pool, prerequisites, offerings or credit cap do not allow a placement, and the banner lists those gaps.

---

## Official UMD Duluth sample plans

`src/data/samplePlans.json` is generated from <https://sampleplan.umn.edu/duluth-sample-plans> by `scripts/build-sample-plans.py` (run `bun run sample-plans`). The script reads the directory page, downloads each linked Google Sheet's CSV export, and stores program title, college, total credits, source sheet link, and Fall/Spring/Summer term rows (course code or placeholder label, credits, LE tag). It needs only the Python standard library and network access while rebuilding; the app reads the bundled JSON with no network requests.

When a generic APAS program is applied, `src/lib/samplePlans.ts` normalizes degree punctuation (`B.A.`, `BA`, `B.Acc.`, `BAcc`), ignores `Pre-Major` wording, and picks the closest plan title. Examples:

| APAS program | Matched sample plan |
| --- | --- |
| Biology BA - Life Sciences | Biology B.A. - Life Sciences |
| Accounting BAcc - Pre-Major | Accounting B.Acc. |
| Computer Engineering BSCpE | Computer Engineering B.S.Cp.E. |

How sample plans are used now:

1. **Sample plans** in the header opens a read-only viewer with all 203 bundled plans. Search by title or college, select a plan, and read its terms and courses; **Official sheet** opens the source Google Sheet. Your working plan, inputs and `localStorage` are never changed by this view.
2. When a generic APAS program is uploaded, `findSamplePlan` matches it by normalized title. The closest match is highlighted in the viewer and selected first, and the dialog/footer link to it. The footer credits the matched plan as a reference only.
3. Uploading a report never seeds boxes from a sample plan. Instead the app creates empty dotted choice boxes for the parsed requirements and runs smart fill with the catalog, credit limit, target term, prerequisites and summer setting. This keeps the uploaded requirements authoritative and makes the result deterministic.

Limits: sample-plan matching is title-based and best effort, and the viewer shows the source sheet's rows as reference (placeholder rows are labelled, catalog titles are shown when the course is known). Always compare your plan with your official sample sheet and an advisor.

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
| `src/lib/curriculum.ts` | Bundled requirement definitions (22 degree + 1 support), 31 template slots, default plan, pool lookup, catalog lookup, section labels; generic runtime curriculum and sample-plan box builder, active-program state, restore snapshot |
| `src/lib/samplePlans.ts` | Bundled UMD Duluth sample-plan types, program-name matching (`findSamplePlan`) and plan lookup |
| `src/lib/coverage.ts` | Decides which requirements a set of courses meets (credit totals, category minimums, pool counts, double-duty "also" tags) |
| `src/lib/prereqs.ts` | Hand-curated prerequisite and concurrency table for EE, CS, MATH, PHYS, WRIT, ART and related courses |
| `src/lib/validate.ts` | `evaluatePlan`: requirements, issues, credit-by-term, arrows, feasibility |
| `src/lib/terms.ts` | Term IDs (`F2027`, `SP2028`, …), labels, ordering, past/future tests |
| `src/lib/state.ts` | Reducer: inputs, fill/clear/hide slot, move slot, add/move/remove extra, bank add/remove and move to bank, load, reset |
| `src/lib/bank.ts` | Saved-course logic: place a bank class into an open box or extra, unschedule cards into the bank, suggestions, requirement labels for drag previews, deterministic auto-placement and smart requirement filling |
| `src/lib/requirementBank.ts` | Derives requirements-bank cards from live requirement results and open boxes, with unused ranked course options |
| `src/lib/dragTargets.ts` | Computes per-term drag eligibility for requirement/saved chips and moved planned cards, including credit arithmetic, offering, prerequisite, target, summer and fill labels |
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
│   ├── apas_pdf.py             # APAS PDF text parser (pdftotext -layout)
│   └── build-sample-plans.py   # UMD Duluth sample-plan directory -> src/data/samplePlans.json
├── src/
│   ├── App.tsx / main.tsx
│   ├── styles.css              # Theme tokens, layout, cards, edges, modals
│   ├── components/             # Header, PlanInputs, SummaryPanel, Board, BoardCard,
│   │                           # ChoiceSlot, CoursePicker, RequirementsBank, PrereqArrows,
│   │                           # SeedDialog, ApasImportDialog, SamplePlansDialog, icons
│   ├── data/audit.json         # Generated data set (do not edit by hand)
│   ├── data/samplePlans.json   # Generated UMD Duluth sample plans (do not edit by hand)
│   └── lib/                    # Logic modules and tests (logic, serialize, apasParser, auditStore, pdfLines, genericApas, samplePlans, bank, requirementBank, dragTargets, bankUi)
└── .github/workflows/ci.yml    # bun install, bun test, bun run build
```

---

## Tests

`bun test` runs 90 tests in `src/lib/logic.test.ts`, `src/lib/serialize.test.ts`, `src/lib/apasParser.test.ts`, `src/lib/auditStore.test.ts`, `src/lib/pdfLines.test.ts`, `src/lib/genericApas.test.ts`, `src/lib/samplePlans.test.ts`, `src/lib/bank.test.ts` and `src/lib/bankUi.test.ts`. The logic and serialization suites cover requirement coverage, double-duty courses and their derived "also" chips, the default plan (105 credits, 7 terms, 34 edges), the Summer 2027 column when summer classes are on, clearing slots and open-box feasibility, prerequisite violations, Odd/Even Year offering rules, credit limits, target term overshoot, summer rules, duplicates, seed round-trips, invalid input and plan-file compatibility. The APAS parser/store/PDF-line suites cover realistic synthetic major and minor reports, wrapped and inline pools, course-row flags and `W` retakes, combined pastes, incomplete/unrelated text errors, same-kind replacement that keeps an uploaded report of the other kind, single-report merge rules, apply/restore, plan reconciliation for newly taken courses, malformed stored overrides, `localStorage` persistence, re-evaluation after an uploaded report changes taken courses, and PDF text-item row reconstruction. The generic APAS suite covers Biology-style and dense Accounting-style reports, missing-requirement errors, empty-box fallback for an unmatched program, keeping the matched Biology sample plan separate while starting from empty boxes, requirement evaluation with counts and minimum credits, restoring the bundled curriculum, and validation of stored generic audits. The sample-plan suite checks the bundled UMD plans, matching for both example programs, degree-type mismatch handling, study-abroad preference and self-matching of every bundled title. The bank UI suite covers requirements-bank cards from open boxes, filtering unused/taken/planned/saved options, drag eligibility for bank chips and planned cards (credit arithmetic, summer off, credit cap, offering blocks, current term) and drag requirement labels. The bank suite covers moving slots and extras to the bank, placing bank classes into matching open boxes or extras, duplicate/taken guards, requirement labels including double-duty courses, auto-placement into an open box, prerequisite ordering, credit caps, target limits, catalog offering terms, summer on/off, deleting future classes while keeping the bank and history, smart filling all requirements after a delete, targeted single-requirement smart fill (including requirements without a box and the Knowledge Domain total), smart filling of multiple open boxes with double-duty coverage, credit-gap extras, smart fill with summer terms and selected bank classes, open-box suggestions, and seed/file round-trips including bank data and legacy plans without a bank.

---

## Limitations and good practice

- The detailed rules in `curriculum.ts` and `prereqs.ts` describe the bundled UMD Computer Engineering + Arts in Media Minor + Liberal Education plan. Generic APAS reports use the requirements parsed from that report as simpler pool requirements (count and/or minimum credits); every generic upload starts from empty boxes distributed across future terms and then smart-fills them. Matched UMD sample plans are only shown in the read-only Sample plans view. Generic programs do not reconstruct the bundled program's hand-curated slot layout or special cases such as Senior Design.
- In generic mode, prerequisite and concurrency arrows exist only for courses in the curated `PREREQS` table; other courses show no arrows. Always confirm prerequisites, "or" options, exceptions and consent requirements with an advisor.
- Course titles, credits and offering terms stay on the bundled catalog for both bundled and generic reports. New courses from a later catalog year show unknown-metadata warnings and zero credits, and AP/transfer exceptions outside the listed pools may leave boxes open. Scanned PDFs need pasted text.
- A generic upload replaces the whole active curriculum, resets the plan to empty choice boxes and runs smart fill automatically; save a plan or seed code first if you want to keep it. Only one generic report is active at a time. Sample plans are general reference templates, not personalized audits and are never loaded into your plan automatically; compare against the official sheet and an advisor.
- Auto-placement is a deterministic earliest-fit scheduler, not an optimizer. It never moves existing cards to make room, never places past the expected final semester, and skips a class with a reason when its offering, prerequisite rule or the credit cap leaves no term open. Courses without catalog offering metadata are treated as flexible; courses without a curated prerequisite rule have no prerequisite check. Turn on summer classes before auto-placing summer-only courses. Smart fill chooses from each open box's picker pool by deterministic rules (unmet coverage, open-box coverage, known catalog data, credits, earliest term); it does not add missing prerequisite courses, does not choose between unlisted APAS exceptions, and only adds extra classes for unmet `pool` requirements when credits are short. Check the result note and an advisor before relying on the plan.
- The Requirements bank lists unused courses allowed by each open requirement box (plus requirements with no open box); use **Add class** to search the full catalog for extras or replacements. Drag highlighting checks known catalog offerings; **Check catalog** flags a term whose offering data is unknown and still allows the drop, so confirm the term on the official schedule.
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
