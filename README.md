# GradFlow

Turn APAS degree audits into an interactive graduation plan flow chart.

Live site: <https://tealcamp8.github.io/graduation-flowchart/>

GradFlow is a small React + TypeScript web app. It shows each semester as a column, each course as a card inside its requirement box, and each prerequisite as an arrow. Every decision is made by plain deterministic rules (APAS course pools, UMD ScheduleBuilder availability, catalog typical offering text, credit arithmetic). **No AI model is used.**

The bundled data set is the University of Minnesota Duluth **Computer Engineering BSCpE** plan with the **Arts in Media Minor** and UMD Liberal Education requirements. You can also upload or paste an APAS Audit Results report for **any major or minor** — for example **Biology BA - Life Sciences** or **Accounting BAcc - Pre-Major** — and GradFlow builds the flow chart from that report in the browser with empty requirement boxes that you fill yourself. Official [UMD Duluth sample plans](https://sampleplan.umn.edu/duluth-sample-plans) live in a separate **Sample plans** view and can open as an interactive flow-chart template without overwriting your working plan.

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

- **Semesters as columns.** Classes in the same semester sit in one column (`Transfer & AP`, past locked terms, then future editable terms starting Summer 2027). Summer columns appear from Summer 2027 when summer classes are on or when a summer term holds a course. The page uses the full window width, columns fill space on wide screens, each term header stays at the top while scrolling, and each **Add course** bar stays at the bottom of the screen. **Add course** places the chosen class in an open requirement box that accepts it, or adds it as an extra course when no box accepts it.
- **Dotted choice boxes.** Clear a course and the box becomes a dotted box with the requirement name. Click it to open a picker with only the courses that satisfy that requirement. Search, see tags for other requirements a course also meets, see why an option is blocked, then click a row to fill the box.
- **Drag free courses between semesters.** Planned courses in future terms can be dropped on another term column or moved with the arrow buttons. Taken courses are locked: no drag, no clear.
- **Prerequisite arrows.** An SVG layer draws arrows between cards. Hard prerequisites are solid arrows; concurrent prerequisites are dashed. Hover or click a card to trace its arrows. A toggle shows or hides arrows from completed work. Broken orders turn red and are listed as issues.
- **Requirement outer box, course number, title, grade.** Every card sits in a section-colored frame whose chip names the requirement it fills. The card shows course number, title, credits, and the grade for taken courses. Extra rules a course also satisfies appear as small "also" chips.
- **Locked taken courses.** Completed cards are green-tinted with a lock icon; in-progress cards are amber-tinted. They stay in their real term.
- **Dark / light mode toggle** in the header (top of the page). The choice is saved in `localStorage` and applied before first paint.
- **APAS reports for any major or minor.** Click **APAS PDFs / paste text** in Plan inputs. Drop in or choose an APAS **Audit Results** PDF, or paste the report text, then apply. `pdf.js` reads the text locally in the page and a deterministic parser rebuilds the taken courses and requirement pools. Applying a report resets the plan to empty requirement boxes (keeping your inputs) and does **not** auto-fill courses into terms; use **Smart fill** in the requirements bank if you want suggestions. Saved seed codes and `.json` plan files include the loaded APAS major/minor data, so loading them restores the same curriculum, taken courses and requirement lists. Generic reports (any major or minor, such as Biology BA - Life Sciences or Accounting BAcc - Pre-Major) replace the active curriculum with empty dotted choice boxes; when a generic major is uploaded with a minor report (generic or the curated Arts in Media Minor), the minor requirements and taken courses are combined with the major. The bundled Computer Engineering + Arts in Media Minor reports keep their detailed layout and merge rules. **Restore bundled APAS data** brings the shipped data back.
- **Official UMD Duluth sample plans in a separate interactive template view.** **Sample plans** in the header opens a searchable browser of the 203 bundled UMD Duluth sample plans from [sampleplan.umn.edu/duluth-sample-plans](https://sampleplan.umn.edu/duluth-sample-plans). Search by program or college, select a plan, and see its terms and courses (titles and placeholders) without changing your working plan or inputs. **Open interactive template** shows the selected plan as an editable flow-chart template: drag cards between terms, use the move/change/remove buttons, click a placeholder or **Add course** to choose from the catalog, and click **Reset template** to restore the official rows. Prerequisite arrows update as cards move. All edits stay in the template view; **Back to my plan** returns to the working board unchanged. When an uploaded generic program matches a plan by normalized title, that plan is highlighted as the closest match and selected first; uploading never loads its courses into your boxes. `src/data/samplePlans.json` still holds the source data used by this preview.
- **Delete future classes and fill from the requirements checklist.** **Delete future classes** in Plan inputs removes every scheduled future class and additional course at once and hides every empty requirement box, so the future chart is clear (locked history cards, inputs, terms and the class bank stay). Smart fill then rebuilds a plan from the requirements, or drag a requirement card from the bank into a term to place a new empty box. Open **Requirement checklist** in the summary card to use **Smart fill requirements** for all unmet requirements and open boxes, or use the **Smart fill** button on any unmet requirement row to fill just that requirement with valid classes. Course availability for published terms comes from UMD ScheduleBuilder (exact section listing, open/waitlist counts and online/in-person delivery); other terms use the catalog's typical offering pattern. Course pickers can filter by discipline, course level, delivery and availability, and sort by priority, availability, discipline or course level. Each picker opens with the filters and sort you last chose, across main and sample-plan pickers; a saved discipline or level that is not in the current picker falls back to All.
- **Requirements bank in side, bottom or popout mode.** Use **Side**, **Bottom** and **Popout** to switch the bank between a resizable left sidebar, a resizable bottom bar and a separate browser window. **Popout** opens the bank in its own window (allow pop-ups for the site if the browser asks), so it can be moved to another monitor and resized with the normal window controls. The popup shares the live plan state with the main app; **Side** or **Bottom** in the popup, or closing the popup window, docks the bank again. Browsers block drag-and-drop between windows, so in the separate window use **Choose**, **Smart fill**, **Add class** or **Auto-place selected** (the course picker opens in the popup, and toasts also appear there). The last docked mode (`side` or `bottom`) is saved in `localStorage`; popout never opens automatically on reload. **Hide / Show** collapses the docked bank; in the popup it hides the bank content while the window stays open. Drag the sidebar edge or bottom bar top edge, or focus the resize handle and use the arrow keys, to change how much screen space the docked bank takes; the board uses the rest of the width. The bank shows **Open requirements** derived from the live requirement results and open choice boxes, plus a **Saved courses** tab for extra or unscheduled classes. Each requirement card names its section, status, open boxes and a ranked list of unused courses that can fill it (courses that are prerequisites for required courses come first, then courses covering more requirements). Drag a requirement card header into a term to place an empty requirement box (requirements with no template box get an optional box on demand); drag a course chip into a term to place it, use **Choose** to open the picker for an open box, or use **Smart fill** on that card to fill just that requirement. **Smart fill** in the sidebar header fills all open requirements and places checked saved courses; **Add class** searches the catalog; **Auto-place selected** in Saved courses schedules checked classes. Drag a planned card to the sidebar to unschedule it into Saved courses. Saved courses are saved in plans, seed codes and `localStorage`.
- **Rearrange placed classes.** **Rearrange** in the flow-chart header saves duplicate or already-completed copies to the bank, moves placed extra courses into open requirement boxes that accept them, repairs scheduling errors (credit cap, offering term, prerequisite order, summer setting or target term) with one-way moves or two-course swaps, then compacts and rebalances terms when the shared plan-quality score improves. It never deletes a course; duplicate copies go to the bank, and compaction keeps term loads near a comfortable 15-19 credits even when the credit cap is higher.
- **Eligible terms light up while dragging.** While dragging a requirement chip, saved course, or planned card, each future semester column shows whether it can accept it. Eligible columns turn green and show the credit arithmetic (`before + course = after / max cr`), the requirement the course fills, and **Check catalog** when offering data is unknown. Blocked columns show the reason (offering term, credit cap, prerequisite, target term, summer setting, already completed/planned, or current term), and drops are refused on blocked columns. Moving a planned card also simulates the move so prerequisite chains on dependent courses stay valid.
- **Logic only.** Requirement pools, double-duty coverage, prerequisites, offering terms (ScheduleBuilder for published terms, catalog pattern elsewhere), credit caps, target term, summer rules and auto-placement are all computed in `src/lib/*.ts` with no AI calls. PDF upload and paste are parsed in the browser; files are never uploaded (only the app's own `pdf.js` assets load from its static host).
- **Save and load.** Download `gradflow-plan.json`, import it back, or copy a compressed **emoji seed code** (`GF2.` + emoji payload compressed with [ha.mr](https://github.com/p2r3/ha.mr)). When an APAS report is active, both the `.json` file and the seed code include its parsed APAS data so loading them restores the correct major and minor. Older `GF1.` base64url seed codes and plans without APAS data load the bundled data. The seed dialog also accepts pasted JSON. The working plan and APAS override autosave to `localStorage`.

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
3. Offering terms: exact UMD ScheduleBuilder availability for published terms (currently Spring 2027 and Summer 2027), and the catalog pattern ("Every Fall", "Every Spring", "Periodic …", plus Odd/Even Year rules such as "Fall Odd Year" or "Fall Even, Spr & Summer Odd Yr") elsewhere. Published terms use ScheduleBuilder only: a course missing from that term is an offering error even if the catalog lists it for that season.
4. Credit cap per future term.
5. Terms placed after the expected final semester.
6. Summer classes while summer terms are off.
7. Duplicate or retaken courses.
8. Courses with no catalog metadata (warning only).
9. Open choice boxes: a plan is feasible only when every requirement is met, no issue blocks it, and no dotted choice box is still open.

---

## Quick start

Prerequisites: [Bun](https://bun.sh) 1.1+ (used for install, scripts and `bun test`). Python 3.10+ and `pdftotext` (poppler-utils) are needed only to rebuild the data set. Network access is needed only to rebuild the UMD sample plans or refresh the ScheduleBuilder availability snapshot.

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
| `bun test` | Run the parser, sample-plan, storage, logic, bank UI, availability, course filter and serialization tests (152 tests) |
| `bun run typecheck` | Type-check only |
| `bun run data` | Rebuild `src/data/audit.json` from APAS reports |
| `bun run sample-plans` | Rebuild `src/data/samplePlans.json` from sampleplan.umn.edu (needs network) |
| `bun run availability` | Refresh `src/data/schedulebuilder.json` from schedulebuilder.umn.edu for the published UMD Duluth terms (needs network) |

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

When an uploaded APAS report is active, the plan file also has an `"audit"` object with `version`, `loadedAt`, and `sources` (report name plus the parsed `report`: program, kind, taken courses, pools, format and generic requirements). Derived taken courses, pools and slot layout are rebuilt from those sources on load.

**Emoji seed code** — `GF2.` followed by an emoji payload made with the [ha.mr](https://github.com/p2r3/ha.mr) URL compressor. It packs the same compact plan into fewer characters to copy into notes, a message, or another browser. When an APAS report is active, the compact payload also has a `u` property with the same `version` / `loadedAt` / `sources` audit data. Legacy `GF1.` seed codes (base64url compact JSON) still load.

`Import` and the seed dialog accept either form. Loading a plan replaces the current one. If the plan contains saved APAS data, that major/minor and its taken courses are applied; if it has none, the bundled Computer Engineering + Arts in Media Minor data is restored. Invalid text shows an error and leaves the plan unchanged. `Reset to sample plan` restores the recommended 7-semester bundled plan (inputs are kept, saved courses cleared). For an uploaded generic program, `Reset choice boxes` clears the plan back to empty requirement boxes (inputs are kept) so you can smart-fill again; official sample plans stay in the separate Sample plans view. Saved plans without a `bank` field load with an empty bank.

`localStorage` keys: `gradflow-plan-v1` (plan), `gradflow-theme` (`light` / `dark`), `gradflow-bank-mode` (`side` / `bottom`, the last docked mode), `gradflow-audit-v1` (APAS data loaded from a PDF or pasted text; absent when the bundled data is in use) and `gradflow-course-filters-v1` (last course-picker filters and sort). Plan files and seed codes contain the loaded APAS reports when one is active, so they can restore that major/minor on another device; a plan saved without APAS data loads the bundled curriculum.

---

## APAS reports in the browser (PDF upload or copy-paste)

1. Click **APAS PDFs / paste text** in the Plan inputs card.
2. Do one or both of these:
   - **Upload PDFs:** drop an APAS Audit Results PDF on the drop area, or click **Choose PDF files** and select it.
   - **Paste text:** open the Audit Results PDF or page, select all text (Ctrl+A, Ctrl+C), paste it into the text box and click **Parse pasted text**.
3. Review the parsed report card: program name, number of taken courses, requirement count and any warnings.
4. Click **Apply APAS data** (or **Apply and replace data**). The taken cards, choice-box pools, requirements and checks update immediately; requirement boxes are left empty with no courses auto-filled.

Two report paths are supported, both with plain rules and no AI:

- **Bundled layout — Computer Engineering BSCpE and Arts in Media Minor.** You can load the Computer Engineering report, the Arts in Media Minor report, or both. Reports already applied are preloaded, so uploading a newer major keeps an applied minor (and the reverse); a newer report of the same kind replaces the earlier one in the dialog. Both reports present replace both bundled reports; if only one kind is loaded, the other kind stays from the bundled data. The Computer Engineering report needs all 22 expected lists and the minor report needs all 4; missing lists or unrelated text show a clear error. Applying the reports resets the plan to empty requirement boxes (keeping your inputs), with no courses auto-filled.
- **Any other major or minor — generic APAS reports.** The parser reads the program name, requirement headings, sections, `Needs:` course counts and minimum credits, and every `Select from:` pool. It accepts both normal line-based text and densely flattened single-line exports, wrapped lines, repeated category blocks and page breaks inside a requirement. Applying a generic report replaces the active curriculum: requirements become `pool` requirements (count and/or minimum credits, where the report gives them), and the plan is reset to empty dotted choice boxes across future terms F2027–F2030 (inputs are kept). If a minor report is uploaded with the generic major, its requirement lists, credits, counts and taken courses are merged into the same curriculum; a generic minor keeps its own parsed requirements, while the curated Arts in Media Minor keeps its Core, Interdisciplinary, Experiential and Upper-Division rules. A curated Computer Engineering major paired with a generic minor keeps the Computer Engineering layout and taken courses and adds the generic minor's requirements. The plan is left as empty requirement boxes with no courses auto-filled; **Smart fill** in the requirements bank remains available as a manual action. The dialog may show the closest official UMD Duluth sample plan (for example Biology B.A. - Life Sciences for `Biology BA - Life Sciences`); that plan is only highlighted in the separate Sample plans view and is not loaded into your boxes. **Restore bundled APAS data** returns to Computer Engineering + Arts in Media Minor.

What the browser parser reads, with no AI:

- Requirement headings and `Select from:` course pools from the Audit Results printout (including wrapped lines and repeated category blocks).
- Course rows from **Degree-Applicable Program Credits**, the minor **Core** table or the report's program credit table: term, course, credits, grade, `AF` / `IP` / `FT` in-progress flags and titles. `W` attempts are dropped when a retake exists. Transfer grades such as `T3` and `T5` are kept. A zero-taken report needs a confirmation checkbox before it can be applied.

Course titles, credits and catalog typical offering terms always come from the bundled catalog (`src/data/audit.json`), including manual entries for APAS pool/taken courses missing from the active catalog export (for example BIOL 4402) and some sample-plan courses. Published-term availability comes from the ScheduleBuilder snapshot (`src/data/schedulebuilder.json`). Courses that are still missing from the catalog (for example a newer course from a later catalog year) appear in choice lists and taken cards, but have unknown-metadata warnings and zero credits; count-based requirements can still be met by filling their boxes, and credit-based requirements show how many credits are still needed. Prerequisite arrows remain limited to the curated prerequisite table, so generic programs only show arrows for overlapping known courses.

Privacy: text extraction uses the bundled `pdfjs-dist` worker in the browser. Files are not uploaded anywhere, and no APAS content is sent to a server. Uploaded data is saved in this browser's `localStorage` (`gradflow-audit-v1`) so a refresh keeps it, and is included in downloaded `.json` plan files and seed codes while the report is active; **Restore bundled APAS data** removes that browser key. Real APAS files contain student PII and must not be committed to the repo.

Limits: generic parsing assumes the UMD APAS Audit Results heading and `Select from:` layout. It stores pool courses per requirement and does not infer cross-requirement exceptions (for example an AP or transfer course accepted outside a pool may still leave that requirement open). Scanned/image-only PDFs have no text layer and are rejected with a hint to paste text instead. Generic plans use the fixed Fall 2027–Fall 2030 future-term grid with your current inputs; **Smart fill** (when you run it) may leave a requirement open with a reason when the catalog pool, prerequisites, offerings or credit cap do not allow a placement, and the banner lists those gaps.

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

1. **Sample plans** in the header opens a viewer with all 203 bundled plans. Search by title or college, select a plan, and read its terms and courses; **Open interactive template** shows it as an editable board with term columns, course cards, placeholder boxes and prerequisite arrows. Drag cards between terms, add, change or remove courses, or reset the template. **Official sheet** opens the source Google Sheet. Your working plan, inputs and `localStorage` are never changed by this view.
2. When a generic APAS program is uploaded, `findSamplePlan` matches it by normalized title. The closest match is highlighted in the viewer and selected first, and the dialog/footer link to it. The footer credits the matched plan as a reference only.
3. Uploading a report never seeds boxes from a sample plan. Instead the app creates empty dotted choice boxes for the parsed requirements and leaves them for you to fill; **Smart fill** is available as a manual action with the catalog, credit limit, target term, prerequisites and summer setting. This keeps the uploaded requirements authoritative.

Limits: sample-plan matching is title-based and best effort, and the viewer shows the source sheet's rows as reference (placeholder rows are labelled, catalog titles are shown when the course is known). Always compare your plan with your official sample sheet and an advisor.

---

## ScheduleBuilder course availability

UMD Duluth course availability comes from the public [ScheduleBuilder](https://schedulebuilder.umn.edu/) site. Run `bun run availability` (or `python3 scripts/fetch-schedulebuilder.py`) to refresh `src/data/schedulebuilder.json`. The script uses ScheduleBuilder's public `api.php` endpoint (the same one its web app uses) for institution/campus `UMNDL`, needs no login or API key, and keeps only courses present in `src/data/audit.json`.

What the snapshot contains:

- Every term ScheduleBuilder currently publishes for UMD Duluth (the bundled snapshot covers Spring 2027 and Summer 2027, fetched 2026-12-28; Fall 2027 is not published yet).
- For each catalog course in that term: number of sections and how many are open, waitlisted or closed, plus how many sections are online (completely, primarily or partially online) and in person, and the ScheduleBuilder course ID used for preload plan links. Canceled sections are skipped.
- The snapshot is static; section counts and delivery modes change during registration. Re-run `bun run availability` when new terms are published or when you want fresher counts.

How the app uses it:

- **Offering checks:** for a covered term, exact ScheduleBuilder listing decides whether a course runs there. A course absent from that term is flagged as an offering error even if the catalog's typical pattern says it runs that season. Terms not covered by the snapshot still use the catalog pattern.
- **Drag and auto-placement:** eligible-term highlights, bank auto-placement and smart fill use the same exact availability check for covered terms.
- **Cards and pickers:** a planned card in a covered term shows that term's availability and delivery (for example `Summer 2027 · 1 section open · online` or `Summer 2027 · not offered`). The course picker, requirements bank and saved courses show a compact ScheduleBuilder note for the published terms, and the footer shows the covered terms and snapshot date. A planned card in a covered term has a **Check in ScheduleBuilder** link, and the picker for a covered term has a **Check [term] in ScheduleBuilder** link; neither link appears for terms outside the snapshot. Course pickers default to **Priority** sort, which puts prerequisites for required courses first and then courses that fulfill more requirements.
- **Term ScheduleBuilder plan button:** each covered term column with listed courses (including the current Spring 2027 column, and Summer 2027 when it has courses) has a **Check all N in ScheduleBuilder** button at the bottom (or **Check course in ScheduleBuilder** for a single course). It opens ScheduleBuilder's Grad Planner preload route (`/preload/UMNDL/<term code>/<course IDs>`) for the matching term, which creates a new ScheduleBuilder plan and adds every listed course in that term as a preferred course (for example all 5 in-progress Spring 2027 courses). ScheduleBuilder calls these preferred courses, so it may not force them into every built schedule. Courses missing from the snapshot are skipped, and the button tooltip says how many were skipped; the button is hidden for terms outside the snapshot or terms with no listed courses (Fall 2027 is not published by ScheduleBuilder yet). This uses ScheduleBuilder's public preload route, which is not a documented API contract.
- **Course picker filters:** the picker for a covered term has delivery options for that term (online, in person or not online). Other pickers use published ScheduleBuilder terms. Course level filter options group 1000 to 9000 level courses, plus Other for non-standard numbers such as internships. Sorting is available by priority, availability, discipline or course level. The picker remembers the filters and sort you last chose.

The endpoint and the preload route are public but not documented API contracts; if ScheduleBuilder changes either, update `scripts/fetch-schedulebuilder.py` or `scheduleBuilderPreload` in `src/lib/availability.ts`. Always confirm final registration details on ScheduleBuilder or with an advisor.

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
- `--catalog` — UMD courses report CSV (`data/catalog-courses.csv`): the complete active UMD Duluth catalog plus archived rows for APAS pool courses that are no longer active.

How it works, with no AI:

1. **HTML input:** `scripts/build-data.py` reads each `<div class="requirement" rname="…">` block: status, "Select from" pools and course tables.
2. **PDF input:** `scripts/apas_pdf.py` runs `pdftotext -layout` and parses text blocks: `Requirement: <title>`, `Select from:` lists, and course rows (`Term Course Credit Grade Status Title`). Requirement titles map to the same keys as the HTML `rname` values. `pdftotext` comes from poppler-utils (`apt install poppler-utils`, `brew install poppler`). This offline parser expects the `Requirement:`-prefixed layout used by the parity-check PDFs; real APAS Audit Results PDFs (plain headings without `Requirement:`) are read by the in-browser importer instead.
3. Pools are normalized to `DEPT 1234` codes. Taken courses come from the degree-applicable credits table (major) and the minor Core table.
4. `data/manual-catalog.json` adds courses missing from the catalog export: archived pool courses, APAS transfer/AP entries, and current UMD Duluth courses such as BIOL 4402, BIOL 3301, BIOL 3763, BIOL 4512, BIOL 4801, BIOL 4891, BIOL 5402, ENGR 1210, PSY 3020 and MU 1013; their values come from the UMD Duluth catalog site, archived catalog pages and APAS reports.
5. A sanity check stops with a clear error if the expected pools or course tables are missing, so a wrong or unreadable file does not silently produce an incomplete `audit.json`.
6. Output: `src/data/audit.json` with `taken` (20), `pools` (26 lists, 475 slots, 411 unique courses), `requirementsSummary`, `catalog` (3,070 entries) and `meta`.

**Parity check:** building from PDFs generated from the sample APAS reports gives the same 20 taken courses (terms, credits, grades, in-progress flags), the same 26 pool keys with identical course sets, and the same catalog as the HTML path. The repo ships the HTML-derived `src/data/audit.json`.

Notes:

- Raw APAS files contain personal student data. They are **not** committed here and are listed in `.gitignore`. Put your own reports anywhere and pass their paths.
- The bundled data set is built offline by `scripts/build-data.py`. The app can also load APAS reports at runtime in the browser (**APAS PDFs / paste text**) without rebuilding; that path parses real Audit Results PDFs and pasted text and stores the override only in this browser. The offline pipeline still needs to be rerun to change the shipped `src/data/audit.json` and catalog.
- `data/catalog-courses.csv` holds the full active catalog export (3,008 courses) plus 32 archived rows for APAS pool courses. `data/manual-catalog.json` adds 25 more entries (31 total with the original six) for missing APAS courses, archived courses and APAS transfer/AP credit; that gives 3,070 catalog entries and covers all 411 unique APAS pool courses. `MU 1013` uses a clearly marked archived 1-credit placeholder. The picker still lists genuinely unknown courses and marks them.

---

## Logic engine

| File | Role |
| --- | --- |
| `src/lib/curriculum.ts` | Bundled requirement definitions (22 degree + 1 support), 31 template slots plus 5 optional on-demand requirement boxes, default plan, pool lookup, catalog lookup, section labels; generic runtime curriculum and sample-plan box builder, active-program state, restore snapshot |
| `src/lib/samplePlans.ts` | Bundled UMD Duluth sample-plan types, program-name matching (`findSamplePlan`) and plan lookup |
| `src/lib/coverage.ts` | Decides which requirements a set of courses meets (credit totals, category minimums, pool counts, double-duty "also" tags) |
| `src/lib/prereqs.ts` | Hand-curated prerequisite and concurrency table for EE, CS, MATH, PHYS, WRIT, ART and related courses |
| `src/lib/validate.ts` | `evaluatePlan`: requirements, issues, credit-by-term, arrows, feasibility, offering checks with ScheduleBuilder overrides |
| `src/lib/availability.ts` | ScheduleBuilder snapshot lookup and labels (`availabilityFor`, `availabilityStatusText`, compact/summary notes, source note) |
| `src/lib/terms.ts` | Term IDs (`F2027`, `SP2028`, …), labels, ordering, past/future tests |
| `src/lib/state.ts` | Reducer: inputs, fill/clear/hide slot, move slot, add/move/remove extra, bank add/remove and move to bank, load, reset |
| `src/lib/quality.ts` | Shared lower-is-better plan-quality score (unmet requirements, weighted errors and overload size, open boxes, warnings, finish term, gaps, term balance, extra credits) used by smart fill and rearrange |
| `src/lib/bank.ts` | Saved-course logic: place a bank class into an open box or extra, unschedule cards into the bank, suggestions, requirement labels for drag previews, deterministic auto-placement, progress-ranked smart requirement filling and quality-guided rearrangement with swaps and duplicate banking |
| `src/lib/requirementBank.ts` | Derives requirements-bank cards from live requirement results and open boxes, with unused ranked course options |
| `src/lib/dragTargets.ts` | Computes per-term drag eligibility for requirement/saved chips and moved planned cards, including credit arithmetic, offering, prerequisite, target, summer and fill labels |
| `src/lib/board.ts` | Builds the semester columns shown on the board |
| `src/lib/serialize.ts` | Seed encode/decode and plan file export/import, including optional saved APAS major/minor payloads, storage JSON |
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
│   ├── catalog-courses.csv     # Active UMD catalog + archived pool courses
│   └── manual-catalog.json     # Courses missing from the export (for example BIOL 4402)
├── scripts/
│   ├── build-data.py           # APAS (HTML/PDF) + catalog -> src/data/audit.json
│   ├── apas_pdf.py             # APAS PDF text parser (pdftotext -layout)
│   ├── build-sample-plans.py   # UMD Duluth sample-plan directory -> src/data/samplePlans.json
│   └── fetch-schedulebuilder.py # schedulebuilder.umn.edu API -> src/data/schedulebuilder.json
├── src/
│   ├── App.tsx / main.tsx
│   ├── styles.css              # Theme tokens, layout, cards, edges, modals
│   ├── components/             # Header, PlanInputs, SummaryPanel, Board, BoardCard,
│   │                           # ChoiceSlot, CoursePicker, RequirementsBank, PrereqArrows,
│   │                           # SeedDialog, ApasImportDialog, SamplePlansDialog, SamplePlanFlowChart, icons
│   ├── data/audit.json         # Generated data set (do not edit by hand)
│   ├── data/samplePlans.json   # Generated UMD Duluth sample plans (do not edit by hand)
│   ├── data/schedulebuilder.json # Generated ScheduleBuilder availability snapshot (do not edit by hand)
│   └── lib/                    # Logic modules and tests (logic, serialize, apasParser, auditStore, pdfLines, genericApas, samplePlans, availability, courseFilters, courseFilterPrefs, priorities, quality, bank, requirementBank, dragTargets, bankUi, haMr)
└── .github/workflows/
    ├── ci.yml                  # bun install, bun test, bun run build
    └── pages.yml               # build, upload artifact, deploy to GitHub Pages
```

---

## Tests

`bun test` runs 152 tests in `src/lib/logic.test.ts`, `src/lib/serialize.test.ts`, `src/lib/apasParser.test.ts`, `src/lib/auditStore.test.ts`, `src/lib/pdfLines.test.ts`, `src/lib/genericApas.test.ts`, `src/lib/samplePlans.test.ts`, `src/lib/bank.test.ts`, `src/lib/bankUi.test.ts`, `src/lib/quality.test.ts`, `src/lib/availability.test.ts`, `src/lib/courseFilters.test.ts`, `src/lib/courseFilterPrefs.test.ts` and `src/lib/priorities.test.ts`. The logic and serialization suites cover requirement coverage, double-duty courses and their derived "also" chips, the default plan (105 credits, 7 terms, 34 edges), the Summer 2027 column when summer classes are on, clearing slots and open-box feasibility, prerequisite violations, Odd/Even Year offering rules, credit limits, target term overshoot, summer rules, duplicates, unknown-course warnings, catalog metadata coverage for APAS pools, seed round-trips (compressed emoji `GF2.` codes, legacy `GF1.` codes, and saved APAS major/minor payloads in seeds and JSON files), empty requirement boxes after loading APAS without auto-fill, malformed saved-audit rejection, curated major + generic minor merging, invalid input and plan-file compatibility. The APAS parser/store/PDF-line suites cover realistic synthetic major and minor reports, wrapped and inline pools, course-row flags and `W` retakes, combined pastes, incomplete/unrelated text errors, same-kind replacement that keeps an uploaded report of the other kind, single-report merge rules, apply/restore, plan reconciliation for newly taken courses, malformed stored overrides, `localStorage` persistence, re-evaluation after an uploaded report changes taken courses, and PDF text-item row reconstruction. The generic APAS suite covers Biology-style and dense Accounting-style reports, missing-requirement errors, empty-box fallback for an unmatched program, keeping the matched Biology sample plan separate while starting from empty boxes, requirement evaluation with counts and minimum credits, restoring the bundled curriculum, and validation of stored generic audits. The sample-plan suite checks the bundled UMD plans, matching for both example programs, degree-type mismatch handling, study-abroad preference and self-matching of every bundled title. The availability suite covers ScheduleBuilder snapshot lookups, card/compact labels, online and in-person delivery labels, ScheduleBuilder links for published terms, waitlist and closed states, exact-term offering errors, and fallback to catalog patterns for terms outside the snapshot. The course filter suite covers discipline, course level, delivery and availability filters, exact-term versus catalog-pattern scopes, searching availability text, and sorting by priority, availability, discipline and course level. The course filter preferences suite covers saving and loading the last chosen filters, invalid stored data, and fallback when a saved discipline or level is missing from the current picker. The priority suite covers prerequisite chains for required courses and the shared priority score. The bank UI suite covers requirements-bank cards from open boxes, priority ordering and prerequisite markers, filtering unused/taken/planned/saved options, drag eligibility for bank chips, requirement cards and planned cards (credit arithmetic, summer off, credit cap, offering blocks, current term) and drag requirement labels. The bank suite covers moving slots and extras to the bank, placing bank classes into matching open boxes or extras, placing empty requirement boxes from requirement cards, duplicate/taken guards, requirement labels including double-duty courses, auto-placement into an open box, prerequisite ordering, credit caps, target limits, catalog offering terms, summer on/off, deleting future classes while removing empty boxes and keeping the bank and history, smart filling all requirements after a delete, targeted single-requirement smart fill (including requirements without a box and the Knowledge Domain total), smart filling of multiple open boxes with double-duty coverage and required-prerequisite priority, credit-gap extras, smart fill with summer terms and selected bank classes, open-box suggestions, and seed/file round-trips including bank data and legacy plans without a bank.

---

## Limitations and good practice

- The detailed rules in `curriculum.ts` and `prereqs.ts` describe the bundled UMD Computer Engineering + Arts in Media Minor + Liberal Education plan. Generic APAS reports use the requirements parsed from that report as simpler pool requirements (count and/or minimum credits); every generic upload starts from empty boxes distributed across future terms with no automatic smart fill. Matched UMD sample plans are only shown in the separate Sample plans view (including its local interactive template). Generic programs do not reconstruct the bundled program's hand-curated slot layout or special cases such as Senior Design.
- In generic mode, prerequisite and concurrency arrows exist only for courses in the curated `PREREQS` table; other courses show no arrows. Always confirm prerequisites, "or" options, exceptions and consent requirements with an advisor.
- Course titles, credits and catalog typical offering terms stay on the bundled catalog (active UMD Duluth courses plus manual entries for missing APAS/sample-plan courses) for both bundled and generic reports; published-term availability comes from the ScheduleBuilder snapshot. MU 1013 uses an archived 1-credit placeholder; new courses from a later catalog year show unknown-metadata warnings and zero credits, and AP/transfer exceptions outside the listed pools may leave boxes open. Scanned PDFs need pasted text.
- A generic upload replaces the whole active curriculum and resets the plan to empty choice boxes without auto-filling courses; save a plan or seed code first if you want to keep it. Only one generic report is active at a time. Saved seed codes and JSON plan files include the active APAS major/minor data, and plans without saved APAS data load the bundled curriculum. Sample plans are general reference templates, not personalized audits, and are never loaded into your plan automatically; open one as an interactive template to test local edits, then compare against the official sheet and an advisor.
- Auto-placement is a deterministic earliest-fit scheduler, not an optimizer. It never moves existing cards to make room (use **Rearrange** for placed classes), never places past the expected final semester, and skips a class with a reason when its offering, prerequisite rule or the credit cap leaves no term open. Courses without catalog offering metadata are treated as flexible; courses without a curated prerequisite rule have no prerequisite check. Turn on summer classes before auto-placing summer-only courses. Smart fill tries a progress-first pass (actual requirement progress and completed requirements, then required-prerequisite priority, coverage, known catalog data, fewer credits and earliest term); if that leaves a gap, it also tries a credit-frugal pass and keeps whichever plan has the better shared quality score. It does not add missing prerequisite courses, does not choose between unlisted APAS exceptions, and keeps filling hidden credit gaps even when a different open box is blocked. Blocked placement reasons name the fix when possible: add the missing prerequisite or credit minimum in an earlier term, raise the credit limit, turn on summer classes, or move the target term. **Rearrange** is also deterministic: it keeps only changes that lower the shared quality score (unmet requirements, weighted errors including overload size, open boxes, warnings, finish term, gaps, term balance and extra credits), uses one-way moves or two-course swaps to fix errors, banks duplicate or already-completed copies, and leaves courses in place when no better term is found. Check the result note and an advisor before relying on the plan.
- The Requirements bank lists unused courses allowed by each open requirement box (plus requirements with no open box); drag a requirement card header into a term to place an empty requirement box, and use **Add class** to search the full catalog for extras or replacements. **Add course** on a term fills an open requirement box that accepts the course when one exists; otherwise it becomes an extra course. **Rearrange** only moves classes that are already in the plan. Drag highlighting checks ScheduleBuilder exact availability for covered terms and the catalog pattern elsewhere; **Check catalog** flags a term whose offering data is unknown and still allows the drop, so confirm the term on the official schedule.
- ScheduleBuilder availability and delivery status are a static snapshot for the terms published when the script ran (Spring 2027 and Summer 2027 in the bundled data, fetched 2026-12-28). Fall 2027 and later use catalog typical offering patterns and published-term delivery info until the snapshot is refreshed with `bun run availability`; section counts and instruction modes can change after the snapshot. ScheduleBuilder does not list archived, consent-only or some cross-listed courses, and the snapshot only covers courses in the catalog. Confirm final availability on ScheduleBuilder or with an advisor.
- Always click `Save .json` or copy a seed code before changing plans; browser storage is per browser and can be cleared.
- The app does not write to APAS or register you for classes.

---

## GitHub Pages

The live site is published at <https://tealcamp8.github.io/graduation-flowchart/> by `.github/workflows/pages.yml`.

`vite.config.ts` sets `base: "./"`, so the built files use relative paths and work under the project site path.

Every push to `main` runs `bun test` and `bun run build`, uploads `dist/` with `actions/upload-pages-artifact`, and deploys it with `actions/deploy-pages`. To deploy manually, use **Actions → Deploy to GitHub Pages → Run workflow** on GitHub.

The separate CI workflow runs `bun test` and `bun run build` on pushes and pull requests.

---

## License

MIT — see [LICENSE](LICENSE).

The seed compressor uses code from [p2r3/ha.mr](https://github.com/p2r3/ha.mr) under the MIT License; the copied files and license notice are in `src/lib/haMr/`.
