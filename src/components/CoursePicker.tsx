import { useEffect, useMemo, useRef, useState } from "react";
import {
  AUDIT,
  REQUIREMENT_BY_ID,
  SECTION_META,
  SLOT_BY_ID,
  courseInfo,
  courseRequirementTags,
  slotAllowedCodes,
  subjectOf,
} from "../lib/curriculum";
import { planReducer } from "../lib/state";
import { termLabel } from "../lib/terms";
import type { PlanIssue, PlanState, PickerTarget } from "../lib/types";
import type { RequirementResult } from "../lib/coverage";
import type { PlanEvaluation } from "../lib/validate";
import { evaluatePlan, issueShortLabel } from "../lib/validate";
import { CloseIcon, SearchIcon } from "./icons";

interface CoursePickerProps {
  target: PickerTarget;
  state: PlanState;
  evaluation: PlanEvaluation;
  onSelect: (code: string) => void;
  onClose: () => void;
}

interface Row {
  code: string;
  title: string;
  credits: number | null;
  offered: string;
  known: boolean;
  taken: boolean;
  placedElsewhere: { term: string }[];
  isCurrent: boolean;
  inBank: boolean;
  disabled: boolean;
  tags: string[];
  chips: { text: string; detail: string }[];
  leavesUnmet: RequirementResult[];
}

const EXTRA_RESULT_LIMIT = 80;

function issueChip(issue: PlanIssue): { text: string; detail: string } {
  let text: string = issueShortLabel(issue.kind);
  if (issue.kind === "prereq") {
    text = issue.message.includes("none are in the plan") ? "Needs a prerequisite" : "Prerequisite order";
  } else if (issue.kind === "offering") {
    text = "Offering term";
  } else if (issue.kind === "credits") {
    text = "Over credit limit";
  } else if (issue.kind === "target") {
    text = "After target term";
  } else if (issue.kind === "summer") {
    text = "Summer is off";
  } else if (issue.kind === "duplicate") {
    text = "Already counted";
  }
  return { text, detail: issue.message };
}

