import { useEffect, useMemo, useState } from "react";
import type { DragEvent } from "react";
import { AUDIT, REQUIREMENTS, SECTION_META, columnForTakenTerm, isGenericCurriculum } from "../lib/curriculum";
import { scheduleBuilderPreload } from "../lib/availability";
import type { ScheduleBuilderPreload } from "../lib/availability";
import { buildBoardColumns } from "../lib/board";
import type { BoardColumn } from "../lib/board";
import { computeTermDragInfos } from "../lib/dragTargets";
import type { TermDragInfo } from "../lib/dragTargets";
import type { PlanAction } from "../lib/state";
import type { DragPayload, PlanIssue, PlanState, PickerTarget, Section } from "../lib/types";
import type { PlanEvaluation } from "../lib/validate";
import { ChoiceSlot } from "./ChoiceSlot";
import { LockedCard, PlannedCard } from "./BoardCard";
import { PrereqArrows } from "./PrereqArrows";
import { PlusIcon, SwapIcon } from "./icons";

interface BoardProps {
  state: PlanState;
  evaluation: PlanEvaluation;
  focusUid: string | null;
  onToggleFocus: (uid: string | null) => void;
  onOpenPicker: (target: PickerTarget) => void;
  dispatch: (action: PlanAction) => void;
  dragging: DragPayload | null;
  onDragStart: (event: DragEvent<HTMLElement>, payload: DragPayload) => void;
  onDragEnd: () => void;
  onDropBankCourse: (code: string, term: string, preferredSlotId?: string, requirementLabel?: string) => void;
  onDropRequirement: (requirementId: string, term: string, preferredSlotId?: string, requirementLabel?: string) => void;
  onRearrange: () => void;
}

const LEGEND_SECTIONS: Section[] = ["lided", "major", "minor", "support"];

function TermScheduleBuilderLink({ columnTitle, preload }: { columnTitle: string; preload: ScheduleBuilderPreload }) {
  const count = preload.codes.length;
  const skippedCount = preload.skipped.length;
  const visible =
    count === 1 ? "Check course in ScheduleBuilder ↗" : `Check all ${count} in ScheduleBuilder ↗`;
  const what = count === 1 ? "its course" : `all ${count} courses`;
  const preferred = count === 1 ? "as a preferred course" : "as preferred courses";
  const skippedNote =
    skippedCount > 0
      ? ` ${skippedCount} course${skippedCount === 1 ? "" : "s"} not listed in ScheduleBuilder ${
          skippedCount === 1 ? "is" : "are"
        } skipped.`
      : "";
  return (
    <a
      className="term-sb-link"
      href={preload.url}
      target="_blank"
      rel="noreferrer"
      title={`Open ${columnTitle} in ScheduleBuilder and add ${what} ${preferred} in a new plan.${skippedNote}`}
      aria-label={`${visible} for ${columnTitle}: add ${what} ${preferred} in a new ScheduleBuilder plan.${skippedNote}`}
    >
      {visible}
    </a>
  );
}

interface ColumnProps {
  column: BoardColumn;
  state: PlanState;
  evaluation: PlanEvaluation;
  issuesByUid: Map<string, PlanIssue[]>;
  focusUid: string | null;
  relatedUids: Set<string>;
  onToggleFocus: (uid: string | null) => void;
  onOpenPicker: (target: PickerTarget) => void;
  dispatch: (action: PlanAction) => void;
  editableTerms: string[];
  dragging: DragPayload | null;
  dragOver: boolean;
  dragInfo: TermDragInfo | null;
  onDragStart: (event: DragEvent<HTMLElement>, payload: DragPayload) => void;
  onDragEnd: () => void;
  onDragEnterColumn: (term: string) => void;
  onDragLeaveColumn: (term: string) => void;
  onDropColumn: (term: string) => void;
}

