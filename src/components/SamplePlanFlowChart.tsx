import { useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, MouseEvent } from "react";
import {
  availabilityCompactText,
  availabilitySourceText,
  availabilitySummaryText,
} from "../lib/availability";
import {
  PUBLISHED_AVAILABILITY_SCOPE,
  courseMatchesQuery,
  matchesAvailabilityFilter,
  matchesDeliveryFilter,
  matchesDiscipline,
  matchesLevel,
  sortCourses,
} from "../lib/courseFilters";
import {
  DEFAULT_COURSE_FILTER_PREFS,
  fitCourseFilterPrefs,
  loadCourseFilterPrefs,
  saveCourseFilterPrefs,
} from "../lib/courseFilterPrefs";
import type { CourseFilterPrefs } from "../lib/courseFilterPrefs";
import { AUDIT, courseInfo } from "../lib/curriculum";
import { PREREQS } from "../lib/prereqs";
import { UMD_SAMPLE_PLANS_SOURCE } from "../lib/samplePlans";
import type { SamplePlanSeason, UmdSamplePlan } from "../lib/samplePlans";
import type { EdgeStatus, PrereqEdge } from "../lib/types";
import { CourseFilterBar } from "./CourseFilterBar";
import { PrereqArrows } from "./PrereqArrows";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  GripIcon,
  PlusIcon,
  SearchIcon,
  SwapIcon,
  TrashIcon,
} from "./icons";

interface SamplePlanFlowChartProps {
  plan: UmdSamplePlan;
  onBack: () => void;
  onBrowse: () => void;
}

interface TemplateRow {
  id: string;
  code: string | null;
  label: string;
  credits: number;
  le: string;
}

interface TemplateTerm {
  key: string;
  year: number;
  season: SamplePlanSeason;
  rows: TemplateRow[];
}

interface PickerState {
  termKey: string;
  rowId: string | null;
}

const ALL_CODES = Object.keys(AUDIT.catalog).sort();

function seasonLabel(season: SamplePlanSeason): string {
  return season === "fall" ? "Fall" : season === "spring" ? "Spring" : "Summer";
}

function makeTerms(plan: UmdSamplePlan): TemplateTerm[] {
  return plan.terms.map((term, termPos) => ({
    key: `${term.year}-${term.season}-${termPos}`,
    year: term.year,
    season: term.season,
    rows: term.courses.map((row, rowPos) => ({
      id: `s:${termPos}:${rowPos}`,
      code: row.code,
      label: row.label,
      credits: row.credits,
      le: row.le,
    })),
  }));
}

function buildEdges(terms: TemplateTerm[]): PrereqEdge[] {
  const entries: { uid: string; code: string; termPos: number }[] = [];
  terms.forEach((term, termPos) => {
    for (const row of term.rows) {
      if (row.code) entries.push({ uid: row.id, code: row.code, termPos });
    }
  });

  const edges: PrereqEdge[] = [];
  for (const target of entries) {
    const rule = PREREQS[target.code];
    if (!rule) continue;
    rule.groups.forEach((group, groupIndex) => {
      for (const source of entries) {
        if (source.uid === target.uid || !group.anyOf.includes(source.code)) continue;
        const violation =
          source.termPos > target.termPos || (source.termPos === target.termPos && !group.concurrent);
        edges.push({
          id: `${source.uid}->${target.uid}:${groupIndex}`,
          fromUid: source.uid,
          toUid: target.uid,
          status: violation ? "violation" : "ok",
          concurrent: Boolean(group.concurrent),
          fromCode: source.code,
          toCode: target.code,
        });
      }
    });
  }
  const order: Record<EdgeStatus, number> = { ok: 0, history: 1, violation: 2 };
  edges.sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id));
  return edges;
}

function stop(e: MouseEvent) {
  e.stopPropagation();
}

/**
 * Interactive read-only template for an official UMD Duluth sample plan.
 * Students can drag cards between semesters, add or change courses and remove
 * rows to explore a schedule. Nothing here changes the working plan.
 */