export function CoursePicker({ target, state, evaluation, onSelect, onClose }: CoursePickerProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const slotDef = target.kind === "slot" ? SLOT_BY_ID[target.slotId] : undefined;
  const reqDef = slotDef ? REQUIREMENT_BY_ID[slotDef.requirementId] : undefined;
  const term =
    target.kind === "slot"
      ? state.slots[target.slotId]?.term ?? slotDef?.defaultTerm ?? "F2027"
      : target.kind === "extra"
        ? target.term
        : null;
  const heading =
    target.kind === "slot" && slotDef
      ? `${SECTION_META[slotDef.section].label} · ${slotDef.boxLabel}`
      : target.kind === "extra"
        ? `Extra course · ${termLabel(term!)}`
        : "Future class bank";
  const description =
    target.kind === "slot"
      ? reqDef?.description ?? ""
      : target.kind === "bank"
        ? "Search the full UMD catalog export. Add classes to the bank, then drag them into a future term or auto-place them."
        : "Search the full UMD catalog export. Extra courses are counted by the same requirement checker as template boxes.";
  const note = slotDef?.note;

  const baseOptions = useMemo(() => {
    if (target.kind === "slot" && slotDef) {
      return slotAllowedCodes(slotDef).filter(
        (code) => !slotDef.excludeSubjects?.includes(subjectOf(code)),
      );
    }
    return Object.keys(AUDIT.catalog).sort();
  }, [target.kind, slotDef]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = baseOptions;
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      list = baseOptions.filter((code) => {
        const info = courseInfo(code);
        const haystack = `${code} ${info.title} ${info.offered}`.toLowerCase();
        return tokens.every((t) => haystack.includes(t));
      });
    }
    return target.kind === "slot" ? list : list.slice(0, EXTRA_RESULT_LIMIT);
  }, [baseOptions, query, target.kind]);

  const currentUnmet = useMemo(() => new Set(evaluation.unmet.map((r) => r.def.id)), [evaluation.unmet]);

  const rows: Row[] = useMemo(() => {
    return filtered.map((code) => {
      const info = courseInfo(code);
      const taken = AUDIT.taken.some((t) => t.code === code);
      const placed = evaluation.placed.byCode.get(code) ?? [];
      const placedElsewhere = placed.filter(
        (p) => !(target.kind === "slot" && p.slotId === target.slotId),
      );
      const isCurrent = target.kind === "slot" && state.slots[target.slotId]?.course === code;
      const inBank = target.kind === "bank" && state.bank.includes(code);

      let nextState = state;
      if (target.kind === "slot") nextState = planReducer(state, { type: "fillSlot", slotId: target.slotId, code });
      else if (target.kind === "extra") nextState = planReducer(state, { type: "addExtra", code, term: target.term });
      else nextState = planReducer(state, { type: "addToBank", code });

      const nextEval = evaluatePlan(nextState);
      const uid =
        target.kind === "slot"
          ? `slot:${target.slotId}`
          : target.kind === "extra"
            ? `extra:${nextState.extras[nextState.extras.length - 1]?.id ?? ""}`
            : null;
      const chips =
        target.kind === "bank"
          ? []
          : nextEval.issues
              .filter((i) => i.severity === "error" && (i.uids ?? []).includes(uid ?? ""))
              .map(issueChip);
      const leavesUnmet = nextEval.unmet.filter(
        (r) => !currentUnmet.has(r.def.id) && r.def.section !== "support",
      );
      const tags = courseRequirementTags(code).filter(
        (t) => !(reqDef && t === reqDef.label),
      );

      return {
        code,
        title: info.title,
        credits: info.credits,
        offered: info.offered,
        known: info.known,
        taken,
        placedElsewhere,
        isCurrent,
        inBank,
        disabled: taken || placedElsewhere.length > 0 || inBank,
        tags,
        chips,
        leavesUnmet,
      };
    });
  }, [filtered, state, target, evaluation.placed, currentUnmet, reqDef]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

        const truncated =
        target.kind !== "slot" && baseOptions.length > filtered.length && filtered.length === EXTRA_RESULT_LIMIT;

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="modal picker-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="picker-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <span className={`picker-kicker section-text-${slotDef?.section ?? "support"}`}>
              <span className={`chip-dot section-bg-${slotDef?.section ?? "support"}`} />
              {heading}
              {target.kind === "slot" && term && <span className="picker-term-chip">{termLabel(term)}</span>}
            </span>
            <h2 id="picker-title">
              {target.kind === "slot"
                ? "Choose a course for this box"
                : target.kind === "bank"
                  ? "Add a class to the bank"
                  : "Add a course"}
            </h2>
            <p className="picker-desc">{description}</p>
            {note && <p className="picker-note">{note}</p>}
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close course picker">
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="picker-search">
          <SearchIcon size={17} />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              target.kind === "slot"
                ? `Search ${baseOptions.length} options by code or title…`
                : `Search all ${baseOptions.length} catalog courses by code or title…`
            }
            aria-label="Search courses"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery("")} aria-label="Clear search">
              <CloseIcon size={13} />
            </button>
          )}
        </div>

        <div className="picker-count" aria-live="polite">
          {truncated ? (
            <>
              Showing the first {filtered.length} of {baseOptions.length} courses — type to narrow the list.
            </>
          ) : (
            <>
              {filtered.length} of {baseOptions.length} course{baseOptions.length === 1 ? "" : "s"}
              {target.kind === "slot" ? " allowed for this requirement" : ""} ·{" "}
              {target.kind === "bank" ? "click a row to add it to the class bank" : "click a row to place it"}
            </>
          )}
        </div>

        <div className="picker-list" ref={listRef}>
          {rows.length === 0 && (
            <p className="picker-empty">
              No courses match “{query.trim()}”. Try another code, subject or title.
            </p>
          )}
          {rows.map((row) => {
            const creditText = row.credits === null ? "cr —" : `${row.credits} cr`;
            const shownTags = row.tags.slice(0, 3);
            return (
              <button
                key={row.code}
                type="button"
                className={`picker-row ${row.disabled ? "is-disabled" : ""} ${row.isCurrent ? "is-current" : ""}`}
                disabled={row.disabled}
                onClick={() => onSelect(row.code)}
                data-code={row.code}
                aria-label={`${row.code}, ${row.title}, ${creditText}${row.disabled ? ", unavailable" : ""}`}
              >
                <span className="picker-code">{row.code}</span>
                <span className="picker-main">
                  <span className="picker-title">{row.title}</span>
                  <span className="picker-meta">
                    {creditText} · {row.offered}
                  </span>
                  <span className="picker-tags">
                    {row.isCurrent && <span className="tag tag-current">Current choice</span>}
                    {row.taken && <span className="tag tag-muted">Already completed</span>}
                    {row.inBank && <span className="tag tag-muted">Already in bank</span>}
                    {row.placedElsewhere.length > 0 && (
                      <span className="tag tag-muted">
                        Already in plan · {termLabel(row.placedElsewhere[0].term)}
                      </span>
                    )}
                    {shownTags.map((t) => (
                      <span className="tag tag-good" key={t} title="This course also counts toward this requirement">
                        + {t}
                      </span>
                    ))}
                    {row.chips.map((chip, idx) => (
                      <span className="tag tag-warn" key={`${chip.text}-${idx}`} title={chip.detail}>
                        {chip.text}
                      </span>
                    ))}
                    {row.leavesUnmet.slice(0, 2).map((r) => (
                      <span
                        className="tag tag-warn"
                        key={r.def.id}
                        title="Picking this course would leave another requirement unmet"
                      >
                        Leaves unmet: {SECTION_META[r.def.section].label} · {r.def.label}
                      </span>
                    ))}
                    {row.leavesUnmet.length > 2 && (
                      <span className="tag tag-warn" title={row.leavesUnmet.map((r) => r.def.label).join(", ")}>
                        +{row.leavesUnmet.length - 2} more unmet
                      </span>
                    )}
                  </span>
                </span>
                <span className="picker-cta">
                  {row.isCurrent ? "Keep" : row.inBank ? "In bank" : target.kind === "bank" ? "Add" : "Choose"}
                </span>
              </button>
            );
          })}
        </div>

        <footer className="picker-foot">
          <span>
            <span className="tag tag-muted">Greyed out</span> = already completed, already in your plan
            {target.kind === "bank" ? ", or already in the bank" : ""}.
          </span>
          <span>
            <span className="tag tag-warn">Warn</span> = choosing it would create an issue or leave a requirement
            unmet.
          </span>
        </footer>
      </div>
    </div>
  );
}
