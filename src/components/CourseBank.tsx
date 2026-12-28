import { useMemo, useState } from "react";
import type { DragEvent } from "react";
import { bankSuggestions } from "../lib/bank";
import type { AutoPlaceResult, BankSuggestion } from "../lib/bank";
import { courseInfo, courseRequirementTags, creditsOf } from "../lib/curriculum";
import { termLabel } from "../lib/terms";
import type { DragPayload, PickerTarget, PlanState } from "../lib/types";
import type { PlanEvaluation } from "../lib/validate";
import { CheckIcon, CloseIcon, GripIcon, PlusIcon, SearchIcon } from "./icons";

interface CourseBankProps {
  state: PlanState;
  evaluation: PlanEvaluation;
  dragging: DragPayload | null;
  autoResult: AutoPlaceResult | null;
  onDragStart: (event: DragEvent<HTMLDivElement>, payload: DragPayload) => void;
  onDragEnd: () => void;
  onOpenPicker: (target: PickerTarget) => void;
  onAddToBank: (code: string) => void;
  onRemoveFromBank: (code: string) => void;
  onMoveToBank: (payload: { kind: "slot" | "extra"; id: string }) => void;
  onAutoPlace: (codes: string[]) => void;
  onDismissAutoResult: () => void;
}

const SUGGESTION_PREVIEW = 18;

function creditsTextFor(code: string): string {
  const info = courseInfo(code);
  return info.credits === null ? "cr ?" : `${creditsOf(code)} cr`;
}

