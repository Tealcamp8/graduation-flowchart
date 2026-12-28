import { useEffect, useMemo, useState } from "react";
import type { DragEvent } from "react";
import { bankSuggestions, requirementLabelsFor } from "../lib/bank";
import type { AutoPlaceResult, BankSuggestion } from "../lib/bank";
import { courseInfo, creditsOf } from "../lib/curriculum";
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
  onSmartFill: (codes: string[]) => void;
  onDismissAutoResult: () => void;
}

const SUGGESTION_PREVIEW = 14;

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
  onSmartFill,
  onDismissAutoResult,
}: CourseBankProps) {
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [bankDragOver, setBankDragOver] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // A board card drag should reveal the drop zone if the dock was collapsed.
  useEffect(() => {
    if (collapsed && (dragging?.kind === "slot" || dragging?.kind === "extra")) setCollapsed(false);
  }, [collapsed, dragging]);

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
    const reqLabels = requirementLabelsFor(state, code);
    const isSelected = !excluded.has(code);
    return (
      <div
        key={code}
        className={`bank-class-card ${isSelected ? "is-selected" : ""}`}
        draggable
        data-req={reqLabels.join(", ")}
        onDragStart={(e) => onDragStart(e, { kind: "bank", code })}
        onDragEnd={onDragEnd}
        title={`${code} — ${info.title}\n${creditsText} · ${info.offered}\n${
          reqLabels.length > 0 ? `Requirement: ${reqLabels.join(", ")}` : "Additional course"
        }\nDrag into a future term to place it.`}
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
          </div>
          <span
            className={`bank-req-tag ${reqLabels.length === 0 ? "is-extra" : ""}`}
            title={reqLabels.length > 0 ? `Requirement: ${reqLabels.join(", ")}` : "No open requirement box accepts this course yet"}
          >
            {reqLabels.length > 0
              ? `Requirement: ${reqLabels[0]}${reqLabels.length > 1 ? ` +${reqLabels.length - 1}` : ""}`
              : "Additional course"}
          </span>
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
        data-req={s.slotLabels.join(", ")}
        onDragStart={(e) => onDragStart(e, { kind: "bank", code: s.code })}
        onDragEnd={onDragEnd}
        title={`${s.code} — ${info.title}\n${creditsText} · ${info.offered}\nRequirement: ${s.slotLabels.join(", ")}\nDrag into a future term, or press + to add it to the bank.`}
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
          </div>
          <span className="bank-req-tag" title={`Requirement: ${s.slotLabels.join(", ")}`}>
            Requirement: {s.slotLabels[0]}
            {s.slotLabels.length > 1 ? ` +${s.slotLabels.length - 1}` : ""}
          </span>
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

  const slotFills = autoResult?.placements.filter((p) => p.kind === "slot").length ?? 0;
  const unfilledCount = autoResult?.unfilledRequirements?.length ?? 0;
  const hasProblems =
    Boolean(autoResult?.skipped.length) || unfilledCount > 0;

  return (
    <section
      className={`card bank-panel bank-dock ${collapsed ? "is-collapsed" : ""}`}
      aria-labelledby="bank-heading"
    >
      <div className="bank-head">
        <div className="bank-head-text">
          <h2 id="bank-heading">
            Future class bank <span className="bank-count">{state.bank.length}</span>
          </h2>
          <p className="card-sub">
            Docked at the bottom for easy dragging. Drag classes into terms, drag planned cards here to remove them,
            or smart-fill open boxes using your credit limit and summer setting.
          </p>
        </div>
        <div className="bank-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onOpenPicker({ kind: "bank" })}
            aria-label="Add class to the bank"
            title="Search the catalog and add a class to the bank"
          >
            <SearchIcon size={15} />
            <span className="btn-label">Add class</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onAutoPlace(selected)}
            disabled={selected.length === 0}
            aria-label="Auto-place selected bank classes"
            title="Place checked bank classes by prerequisites, offerings, credit cap, target and summer setting"
          >
            <GripIcon size={15} />
            <span className="btn-label">
              Auto-place selected{selected.length > 0 ? ` (${selected.length})` : ""}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSmartFill(selected)}
            disabled={evaluation.openBoxes === 0}
            aria-label="Smart fill open requirement boxes"
            title="Pick and place classes for every open requirement box using your credit limit, target term and summer setting"
          >
            <CheckIcon size={15} />
            <span className="btn-label">
              Smart fill{evaluation.openBoxes > 0 ? ` (${evaluation.openBoxes})` : ""}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost bank-collapse-btn"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            title={collapsed ? "Show the class bank" : "Hide the class bank to see more of the board"}
          >
            {collapsed ? "Show" : "Hide"}
          </button>
        </div>
      </div>

      {autoResult && (
        <div
          className={`bank-result ${hasProblems ? "has-skip" : "is-ok"}`}
          role="status"
          aria-live="polite"
        >
          <div className="bank-result-main">
            {autoResult.placements.length > 0 ? (
              <>
                <strong>
                  {autoResult.mode === "smart"
                    ? `Smart fill placed ${autoResult.placements.length} class${
                        autoResult.placements.length === 1 ? "" : "es"
                      }${slotFills > 0 ? ` (${slotFills} requirement box${slotFills === 1 ? "" : "es"})` : ""}.`
                    : `Auto-placed ${autoResult.placements.length} class${
                        autoResult.placements.length === 1 ? "" : "es"
                      }.`}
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
              <strong>
                {autoResult.mode === "smart"
                  ? "Smart fill could not place any classes."
                  : "No selected classes could be placed."}
              </strong>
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
            {unfilledCount > 0 && (
              <ul className="bank-skip-list">
                {autoResult.unfilledRequirements!.map((gap, index) => (
                  <li key={`${gap.slotLabel}-${index}`}>
                    <span className="mini-code">{gap.slotLabel}</span> {gap.reason}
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

      <div className={`bank-dock-body ${suggestions.length === 0 ? "no-suggestions" : ""}`}>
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
              Empty. Drag a planned course here to bank it, or use <strong>Add class</strong>.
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
                Open requirement choices <span className="bank-count">{suggestions.length}</span>
              </span>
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
            <div className="bank-suggestion-list">{shownSuggestions.map(renderSuggestion)}</div>
          </div>
        )}
      </div>
    </section>
  );
}