export function SamplePlanFlowChart({ plan, onBack, onBrowse }: SamplePlanFlowChartProps) {
  const initialTerms = useMemo(() => makeTerms(plan), [plan]);
  const [terms, setTerms] = useState<TemplateTerm[]>(initialTerms);
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const [dragRow, setDragRow] = useState<{ rowId: string; fromKey: string } | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<CourseFilterPrefs>(() =>
    fitCourseFilterPrefs(loadCourseFilterPrefs(), ALL_CODES, PUBLISHED_AVAILABILITY_SCOPE),
  );
  const {
    discipline,
    level,
    delivery,
    availability: availabilityFilter,
    sort,
  } = filters;
  const nextRowId = useRef(1);

  useEffect(() => {
    setTerms(initialTerms);
    setFocusUid(null);
    setDragRow(null);
    setDragOverKey(null);
    setPicker(null);
  }, [initialTerms]);

  const edges = useMemo(() => buildEdges(terms), [terms]);

  const relatedUids = useMemo(() => {
    const set = new Set<string>();
    if (!focusUid) return set;
    set.add(focusUid);
    for (const edge of edges) {
      if (edge.fromUid === focusUid) set.add(edge.toUid);
      if (edge.toUid === focusUid) set.add(edge.fromUid);
    }
    return set;
  }, [focusUid, edges]);

  const layoutKey = useMemo(
    () => `${plan.id}:${terms.map((t) => `${t.key}:${t.rows.map((r) => r.id).join(",")}`).join("|")}`,
    [plan.id, terms],
  );

  const filteredCodes = useMemo(() => {
    const list = ALL_CODES.filter(
      (code) =>
        courseMatchesQuery(code, query) &&
        matchesDiscipline(code, discipline) &&
        matchesLevel(code, level) &&
        matchesDeliveryFilter(code, delivery, PUBLISHED_AVAILABILITY_SCOPE) &&
        matchesAvailabilityFilter(code, availabilityFilter, PUBLISHED_AVAILABILITY_SCOPE),
    );
    return sortCourses(list, sort, PUBLISHED_AVAILABILITY_SCOPE);
  }, [query, discipline, level, delivery, availabilityFilter, sort]);
  const shownCodes = useMemo(() => filteredCodes.slice(0, 80), [filteredCodes]);

  useEffect(() => {
    if (!picker) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPicker(null);
        setQuery("");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picker]);

  const toggleFocus = (uid: string) => setFocusUid((current) => (current === uid ? null : uid));

  const removeRow = (rowId: string) => {
    setTerms((prev) => prev.map((term) => ({ ...term, rows: term.rows.filter((row) => row.id !== rowId) })));
    setFocusUid((current) => (current === rowId ? null : current));
  };

  const moveRow = (rowId: string, toKey: string) => {
    setTerms((prev) => {
      const source = prev.find((term) => term.rows.some((row) => row.id === rowId));
      if (!source || source.key === toKey) return prev;
      const row = source.rows.find((r) => r.id === rowId);
      if (!row) return prev;
      return prev.map((term) => {
        if (term.key === source.key) return { ...term, rows: term.rows.filter((r) => r.id !== rowId) };
        if (term.key === toKey) return { ...term, rows: [...term.rows, row] };
        return term;
      });
    });
  };

  const moveRowAdjacent = (rowId: string, dir: -1 | 1) => {
    const fromIdx = terms.findIndex((term) => term.rows.some((row) => row.id === rowId));
    const toTerm = terms[fromIdx + dir];
    if (fromIdx < 0 || !toTerm) return;
    moveRow(rowId, toTerm.key);
  };

  const handleRowDragStart = (event: DragEvent<HTMLElement>, rowId: string, fromKey: string) => {
    setDragRow({ rowId, fromKey });
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", rowId);
  };

  const handleRowDragEnd = () => {
    setDragRow(null);
    setDragOverKey(null);
  };

  const updateFilters = (patch: Partial<CourseFilterPrefs>) => {
    setFilters((current) => {
      const next = { ...current, ...patch };
      saveCourseFilterPrefs(next);
      return next;
    });
  };

  const resetFilters = () => {
    const next = { ...DEFAULT_COURSE_FILTER_PREFS };
    setFilters(next);
    saveCourseFilterPrefs(next);
  };

  const openPicker = (termKey: string, rowId: string | null) => {
    setQuery("");
    setFilters(fitCourseFilterPrefs(loadCourseFilterPrefs(), ALL_CODES, PUBLISHED_AVAILABILITY_SCOPE));
    setPicker({ termKey, rowId });
  };

  const closePicker = () => {
    setPicker(null);
    setQuery("");
  };

  const chooseCourse = (code: string) => {
    if (!picker) return;
    const info = courseInfo(code);
    setTerms((prev) =>
      prev.map((term) => {
        if (term.key !== picker.termKey) return term;
        if (picker.rowId) {
          return {
            ...term,
            rows: term.rows.map((row) =>
              row.id === picker.rowId
                ? {
                    ...row,
                    code,
                    label: code,
                    credits: info.credits ?? row.credits,
                    le: "",
                  }
                : row,
            ),
          };
        }
        return {
          ...term,
          rows: [
            ...term.rows,
            {
              id: `a:${nextRowId.current++}`,
              code,
              label: code,
              credits: info.credits ?? 0,
              le: "",
            },
          ],
        };
      }),
    );
    closePicker();
  };

  const resetTemplate = () => {
    setTerms(initialTerms);
    setFocusUid(null);
    setPicker(null);
    setQuery("");
    setDragRow(null);
    setDragOverKey(null);
  };

  const pickerTerm = picker ? terms.find((term) => term.key === picker.termKey) : null;
  const changingRow =
    picker?.rowId != null ? terms.flatMap((term) => term.rows).find((row) => row.id === picker.rowId) : null;

  return (
    <section className="card board-card sample-chart-card" aria-labelledby="sample-chart-heading">
      <div className="board-head sample-chart-head">
        <div>
          <span className="picker-kicker">Sample plan · Interactive template</span>
          <h2 id="sample-chart-heading">{plan.title}</h2>
          <p className="card-sub">
            {plan.college ?? "UMD Duluth"}
            {plan.totalCredits ? ` · ${plan.totalCredits} total credits` : ""} · Official schedule from{" "}
            {UMD_SAMPLE_PLANS_SOURCE}. Drag cards between terms, add, change or remove courses to test a
            schedule. This template does not change your working plan.
          </p>
        </div>
        <div className="sample-chart-actions">
          <button type="button" className="btn btn-small btn-ghost" onClick={resetTemplate} title="Restore the official sample plan">
            Reset template
          </button>
          <a
            className="btn btn-small btn-ghost"
            href={plan.sheet}
            target="_blank"
            rel="noreferrer"
            title={`Official sample plan sheet on ${UMD_SAMPLE_PLANS_SOURCE}`}
          >
            Official sheet
          </a>
          <button type="button" className="btn btn-small btn-ghost" onClick={onBrowse}>
            Browse plans
          </button>
          <button type="button" className="btn btn-small btn-primary" onClick={onBack}>
            Back to my plan
          </button>
        </div>
      </div>

      <div className="legend" aria-label="Legend">
        <span className="legend-item">
          <span className="legend-swatch dotted" /> Choice or placeholder
        </span>
        <span className="legend-sep" aria-hidden="true" />
        <span className="legend-item">
          <svg width="34" height="12" aria-hidden="true" className="legend-arrow">
            <line x1="1" y1="6" x2="26" y2="6" className="legend-arrow-line" />
            <path d="M25,2 L33,6 L25,10 Z" className="legend-arrow-head" />
          </svg>
          Prerequisite
        </span>
        <span className="legend-item">
          <svg width="34" height="12" aria-hidden="true" className="legend-arrow">
            <line x1="1" y1="6" x2="26" y2="6" className="legend-arrow-line dashed" />
            <path d="M25,2 L33,6 L25,10 Z" className="legend-arrow-head" />
          </svg>
          Concurrent
        </span>
        <span className="legend-item">
          <GripIcon size={13} /> Drag a card to another term
        </span>
      </div>

      <div className="board-scroll">
        <div className={`board sample-chart-board ${focusUid ? "has-focus" : ""}`}>
          {terms.map((term, termPos) => {
            const credits = term.rows.reduce((sum, row) => sum + row.credits, 0);
            const dropActive = Boolean(dragRow && dragOverKey === term.key);
            return (
              <section
                key={term.key}
                className={`column kind-future sample-flow-column ${term.season === "summer" ? "is-summer" : ""} ${
                  dropActive ? "drop-target" : ""
                }`}
                aria-label={`Year ${term.year} ${seasonLabel(term.season)} semester`}
                onDragOver={(e) => {
                  if (!dragRow) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverKey !== term.key) setDragOverKey(term.key);
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setDragOverKey((current) => (current === term.key ? null : current));
                }}
                onDrop={(e) => {
                  if (!dragRow) return;
                  e.preventDefault();
                  moveRow(dragRow.rowId, term.key);
                  setDragRow(null);
                  setDragOverKey(null);
                }}
              >
                <header className="col-head">
                  <div className="col-heading">
                    <div className="col-badges">
                      <span className="col-badge badge-term">Term {termPos + 1}</span>
                      {term.season === "summer" && <span className="col-badge badge-summer">Summer</span>}
                    </div>
                    <h3>
                      Year {term.year} · {seasonLabel(term.season)}
                    </h3>
                  </div>
                  <span className="credit-pill">{credits} cr</span>
                </header>
                <div className="credit-bar" aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (credits / 18) * 100)}%` }} />
                </div>

                <div className="col-cards">
                  {term.rows.map((row) => {
                    if (!row.code) {
                      return (
                        <div
                          className={`req-frame choice-frame sample-flow-placeholder ${
                            dragRow?.rowId === row.id ? "is-dragging" : ""
                          }`}
                          key={row.id}
                          draggable
                          onDragStart={(e) => handleRowDragStart(e, row.id, term.key)}
                          onDragEnd={handleRowDragEnd}
                        >
                          <div
                            className="choice-slot sample-flow-choice"
                            role="button"
                            tabIndex={0}
                            onClick={() => openPicker(term.key, row.id)}
                            onKeyDown={(e: KeyboardEvent) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                openPicker(term.key, row.id);
                              }
                            }}
                            title="Choose a course for this placeholder slot"
                          >
                            <span className="choice-text">
                              <strong>{row.label}</strong>
                              <small>
                                {row.credits} cr{row.le ? ` · ${row.le}` : ""}
                              </small>
                            </span>
                          </div>
                          <div
                            className="sample-flow-placeholder-actions"
                            onMouseDown={stop}
                            onClick={stop}
                          >
                            <span className="sample-flow-drag">
                              <GripIcon size={12} /> Drag
                            </span>
                            <button
                              type="button"
                              className="btn btn-small btn-ghost"
                              onClick={() => openPicker(term.key, row.id)}
                            >
                              Choose
                            </button>
                            <button
                              type="button"
                              className="sample-flow-remove"
                              onClick={() => removeRow(row.id)}
                              title="Remove this placeholder"
                              aria-label={`Remove ${row.label}`}
                            >
                              <TrashIcon size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    }
                    const uid = row.id;
                    const info = courseInfo(row.code);
                    const focused = relatedUids.has(uid);
                    const tip = [
                      `${row.code} — ${info.title}`,
                      `${row.credits} cr · ${info.known ? info.offered : "Catalog data not found"}`,
                      row.le ? `Liberal education: ${row.le}` : "",
                      "Click to highlight prerequisite arrows, drag to move it, or use the buttons.",
                    ]
                      .filter(Boolean)
                      .join("\n");
                    return (
                      <div
                        className={`req-frame sample-flow-frame ${focused ? "is-focused" : ""} ${
                          dragRow?.rowId === uid ? "is-dragging" : ""
                        }`}
                        key={uid}
                        draggable
                        onDragStart={(e) => handleRowDragStart(e, uid, term.key)}
                        onDragEnd={handleRowDragEnd}
                      >
                        <div
                          className={`course-card sample-flow-card ${info.known ? "" : "unknown-catalog"}`}
                          data-uid={uid}
                          role="button"
                          tabIndex={0}
                          aria-label={`${row.code}, ${info.title}, ${row.credits} credits, Year ${term.year} ${seasonLabel(term.season)}`}
                          title={tip}
                          onClick={() => toggleFocus(uid)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleFocus(uid);
                            }
                          }}
                        >
                          <div className="course-head">
                            <span className="course-code">{row.code}</span>
                            <span className="credit-badge">{row.credits} cr</span>
                          </div>
                          <div className="course-title">
                            {info.known ? info.title : "Course title not in export"}
                          </div>
                          <div className="course-meta">
                            {info.known ? info.offered : "Catalog data not found"}
                            {row.le && <span className="sample-le">{row.le}</span>}
                          </div>
                          <div className="card-actions sample-flow-actions" onMouseDown={stop} onClick={stop}>
                            <span className="drag-hint">
                              <GripIcon size={14} /> Drag
                            </span>
                            <div className="action-buttons">
                              <button
                                type="button"
                                onClick={() => moveRowAdjacent(uid, -1)}
                                disabled={termPos === 0}
                                title="Move to previous term"
                                aria-label={`Move ${row.code} to previous term`}
                              >
                                <ArrowLeftIcon size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => moveRowAdjacent(uid, 1)}
                                disabled={termPos === terms.length - 1}
                                title="Move to next term"
                                aria-label={`Move ${row.code} to next term`}
                              >
                                <ArrowRightIcon size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => openPicker(term.key, uid)}
                                title="Choose a different course"
                                aria-label={`Change ${row.code}`}
                              >
                                <SwapIcon size={14} />
                              </button>
                              <button
                                type="button"
                                className="danger-hover"
                                onClick={() => removeRow(uid)}
                                title="Remove this course from the template"
                                aria-label={`Remove ${row.code}`}
                              >
                                <TrashIcon size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {term.rows.length === 0 && <p className="col-empty">No courses listed</p>}
                </div>

                <div className="col-foot">
                  <button
                    type="button"
                    className="add-course-btn"
                    onClick={() => openPicker(term.key, null)}
                    title={`Add a course to Year ${term.year} ${seasonLabel(term.season)}`}
                  >
                    <PlusIcon size={14} /> Add course
                  </button>
                </div>
              </section>
            );
          })}
          <PrereqArrows edges={edges} focusUid={focusUid} showHistory={true} layoutKey={layoutKey} />
        </div>
      </div>

      {picker && (
        <div className="modal-backdrop" onMouseDown={closePicker} role="presentation">
          <div
            className="modal picker-modal sample-template-picker"
            role="dialog"
            aria-modal="true"
            aria-labelledby="template-picker-title"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <header className="picker-head">
              <div className="picker-head-text">
                <span className="picker-kicker">
                  <span className="chip-dot section-bg-support" />
                  Sample template
                  {pickerTerm ? ` · Year ${pickerTerm.year} ${seasonLabel(pickerTerm.season)}` : ""}
                </span>
                <h2 id="template-picker-title">
                  {picker.rowId ? "Change course" : "Add course"}
                </h2>
                <p className="picker-desc">
                  Search the UMD Duluth catalog. Changes stay in this template and do not change your working
                  plan.
                  {changingRow ? ` Current row: ${changingRow.code ?? changingRow.label}.` : ""}
                </p>
                <p className="picker-sb-source">{availabilitySourceText()}</p>
              </div>
              <button type="button" className="icon-btn modal-close" onClick={closePicker} aria-label="Close course search">
                <CloseIcon size={18} />
              </button>
            </header>

            <div className="picker-search">
              <SearchIcon size={17} />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${ALL_CODES.length} catalog courses by code or title…`}
                aria-label="Search catalog courses"
                autoComplete="off"
                spellCheck={false}
              />
              {query && (
                <button type="button" className="search-clear" onClick={() => setQuery("")} aria-label="Clear search">
                  <CloseIcon size={13} />
                </button>
              )}
            </div>

            <CourseFilterBar
              baseCodes={ALL_CODES}
              discipline={discipline}
              onDiscipline={(value) => updateFilters({ discipline: value })}
              level={level}
              onLevel={(value) => updateFilters({ level: value })}
              delivery={delivery}
              onDelivery={(value) => updateFilters({ delivery: value })}
              availability={availabilityFilter}
              onAvailability={(value) => updateFilters({ availability: value })}
              sort={sort}
              onSort={(value) => updateFilters({ sort: value })}
              scope={PUBLISHED_AVAILABILITY_SCOPE}
              onReset={resetFilters}
            />

            <div className="picker-count" aria-live="polite">
              {filteredCodes.length} of {ALL_CODES.length} courses
              {filteredCodes.length > 80 ? ` · showing the first ${shownCodes.length}` : ""} · click a row to use it in
              this template
            </div>

            <div className="picker-list">
              {filteredCodes.length === 0 && (
                <p className="picker-empty">
                  No courses match{query.trim() ? ` “${query.trim()}”` : ""}. Try another code, title, discipline,
                  level, delivery or availability.
                </p>
              )}
              {shownCodes.map((code) => {
                const info = courseInfo(code);
                const creditText = info.credits === null ? "cr —" : `${info.credits} cr`;
                const sbText = availabilityCompactText(code);
                const sbSummary = availabilitySummaryText(code);
                return (
                  <button
                    key={code}
                    type="button"
                    className="picker-row"
                    onClick={() => chooseCourse(code)}
                    aria-label={`${code}, ${info.title}, ${creditText}`}
                  >
                    <span className="picker-code">{code}</span>
                    <span className="picker-main">
                      <span className="picker-title">{info.title}</span>
                      <span className="picker-meta" title={sbSummary ?? undefined}>
                        {creditText} · {info.offered}
                      </span>
                      {sbText && (
                        <span className="picker-sb" title={sbSummary ?? undefined}>
                          {sbText}
                        </span>
                      )}
                    </span>
                    <span className="picker-cta">Choose</span>
                  </button>
                );
              })}
              {filteredCodes.length > 80 && (
                <p className="picker-empty">
                  Showing the first {shownCodes.length} of {filteredCodes.length} courses — narrow the search or
                  filters.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
