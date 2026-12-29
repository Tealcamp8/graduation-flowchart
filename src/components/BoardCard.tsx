import type { DragEvent, MouseEvent } from "react";
import {
  availabilityFor,
  availabilityStatusText,
  availabilitySummaryText,
  scheduleBuilderCheckUrl,
} from "../lib/availability";
import { SECTION_META, courseInfo, creditsOf, takenLabels } from "../lib/curriculum";
import type { SlotDef } from "../lib/curriculum";
import type { AlsoTag } from "../lib/coverage";
import { prereqText } from "../lib/prereqs";
import { apasTermToId, termLabel, termShort } from "../lib/terms";
import type { PlanIssue, TakenCourse } from "../lib/types";
import { issueShortLabel } from "../lib/validate";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GripIcon,
  LockIcon,
  SwapIcon,
  TrashIcon,
} from "./icons";

function stop(e: MouseEvent) {
  e.stopPropagation();
}

function IssueChips({ issues }: { issues: PlanIssue[] }) {
  if (issues.length === 0) return null;
  const shown = issues.slice(0, 2);
  const rest = issues.length - shown.length;
  return (
    <div className="issue-chips">
      {shown.map((issue) => (
        <span
          key={issue.id}
          className={`issue-chip ${issue.severity} kind-${issue.kind}`}
          title={issue.message}
        >
          {issueShortLabel(issue.kind)}
        </span>
      ))}
      {rest > 0 && (
        <span className="issue-chip more" title={issues.slice(2).map((i) => i.message).join("\n")}>
          +{rest}
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Planned card (draggable): a slot course or an extra course
// ---------------------------------------------------------------------------
interface PlannedCardProps {
  uid: string;
  code: string;
  term: string;
  slot?: SlotDef;
  also: AlsoTag[];
  issues: PlanIssue[];
  dragging: boolean;
  focused: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onToggleFocus: (uid: string) => void;
  onDragStart: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  onMove: (dir: -1 | 1) => void;
  onChange?: () => void;
  onClear: () => void;
}

export function PlannedCard({
  uid,
  code,
  term,
  slot,
  also,
  issues,
  dragging,
  focused,
  canMoveLeft,
  canMoveRight,
  onToggleFocus,
  onDragStart,
  onDragEnd,
  onMove,
  onChange,
  onClear,
}: PlannedCardProps) {
  const info = courseInfo(code);
  const exactAvailability = availabilityFor(code, term);
  const offering = availabilityStatusText(code, term) ?? info.offered;
  const sbSummary = availabilitySummaryText(code);
  const sbCheckUrl = scheduleBuilderCheckUrl(code, term);
  const section = slot?.section ?? "support";
  const boxLabel = slot ? slot.boxLabel : "Additional course";
  const legend = slot
    ? `${SECTION_META[slot.section].label} · ${boxLabel}`
    : "Extra · Additional course";
  const credits = creditsOf(code);
  const creditsText = info.credits === null ? "cr ?" : `${credits} cr`;
  const note = slot?.note;
  const tip = [
    `${code} — ${info.title}`,
    `${creditsText} · ${offering}`,
    sbSummary ?? "",
    prereqText(code) ?? "No prerequisite rule in the dataset.",
    note ?? "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div
      className={`req-frame section-${section} planned-frame ${focused ? "is-focused" : ""}`}
    >
      <div className="req-legend">
        <span className="req-dot" aria-hidden="true" />
        <span className="req-legend-text">{legend}</span>
        {also.map((a) => (
          <span className="also-tag" key={`${a.section}-${a.label}`}>
            + {SECTION_META[a.section].label} · {a.label}
          </span>
        ))}
      </div>

      <div
        className={`course-card planned ${dragging ? "dragging" : ""}`}
        data-uid={uid}
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={() => onToggleFocus(uid)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleFocus(uid);
          }
        }}
        role="button"
        tabIndex={0}
        aria-label={`${code}, ${info.title}, ${creditsText}, planned for ${termLabel(term)}. Drag to another term or use the move buttons.`}
        title={tip}
      >
        <div className="course-head">
          <span className="course-code">{code}</span>
          <span className="credit-badge">{creditsText}</span>
        </div>
        <div className="course-title">{info.title}</div>
        <div className="course-meta">
          <span
            className={`meta-offered ${exactAvailability ? "has-sb" : ""}`}
            title={sbSummary ?? undefined}
          >
            {offering}
          </span>
          {sbCheckUrl && (
            <a
              className="sb-check-link"
              href={sbCheckUrl}
              target="_blank"
              rel="noreferrer"
              onMouseDown={stop}
              onClick={stop}
              draggable={false}
              title={`Check ${code} for ${termLabel(term)} in ScheduleBuilder`}
            >
              Check in ScheduleBuilder ↗
            </a>
          )}
        </div>
        <IssueChips issues={issues} />

        <div className="card-actions">
          <span className="drag-hint">
            <GripIcon size={14} /> Drag
          </span>
          <div className="action-buttons" onMouseDown={stop} onClick={stop}>
            <button
              type="button"
              onClick={() => onMove(-1)}
              disabled={!canMoveLeft}
              title="Move to previous term"
              aria-label={`Move ${code} to previous term`}
            >
              <ArrowLeftIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => onMove(1)}
              disabled={!canMoveRight}
              title="Move to next term"
              aria-label={`Move ${code} to next term`}
            >
              <ArrowRightIcon size={14} />
            </button>
            {onChange && (
              <button type="button" onClick={onChange} title="Choose a different course for this box" aria-label={`Change ${code}`}>
                <SwapIcon size={14} />
              </button>
            )}
            <button
              type="button"
              className="danger-hover"
              onClick={onClear}
              title={slot ? "Clear this course (the box becomes a dotted choice box)" : "Remove this extra course"}
              aria-label={slot ? `Clear ${code}` : `Remove ${code}`}
            >
              <TrashIcon size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Locked card (cannot be dragged): completed or in-progress taken course
// ---------------------------------------------------------------------------
interface LockedCardProps {
  taken: TakenCourse;
  focused: boolean;
  onToggleFocus: (uid: string | null) => void;
}

function gradeClass(taken: TakenCourse): string {
  if (taken.inProgress) return "ip";
  const g = taken.grade.toUpperCase();
  if (g.startsWith("A")) return "a";
  if (g.startsWith("B")) return "b";
  if (g.startsWith("C") || g.startsWith("D")) return "c";
  if (g.startsWith("T")) return "t";
  if (g === "W" || g === "F") return "w";
  return "other";
}

export function LockedCard({ taken, focused, onToggleFocus }: LockedCardProps) {
  const uid = `taken:${taken.code}`;
  const labels = takenLabels(taken.code);
  const primary = labels[0];
  const info = courseInfo(taken.code);
  const title = prettyTitle(info.title);
  const termId = apasTermToId(taken.term);
  const termText = termId ? termShort(termId) : taken.term;
  const gradeText = taken.inProgress ? "IP" : taken.grade;
  const gClass = gradeClass(taken);
  const tip = [
    `${taken.code} — ${title}`,
    taken.inProgress
      ? `In progress (${termText}) · ${taken.credits} cr · locked in place`
      : `Completed ${termText} · grade ${taken.grade} · ${taken.credits} cr · locked in place`,
    "Already taken: this card cannot be dragged.",
  ].join("\n");

  return (
    <div
      className={`req-frame locked-frame section-${primary.section} ${taken.inProgress ? "locked-ip" : "locked-done"} ${focused ? "is-focused" : ""}`}
      data-uid={uid}
      onClick={() => onToggleFocus(uid)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggleFocus(uid);
        }
      }}
      aria-label={`${taken.code}, ${title}, grade ${gradeText}, locked in place`}
      title={tip}
    >
      <div className="req-legend">
        <span className="req-dot" aria-hidden="true" />
        <span className="req-legend-text">
          {SECTION_META[primary.section].label} · {primary.text}
        </span>
        {labels.slice(1).map((l) => (
          <span className="also-tag" key={l.text}>
            + {SECTION_META[l.section].label} · {l.text}
          </span>
        ))}
        <span className="lock-note">
          <LockIcon size={12} /> Locked
        </span>
      </div>

      <div className={`course-card locked ${taken.inProgress ? "in-progress" : "completed"}`}>
        <div className="course-head">
          <span className="course-code">{taken.code}</span>
          <span className={`grade-badge grade-${gClass}`} title={taken.inProgress ? "In progress" : `Grade: ${taken.grade}`}>
            {gradeText === "IP" ? "IP" : `Grade ${gradeText}`}
          </span>
        </div>
        <div className="course-title">{title}</div>
        <div className="course-meta">
          {taken.inProgress ? "In progress" : termText} · {taken.credits} cr
        </div>
      </div>
    </div>
  );
}

function prettyTitle(value: string): string {
  if (value !== value.toUpperCase()) return value;
  return value
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\bUs\b/g, "US");
}