export function CourseBank({
  state,
  evaluation,
  dragging,
  autoResult,
  onDragStart,
  onDragEnd,
  onOpenPicker,
  onAddToBank,
  onRemoveFromBank,
  onMoveToBank,
  onAutoPlace,
  onDismissAutoResult,
}: CourseBankProps) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [bankDragOver, setBankDragOver] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);

  const suggestions = useMemo(
    () => bankSuggestions(state, evaluation.placed),
    [state, evaluation.placed],
  );
  const shownSuggestions = showAllSuggestions ? suggestions : suggestions.slice(0, SUGGESTION_PREVIEW);

  const selected = state.bank.filter((code) => !excluded.has(code));
  const allSelected = state.bank.length > 0 && selected.length === state.bank.length;

  const setSelected = (code: string, checked: boolean) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleAll = () => {
    setExcluded(allSelected ? new Set(state.bank) : new Set());
  };

  const canDropFromPlan = dragging?.kind === "slot" || dragging?.kind === "extra";

  const bankDropProps = {
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (!canDropFromPlan) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (!bankDragOver) setBankDragOver(true);
    },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setBankDragOver(false);
    },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      if (!canDropFromPlan || !dragging) return;
      e.preventDefault();
      setBankDragOver(false);
      if (dragging.kind === "slot" || dragging.kind === "extra") {
        onMoveToBank({ kind: dragging.kind, id: dragging.id });
      }
      onDragEnd();
    },
  };

  const renderBankCard = (code: string) => {
    const info = courseInfo(code);
    const creditsText = creditsTextFor(code);
    const tags = courseRequirementTags(code);
    const isSelected = !excluded.has(code);
    return (
      <div
        key={code}
        className={`bank-class-card ${isSelected ? "is-selected" : ""}`}
        draggable
        onDragStart={(e) => onDragStart(e, { kind: "bank", code })}
        onDragEnd={onDragEnd}
        title={`${code} — ${info.title}\n${creditsText} · ${info.offered}\nDrag into a future term to place it.`}
      >
        <label
          className="bank-select"
          title="Include this class in auto-placement"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={isSelected}
            onChange={(e) => setSelected(code, e.target.checked)}
            aria-label={`Select ${code} for auto-placement`}
          />
          <span className="check-box" aria-hidden="true" />
        </label>
        <span className="bank-grip" aria-hidden="true">
          <GripIcon size={14} />
        </span>
        <div className="bank-class-main">
          <div className="bank-class-head">
            <span className="course-code">{code}</span>
            <span className="credit-badge">{creditsText}</span>
          </div>
          <div className="course-title">{info.title}</div>
          <div className="bank-class-meta">
            <span>{info.offered}</span>
            {tags.length > 0 && <span className="bank-fill-tag">Fills {tags[0]}</span>}
          </div>
        </div>
        <button
          type="button"
          className="bank-remove"
          onClick={() => onRemoveFromBank(code)}
          title={`Remove ${code} from the bank`}
          aria-label={`Remove ${code} from the bank`}
        >
          <CloseIcon size={13} />
        </button>
      </div>
    );
  };

  const renderSuggestion = (s: BankSuggestion) => {
    const info = courseInfo(s.code);
    const creditsText = creditsTextFor(s.code);
    return (
      <div
        key={s.code}
        className={`bank-suggestion section-${s.section}`}
        draggable
        onDragStart={(e) => onDragStart(e, { kind: "bank", code: s.code })}
        onDragEnd={onDragEnd}
        title={`${s.code} — ${info.title}\n${creditsText} · ${info.offered}\nDrag into a future term, or press + to add it to the bank.`}
      >
        <span className="bank-grip" aria-hidden="true">
          <GripIcon size={13} />
        </span>
        <div className="bank-class-main">
          <div className="bank-class-head">
            <span className="course-code">{s.code}</span>
            <span className="credit-badge">{creditsText}</span>
          </div>
          <div className="course-title">{info.title}</div>
          <div className="bank-class-meta">
            <span>{info.offered}</span>
            <span className="bank-fill-tag">{s.slotLabels[0]}</span>
          </div>
        </div>
        <button
          type="button"
          className="bank-add-btn"
          onClick={() => onAddToBank(s.code)}
          title={`Add ${s.code} to the bank`}
          aria-label={`Add ${s.code} to the bank`}
        >
          <PlusIcon size={13} />
        </button>
      </div>
    );
  };

  return (
    <section className="card bank-panel" aria-labelledby="bank-heading">
      <div className="bank-head">
        <div>
          <h2 id="bank-heading">Future class bank</h2>
          <p className="card-sub">
            Drag a class into a future term to place it, or drag a planned card down here to unschedule it. Check
            classes and press <strong>Auto-place selected</strong> to schedule them with prerequisites, offering terms,
            your credit cap, target term and summer setting in mind.
          </p>
        </div>
        <div className="bank-actions">
          <button type="button" className="btn btn-ghost" onClick={() => onOpenPicker({ kind: "bank" })}>
            <SearchIcon size={15} />
            <span className="btn-label">Add class</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onAutoPlace(selected)}
            disabled={selected.length === 0}
          >
            <CheckIcon size={15} />
            <span className="btn-label">
              Auto-place selected{selected.length > 0 ? ` (${selected.length})` : ""}
            </span>
          </button>
        </div>
      </div>

      {autoResult && (
        <div
          className={`bank-result ${autoResult.skipped.length > 0 ? "has-skip" : "is-ok"}`}
          role="status"
          aria-live="polite"
        >
          <div className="bank-result-main">
            {autoResult.placements.length > 0 ? (
              <>
                <strong>
                  Auto-placed {autoResult.placements.length} class
                  {autoResult.placements.length === 1 ? "" : "es"}.
                </strong>
                <span className="bank-result-chips">
                  {autoResult.placements.map((p) => (
                    <span className="bank-result-chip" key={p.code}>
                      {p.code} → {termLabel(p.term)}
                      {p.slotLabel ? ` · ${p.slotLabel}` : " · Additional course"}
                    </span>
                  ))}
                </span>
              </>
            ) : (
              <strong>No selected classes could be placed.</strong>
            )}
            {autoResult.skipped.length > 0 && (
              <ul className="bank-skip-list">
                {autoResult.skipped.map((s) => (
                  <li key={s.code}>
                    <span className="mini-code">{s.code}</span> {s.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            className="icon-btn bank-result-close"
            onClick={onDismissAutoResult}
            aria-label="Dismiss auto-place result"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      <div
        className={`bank-drop ${bankDragOver ? "is-over" : ""} ${state.bank.length === 0 ? "is-empty" : ""}`}
        {...bankDropProps}
      >
        <div className="bank-drop-head">
          <span className="bank-section-label">
            In the bank <span className="bank-count">{state.bank.length}</span>
          </span>
          {state.bank.length > 0 && (
            <label className="bank-select-all">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} />
              <span className="check-box" aria-hidden="true" />
              <span>Select all</span>
            </label>
          )}
        </div>
        {state.bank.length === 0 ? (
          <p className="bank-empty">
            The bank is empty. Drag a planned course here to take it out of a term, or use{" "}
            <strong>Add class</strong>.
          </p>
        ) : (
          <div className="bank-list">{state.bank.map(renderBankCard)}</div>
        )}
        <p className="bank-drop-hint">
          {canDropFromPlan ? "Drop here to move this class into the bank" : "Drop zone for planned courses"}
        </p>
      </div>

      {suggestions.length > 0 && (
        <div className="bank-suggestions">
          <div className="bank-drop-head">
            <span className="bank-section-label">
              Available for open boxes <span className="bank-count">{suggestions.length}</span>
            </span>
            <span className="bank-suggest-hint">Drag into a term, or press + to add to the bank</span>
          </div>
          <div className="bank-suggestion-list">{shownSuggestions.map(renderSuggestion)}</div>
          {suggestions.length > SUGGESTION_PREVIEW && (
            <button
              type="button"
              className="btn btn-small btn-ghost bank-more"
              onClick={() => setShowAllSuggestions((v) => !v)}
            >
              {showAllSuggestions ? "Show fewer" : `Show all ${suggestions.length}`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