function SemesterColumn({
  column,
  state,
  evaluation,
  issuesByUid,
  focusUid,
  relatedUids,
  onToggleFocus,
  onOpenPicker,
  dispatch,
  editableTerms,
  dragging,
  dragOver,
  dragInfo,
  onDragStart,
  onDragEnd,
  onDragEnterColumn,
  onDragLeaveColumn,
  onDropColumn,
}: ColumnProps) {
  const max = state.inputs.maxCredits;
  const isFuture = column.kind === "future" && column.term !== null;
  const term = column.term;

  const takenCards = column.kind === "transfer" || column.kind === "history" || column.kind === "current"
    ? AUDIT.taken.filter((t) => columnForTakenTerm(t.term) === column.id)
    : [];

  const credits = isFuture
    ? evaluation.plannedCreditsByTerm[column.id] ?? 0
    : takenCards.reduce((sum, t) => sum + t.credits, 0);
  const over = isFuture && credits > max;
  const pct = isFuture ? Math.min(100, max > 0 ? (credits / max) * 100 : 0) : 100;

  const extras = isFuture ? state.extras.filter((e) => e.term === column.id) : [];
  const hasCards = column.slots.length > 0 || extras.length > 0 || takenCards.length > 0;

  const termCodes: string[] = [];
  if (isFuture) {
    for (const slot of column.slots) {
      const st = state.slots[slot.id];
      if (st?.course) termCodes.push(st.course);
    }
    for (const extra of extras) termCodes.push(extra.code);
  } else if (term) {
    for (const taken of takenCards) termCodes.push(taken.code);
  }
  const sbPreload = term ? scheduleBuilderPreload(term, termCodes) : null;

  const termPos = (t: string) => editableTerms.indexOf(t);
  const moveTarget = (t: string, dir: -1 | 1): string | null => {
    const i = termPos(t);
    const j = i + dir;
    return i >= 0 && j >= 0 && j < editableTerms.length ? editableTerms[j] : null;
  };

  const dragEligible = Boolean(isFuture && dragging && dragInfo?.eligible);
  const dragBlocked = Boolean(isFuture && dragging && dragInfo && !dragInfo.eligible);
  const dragCurrent = Boolean(isFuture && dragging && dragInfo?.current);
  const classes = [
    "column",
    `kind-${column.kind}`,
    column.summer ? "is-summer" : "",
    over ? "is-over" : "",
    column.isTarget ? "is-target" : "",
    column.afterTarget ? "is-after" : "",
    dragEligible ? "drag-eligible" : "",
    dragBlocked ? "drag-blocked" : "",
    dragCurrent ? "drag-current" : "",
    dragOver && dragging && dragInfo?.eligible ? "drop-target" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const dragProps = isFuture && term
    ? {
        onDragOver: (e: DragEvent<HTMLDivElement>) => {
          if (!dragging) return;
          if (dragInfo && !dragInfo.eligible) {
            e.dataTransfer.dropEffect = "none";
            return;
          }
          e.preventDefault();
          e.dataTransfer.dropEffect = dragging.kind === "bank" ? "copy" : "move";
          if (!dragOver) onDragEnterColumn(term);
        },
        onDragLeave: (e: DragEvent<HTMLDivElement>) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          onDragLeaveColumn(term);
        },
        onDrop: (e: DragEvent<HTMLDivElement>) => {
          if (!dragging) return;
          if (dragInfo && !dragInfo.eligible) return;
          e.preventDefault();
          onDropColumn(term);
        },
      }
    : {};

  const toggleFocus = (uid: string | null) => onToggleFocus(focusUid === uid ? null : uid);

  return (
    <section className={classes} aria-label={`${column.title} semester`} {...dragProps}>
      <header className="col-head">
        <div className="col-heading">
          <div className="col-badges">
            {column.kind === "current" && <span className="col-badge badge-now">Now</span>}
            {(column.kind === "history" || column.kind === "transfer") && (
              <span className="col-badge badge-done">{column.kind === "transfer" ? "Transfer" : "Done"}</span>
            )}
            {column.kind === "current" && <span className="col-badge badge-done">Locked</span>}
            {isFuture && column.isTarget && <span className="col-badge badge-target">Target</span>}
            {isFuture && column.afterTarget && <span className="col-badge badge-after">After target</span>}
            {isFuture && column.summer && <span className="col-badge badge-summer">Summer</span>}
            {isFuture && !column.isTarget && !column.afterTarget && !column.summer && (
              <span className="col-badge badge-term">{column.subtitle}</span>
            )}
          </div>
          <h3>{column.title}</h3>
        </div>
        <span className={`credit-pill ${over ? "over" : ""}`}>
          {isFuture ? `${credits} / ${max} cr` : `${credits} cr`}
        </span>
      </header>
      <div className="credit-bar" aria-hidden="true">
        <span className={over ? "over" : ""} style={{ width: `${pct}%` }} />
      </div>

      <div className="col-cards">
        {takenCards.map((taken) => {
          const uid = `taken:${taken.code}`;
          return <LockedCard key={uid} taken={taken} focused={relatedUids.has(uid)} onToggleFocus={toggleFocus} />;
        })}

        {isFuture &&
          column.slots.map((slot) => {
            const st = state.slots[slot.id];
            const uid = `slot:${slot.id}`;
            if (!st) return null;
            if (st.course === null) {
              return (
                <ChoiceSlot
                  key={slot.id}
                  slot={slot}
                  onOpen={() => onOpenPicker({ kind: "slot", slotId: slot.id })}
                  onHide={() => dispatch({ type: "hideSlot", slotId: slot.id })}
                />
              );
            }
            const nextTerm = moveTarget(st.term, 1);
            const prevTerm = moveTarget(st.term, -1);
            return (
              <PlannedCard
                key={slot.id}
                uid={uid}
                slot={slot}
                code={st.course}
                term={st.term}
                also={evaluation.alsoByUid[uid] ?? []}
                issues={issuesByUid.get(uid) ?? []}
                dragging={dragging?.kind === "slot" && dragging.id === slot.id}
                focused={relatedUids.has(uid)}
                canMoveLeft={Boolean(prevTerm)}
                canMoveRight={Boolean(nextTerm)}
                onToggleFocus={toggleFocus}
                onDragStart={(event) => onDragStart(event, { kind: "slot", id: slot.id })}
                onDragEnd={onDragEnd}
                onMove={(dir) => {
                  const target = moveTarget(st.term, dir);
                  if (target) dispatch({ type: "moveSlot", slotId: slot.id, term: target });
                }}
                onChange={() => onOpenPicker({ kind: "slot", slotId: slot.id })}
                onClear={() => dispatch({ type: "clearSlot", slotId: slot.id })}
              />
            );
          })}

        {isFuture &&
          extras.map((extra) => {
            const uid = `extra:${extra.id}`;
            const prevTerm = moveTarget(extra.term, -1);
            const nextTerm = moveTarget(extra.term, 1);
            return (
              <PlannedCard
                key={extra.id}
                uid={uid}
                code={extra.code}
                term={extra.term}
                also={evaluation.alsoByUid[uid] ?? []}
                issues={issuesByUid.get(uid) ?? []}
                dragging={dragging?.kind === "extra" && dragging.id === extra.id}
                focused={relatedUids.has(uid)}
                canMoveLeft={Boolean(prevTerm)}
                canMoveRight={Boolean(nextTerm)}
                onToggleFocus={toggleFocus}
                onDragStart={(event) => onDragStart(event, { kind: "extra", id: extra.id })}
                onDragEnd={onDragEnd}
                onMove={(dir) => {
                  const target = moveTarget(extra.term, dir);
                  if (target) dispatch({ type: "moveExtra", id: extra.id, term: target });
                }}
                onClear={() => dispatch({ type: "removeExtra", id: extra.id })}
              />
            );
          })}

        {!hasCards && !isFuture && (
          <p className="col-empty">{column.kind === "transfer" ? "No transfer credit" : "No courses"}</p>
        )}
      </div>

      {term && (isFuture || sbPreload) && (
        <div className="col-foot">
          {sbPreload && <TermScheduleBuilderLink columnTitle={column.title} preload={sbPreload} />}
          {isFuture && (
            <>
              {dragging && dragInfo && (
                <div
                  className={`col-drag-note ${
                    dragInfo.eligible ? "is-eligible" : dragCurrent ? "is-current" : "is-blocked"
                  } ${dragOver ? "is-hover" : ""}`}
                  role="status"
                  aria-live="polite"
                >
                  {dragInfo.eligible ? (
                    dragging?.kind === "requirement" ? (
                      <span className="col-drag-fill">
                        Place empty box: <strong>{dragInfo.fills}</strong>
                      </span>
                    ) : (
                      <>
                        <span className="col-drag-credit">
                          {dragInfo.creditsBefore} + {dragInfo.courseCredits} = {dragInfo.creditsAfter} /
                          {dragInfo.maxCredits} cr
                        </span>
                        {dragInfo.fills && (
                          <span className="col-drag-fill">
                            Fills: <strong>{dragInfo.fills}</strong>
                          </span>
                        )}
                        {dragInfo.checkCatalog && (
                          <span className="col-drag-catalog">Check catalog for offering term</span>
                        )}
                      </>
                    )
                  ) : dragCurrent ? (
                    <span className="col-drag-reason">Current term</span>
                  ) : (
                    <span className="col-drag-reason">{dragInfo.reason}</span>
                  )}
                </div>
              )}
              <button
                type="button"
                className="add-course-btn"
                onClick={() => onOpenPicker({ kind: "extra", term })}
                title={`Add a course to ${column.title}. It fills a matching requirement box when one is open.`}
              >
                <PlusIcon size={14} /> Add course
              </button>
              {column.slots.length === 0 && extras.length === 0 && (
                <p className="col-drop-hint">{dragging ? "Drop here" : "Empty term"}</p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

export function Board({
  state,
  evaluation,
  focusUid,
  onToggleFocus,
  onOpenPicker,
  dispatch,
  dragging,
  onDragStart,
  onDragEnd,
  onDropBankCourse,
  onDropRequirement,
  onRearrange,
}: BoardProps) {
  const [dragOverTerm, setDragOverTerm] = useState<string | null>(null);
  const [showHistoryEdges, setShowHistoryEdges] = useState(true);

  const columns = useMemo(() => buildBoardColumns(state, evaluation.placed), [state, evaluation.placed]);
  const editableTerms = useMemo(() => columns.filter((c) => c.editable).map((c) => c.id), [columns]);
  const dragInfos = useMemo(
    () => (dragging ? computeTermDragInfos(state, evaluation, dragging, editableTerms) : new Map<string, TermDragInfo>()),
    [state, evaluation, dragging, editableTerms],
  );

  const issuesByUid = useMemo(() => {
    const map = new Map<string, PlanIssue[]>();
    for (const issue of evaluation.issues) {
      // Prerequisite issues belong on the dependent course (the first uid).
      const uids = issue.kind === "prereq" ? issue.uids?.slice(0, 1) ?? [] : issue.uids ?? [];
      for (const uid of uids) {
        const arr = map.get(uid);
        if (arr) arr.push(issue);
        else map.set(uid, [issue]);
      }
    }
    return map;
  }, [evaluation.issues]);

  // Clear a stale highlight if its card disappears (cleared, removed, hidden).
  useEffect(() => {
    if (!focusUid) return;
    const exists = evaluation.placed.all.some((p) => p.uid === focusUid);
    if (!exists) onToggleFocus(null);
  }, [focusUid, evaluation.placed, onToggleFocus]);

  const relatedUids = useMemo(() => {
    const set = new Set<string>();
    if (!focusUid) return set;
    set.add(focusUid);
    for (const edge of evaluation.edges) {
      if (edge.status === "history" && !showHistoryEdges) continue;
      if (edge.fromUid === focusUid) set.add(edge.toUid);
      if (edge.toUid === focusUid) set.add(edge.fromUid);
    }
    return set;
  }, [focusUid, evaluation.edges, showHistoryEdges]);

  const handleDragEnd = () => {
    onDragEnd();
    setDragOverTerm(null);
  };

  const handleDrop = (term: string) => {
    if (dragging) {
      const info = dragInfos.get(term);
      if (!info?.eligible) {
        onDragEnd();
        setDragOverTerm(null);
        return;
      }
      if (dragging.kind === "slot") dispatch({ type: "moveSlot", slotId: dragging.id, term });
      else if (dragging.kind === "extra") dispatch({ type: "moveExtra", id: dragging.id, term });
      else if (dragging.kind === "requirement") {
        onDropRequirement(dragging.requirementId, term, dragging.preferredSlotId, dragging.requirementLabel);
      } else {
        onDropBankCourse(dragging.code, term, dragging.preferredSlotId, dragging.requirementLabel);
      }
    }
    onDragEnd();
    setDragOverTerm(null);
  };

  const layoutKey = JSON.stringify({
    slots: state.slots,
    extras: state.extras,
    inputs: state.inputs,
    cols: columns.map((c) => c.id),
  });

  const historyEdgeCount = evaluation.edges.filter((e) => e.status === "history").length;

  return (
    <section className="card board-card" aria-labelledby="board-heading">
      <div className="board-head">
        <div>
          <h2 id="board-heading">Interactive flow chart</h2>
          <p className="card-sub">
            Each column is a semester. Drag a course card to another future term (or use the arrow buttons), or drag
            it down to the requirements bank. Drag a class from the requirements bank into a term to place it.
            Eligible terms light up while you drag. Locked cards stay put.
          </p>
        </div>
        <div className="board-head-actions">
          <button
            type="button"
            className="btn btn-small btn-ghost rearrange-btn"
            onClick={onRearrange}
            title="Try to move placed classes into matching requirement boxes and better terms"
          >
            <SwapIcon size={14} /> Rearrange
          </button>
          <label className="check-toggle" title="Show prerequisite arrows between courses you have already completed">
            <input
              type="checkbox"
              checked={showHistoryEdges}
              onChange={(e) => setShowHistoryEdges(e.target.checked)}
            />
            <span className="check-box" aria-hidden="true" />
            <span>
              History arrows <span className="muted">({historyEdgeCount})</span>
            </span>
          </label>
        </div>
      </div>

      <div className="legend" aria-label="Legend">
        {(isGenericCurriculum()
          ? LEGEND_SECTIONS.filter((s) => s === "support" || REQUIREMENTS.some((r) => r.section === s))
          : LEGEND_SECTIONS
        ).map((section) => (
          <span className="legend-item" key={section}>
            <span className={`legend-dot section-bg-${section}`} />
            {SECTION_META[section].label}
          </span>
        ))}
        <span className="legend-sep" aria-hidden="true" />
        <span className="legend-item">
          <span className="legend-swatch locked-done" /> Locked · done
        </span>
        <span className="legend-item">
          <span className="legend-swatch locked-ip" /> Locked · in progress
        </span>
        <span className="legend-item">
          <span className="legend-swatch dotted" /> Choice box
        </span>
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
      </div>

      <div className="board-scroll">
        <div className={`board ${focusUid ? "has-focus" : ""}`}>
          {columns.map((column) => (
            <SemesterColumn
              key={column.id}
              column={column}
              state={state}
              evaluation={evaluation}
              issuesByUid={issuesByUid}
              focusUid={focusUid}
              relatedUids={relatedUids}
              onToggleFocus={onToggleFocus}
              onOpenPicker={onOpenPicker}
              dispatch={dispatch}
              editableTerms={editableTerms}
              dragging={dragging}
              dragOver={dragOverTerm === column.id}
              dragInfo={dragInfos.get(column.id) ?? null}
              onDragStart={onDragStart}
              onDragEnd={handleDragEnd}
              onDragEnterColumn={(term) => setDragOverTerm(term)}
              onDragLeaveColumn={(term) => setDragOverTerm((cur) => (cur === term ? null : cur))}
              onDropColumn={handleDrop}
            />
          ))}
          <PrereqArrows
            edges={evaluation.edges}
            focusUid={focusUid}
            showHistory={showHistoryEdges}
            layoutKey={layoutKey}
          />
        </div>
      </div>
    </section>
  );
}
