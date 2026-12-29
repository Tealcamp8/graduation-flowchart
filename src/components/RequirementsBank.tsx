import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, DragEvent, PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { availabilityCompactText, availabilitySummaryText } from "../lib/availability";
import type { AutoPlaceResult } from "../lib/bank";
import { SECTION_META, courseInfo, creditsOf } from "../lib/curriculum";
import { buildRequirementBank } from "../lib/requirementBank";
import type { RequirementBankCard } from "../lib/requirementBank";
import { termLabel } from "../lib/terms";
import type { DragPayload, PickerTarget, PlanState } from "../lib/types";
import type { PlanEvaluation } from "../lib/validate";
import { CheckIcon, CloseIcon, GripIcon, SearchIcon } from "./icons";

export type BankMode = "side" | "bottom" | "popout";

interface RequirementsBankProps {
  state: PlanState;
  evaluation: PlanEvaluation;
  dragging: DragPayload | null;
  autoResult: AutoPlaceResult | null;
  mode: BankMode;
  popupRoot: HTMLElement | null;
  onModeChange: (mode: BankMode) => void;
  onDragStart: (event: DragEvent<HTMLElement>, payload: DragPayload) => void;
  onDragEnd: () => void;
  onOpenPicker: (target: PickerTarget) => void;
  onRemoveFromBank: (code: string) => void;
  onMoveToBank: (payload: { kind: "slot" | "extra"; id: string }) => void;
  onAutoPlace: (codes: string[]) => void;
  onSmartFill: (codes: string[], requirementIds?: string[]) => void;
  onDismissAutoResult: () => void;
}

type BankTab = "requirements" | "saved";
const OPTION_PREVIEW = 3;
const MIN_BANK_WIDTH = 280;
const MAX_BANK_WIDTH = 720;
const DEFAULT_BANK_WIDTH = 390;
const MIN_BOTTOM_HEIGHT = 160;
const MAX_BOTTOM_HEIGHT = 600;
const DEFAULT_BOTTOM_HEIGHT = 300;
const MIN_POPOUT_WIDTH = 300;
const DEFAULT_POPOUT_WIDTH = 560;
const MIN_POPOUT_HEIGHT = 260;
const DEFAULT_POPOUT_HEIGHT = 600;

function clampBankWidth(value: number): number {
  const viewportMax =
    typeof window === "undefined" ? MAX_BANK_WIDTH : window.innerWidth - 320;
  const max = Math.min(MAX_BANK_WIDTH, Math.max(MIN_BANK_WIDTH, viewportMax));
  return Math.round(Math.min(max, Math.max(MIN_BANK_WIDTH, value)));
}

function clampBottomHeight(value: number): number {
  const viewportMax = typeof window === "undefined" ? MAX_BOTTOM_HEIGHT : window.innerHeight - 220;
  const max = Math.min(MAX_BOTTOM_HEIGHT, Math.max(MIN_BOTTOM_HEIGHT, viewportMax));
  return Math.round(Math.min(max, Math.max(MIN_BOTTOM_HEIGHT, value)));
}

function clampPopoutWidth(value: number, maxWidth?: number): number {
  const viewportMax =
    typeof window === "undefined" ? 1000 : Math.min(1000, window.innerWidth - 24);
  const max = Math.max(MIN_POPOUT_WIDTH, Math.min(viewportMax, maxWidth ?? viewportMax));
  return Math.round(Math.min(max, Math.max(MIN_POPOUT_WIDTH, value)));
}

function clampPopoutHeight(value: number, maxHeight?: number): number {
  const viewportMax =
    typeof window === "undefined" ? 900 : Math.min(900, window.innerHeight - 24);
  const max = Math.max(MIN_POPOUT_HEIGHT, Math.min(viewportMax, maxHeight ?? viewportMax));
  return Math.round(Math.min(max, Math.max(MIN_POPOUT_HEIGHT, value)));
}

function initialPopoutPos(): { x: number; y: number } {
  if (typeof window === "undefined") return { x: 24, y: 84 };
  const width = clampPopoutWidth(DEFAULT_POPOUT_WIDTH);
  return {
    x: Math.max(12, window.innerWidth - width - 24),
    y: Math.min(84, Math.max(12, window.innerHeight - 120)),
  };
}

function creditsTextFor(code: string): string {
  const info = courseInfo(code);
  return info.credits === null ? "cr ?" : `${creditsOf(code)} cr`;
}

function ScheduleBuilderNote({ code }: { code: string }) {
  const text = availabilityCompactText(code);
  if (!text) return null;
  return (
    <span className="sb-note" title={availabilitySummaryText(code) ?? undefined}>
      {text}
    </span>
  );
}

export function RequirementsBank({
  state,
  evaluation,
  dragging,
  autoResult,
  mode,
  popupRoot,
  onModeChange,
  onDragStart,
  onDragEnd,
  onOpenPicker,
  onRemoveFromBank,
  onMoveToBank,
  onAutoPlace,
  onSmartFill,
  onDismissAutoResult,
}: RequirementsBankProps) {
  const [tab, setTab] = useState<BankTab>("requirements");
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [showMore, setShowMore] = useState<Set<string>>(new Set());
  const [bankDragOver, setBankDragOver] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [bankWidth, setBankWidth] = useState(() => clampBankWidth(DEFAULT_BANK_WIDTH));
  const [bankHeight, setBankHeight] = useState(() => clampBottomHeight(DEFAULT_BOTTOM_HEIGHT));
  const [popoutSize, setPopoutSize] = useState(() => ({
    width: clampPopoutWidth(DEFAULT_POPOUT_WIDTH),
    height: clampPopoutHeight(DEFAULT_POPOUT_HEIGHT),
  }));
  const [popoutPos, setPopoutPos] = useState(initialPopoutPos);
  const [resizing, setResizing] = useState(false);
  const [movingPopout, setMovingPopout] = useState(false);
  const inSeparateWindow = mode === "popout" && Boolean(popupRoot);

  // Keep the floating window inside the viewport when switching to popout mode.
  useEffect(() => {
    if (mode !== "popout" || inSeparateWindow) return;
    setPopoutSize((prev) => ({
      width: clampPopoutWidth(prev.width),
      height: clampPopoutHeight(prev.height),
    }));
    setPopoutPos((prev) => ({
      x: Math.max(8, Math.min(prev.x, Math.max(8, window.innerWidth - 120))),
      y: Math.max(8, Math.min(prev.y, Math.max(8, window.innerHeight - 48))),
    }));
  }, [mode]);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = bankWidth;
    const startHeight = bankHeight;
    const startPopout = { ...popoutSize };
    const startPos = { ...popoutPos };
    const cursor = mode === "side" ? "col-resize" : mode === "bottom" ? "row-resize" : "nwse-resize";
    setResizing(true);
    const onMove = (ev: globalThis.PointerEvent) => {
      if (mode === "side") {
        setBankWidth(clampBankWidth(startWidth + ev.clientX - startX));
      } else if (mode === "bottom") {
        setBankHeight(clampBottomHeight(startHeight + (startY - ev.clientY)));
      } else {
        const maxWidth = Math.max(MIN_POPOUT_WIDTH, window.innerWidth - startPos.x - 8);
        const maxHeight = Math.max(MIN_POPOUT_HEIGHT, window.innerHeight - startPos.y - 8);
        setPopoutSize({
          width: clampPopoutWidth(startPopout.width + ev.clientX - startX, maxWidth),
          height: clampPopoutHeight(startPopout.height + ev.clientY - startY, maxHeight),
        });
      }
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = cursor;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startPopoutDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (mode !== "popout" || event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, label, [role='tab'], [draggable='true']")) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startPos = { ...popoutPos };
    const width = popoutSize.width;
    setMovingPopout(true);
    const onMove = (ev: globalThis.PointerEvent) => {
      const maxX = Math.max(8, window.innerWidth - width - 8);
      const maxY = Math.max(8, window.innerHeight - 48);
      setPopoutPos({
        x: Math.round(Math.min(maxX, Math.max(8, startPos.x + ev.clientX - startX))),
        y: Math.round(Math.min(maxY, Math.max(8, startPos.y + ev.clientY - startY))),
      });
    };
    const onUp = () => {
      setMovingPopout(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
    document.body.style.userSelect = "none";
    document.body.style.cursor = "move";
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const resizePopoutBy = (deltaWidth: number, deltaHeight: number) => {
    setPopoutSize((prev) => {
      const maxWidth = Math.max(MIN_POPOUT_WIDTH, window.innerWidth - popoutPos.x - 8);
      const maxHeight = Math.max(MIN_POPOUT_HEIGHT, window.innerHeight - popoutPos.y - 8);
      return {
        width: clampPopoutWidth(prev.width + deltaWidth, maxWidth),
        height: clampPopoutHeight(prev.height + deltaHeight, maxHeight),
      };
    });
  };

  const modeClass = mode === "bottom" ? "bank-bottom" : mode === "popout" ? "bank-popout" : "";
  const sectionClasses = [
    "card",
    "bank-panel",
    "bank-sidebar",
    modeClass,
    inSeparateWindow ? "bank-window" : "",
    "requirements-bank",
    collapsed ? "is-collapsed" : "",
    bankDragOver ? "is-drop-over" : "",
    resizing ? "is-resizing" : "",
    movingPopout ? "is-moving" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const sectionStyle: CSSProperties | undefined = inSeparateWindow
    ? undefined
    : mode === "bottom"
      ? ({ "--bank-height": `${collapsed ? 48 : bankHeight}px` } as CSSProperties)
      : mode === "popout"
        ? ({
            left: `${popoutPos.x}px`,
            top: `${popoutPos.y}px`,
            "--bank-width": `${popoutSize.width}px`,
            "--bank-height": `${popoutSize.height}px`,
          } as CSSProperties)
        : ({ "--bank-width": `${collapsed ? 64 : bankWidth}px` } as CSSProperties);

  // A board card drag should reveal the drop zone if the dock was collapsed.
  useEffect(() => {
    if (collapsed && (dragging?.kind === "slot" || dragging?.kind === "extra")) setCollapsed(false);
  }, [collapsed, dragging]);

  const cards = useMemo(() => buildRequirementBank(state, evaluation), [state, evaluation]);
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

  const toggleMore = (requirementId: string) => {
    setShowMore((prev) => {
      const next = new Set(prev);
      if (next.has(requirementId)) next.delete(requirementId);
      else next.add(requirementId);
      return next;
    });
  };

  const canDropFromPlan = dragging?.kind === "slot" || dragging?.kind === "extra";
  const bankDropProps = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!canDropFromPlan) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (!bankDragOver) setBankDragOver(true);
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setBankDragOver(false);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      if (!canDropFromPlan || !dragging) return;
      e.preventDefault();
      setBankDragOver(false);
      if (dragging.kind === "slot" || dragging.kind === "extra") {
        onMoveToBank({ kind: dragging.kind, id: dragging.id });
        setTab("saved");
      }
      onDragEnd();
    },
  };

  const renderSavedCard = (code: string) => {
    const info = courseInfo(code);
    const creditsText = creditsTextFor(code);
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
          title="Include this saved class in auto-placement"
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
            <ScheduleBuilderNote code={code} />
          </div>
        </div>
        <button
          type="button"
          className="bank-remove"
          onClick={() => onRemoveFromBank(code)}
          title={`Remove ${code} from saved courses`}
          aria-label={`Remove ${code} from saved courses`}
        >
          <CloseIcon size={13} />
        </button>
      </div>
    );
  };

  const renderRequirementCard = (card: RequirementBankCard) => {
    const expanded = showMore.has(card.requirementId);
    const shown = expanded ? card.options : card.options.slice(0, OPTION_PREVIEW);
    const openSlot = card.openSlots[0];
    return (
      <article
        key={card.requirementId}
        className={`req-bank-card section-${card.section} ${card.satisfied ? "is-satisfied" : ""}`}
        data-requirement={card.requirementId}
      >
        <header
          className="req-bank-head"
          draggable
          onDragStart={(e) =>
            onDragStart(e, {
              kind: "requirement",
              requirementId: card.requirementId,
              requirementLabel: card.label,
              preferredSlotId: openSlot?.id,
            })
          }
          onDragEnd={onDragEnd}
          title={`Drag ${card.label} into a future term to place an empty box`}
        >
          <div className="req-bank-title">
            <span className={`req-bank-kicker section-text-${card.section}`}>
              <span className={`chip-dot section-bg-${card.section}`} />
              {SECTION_META[card.section].label}
            </span>
            <h3>{card.label}</h3>
          </div>
          <span className="req-bank-status">{card.statusText}</span>
          <span className="req-bank-grip" aria-hidden="true">
            <GripIcon size={13} />
          </span>
        </header>

        <p className="req-bank-need" title={card.description}>
          {card.openSlots.length > 0
            ? `${card.openSlots.length} open box${card.openSlots.length === 1 ? "" : "es"}${
                openSlot ? ` · ${termLabel(openSlot.term)}` : ""
              } · drag this card to add a box`
            : "No open box · drag this card into a term"}
        </p>

        <div className="req-bank-options">
          {shown.map((option) => (
            <div
              key={option.code}
              className="req-bank-course"
              draggable
              data-code={option.code}
              data-requirement={card.requirementId}
              onDragStart={(e) =>
                onDragStart(e, {
                  kind: "bank",
                  code: option.code,
                  requirementId: card.requirementId,
                  preferredSlotId: openSlot?.id,
                  requirementLabel: card.label,
                })
              }
              onDragEnd={onDragEnd}
              title={`${option.code} — ${option.title}\n${option.credits === null ? "cr ?" : `${option.credits} cr`} · ${
                option.offered
              }\nRequirement: ${card.label}${
                option.otherLabels.length > 0 ? `\nAlso counts for: ${option.otherLabels.join(", ")}` : ""
              }\nDrag into a future term to place it.`}
            >
              <span className="bank-grip" aria-hidden="true">
                <GripIcon size={13} />
              </span>
              <span className="req-bank-course-main">
                <span className="course-code">{option.code}</span>
                <span className="req-bank-course-meta">
                  {creditsTextFor(option.code)} · {option.offered}
                </span>
                <ScheduleBuilderNote code={option.code} />
              </span>
              {option.requiredPrereq && (
                <span
                  className="req-bank-priority"
                  title={`Prerequisite for a required course${option.requirementCount > 1 ? ` · fulfills ${option.requirementCount} requirements` : ""}`}
                >
                  Prereq
                </span>
              )}
              {option.otherLabels.length > 0 && (
                <span className="req-bank-also" title={`Also counts for: ${option.otherLabels.join(", ")}`}>
                  +{option.otherLabels.length}
                </span>
              )}
            </div>
          ))}
          {card.options.length === 0 && (
            <p className="bank-empty">No unused classes from this requirement's list are left.</p>
          )}
        </div>

        <footer className="req-bank-actions">
          {card.options.length > OPTION_PREVIEW && (
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => toggleMore(card.requirementId)}
            >
              {expanded ? "Show fewer" : `More (${card.options.length})`}
            </button>
          )}
          <span className="req-bank-spacer" />
          {openSlot && (
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => onOpenPicker({ kind: "slot", slotId: openSlot.id })}
              title={`Choose a course for ${openSlot.boxLabel}`}
            >
              Choose
            </button>
          )}
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => onSmartFill([], [card.requirementId])}
            title={`Smart fill ${card.label} using credits, terms, prerequisites and summer setting`}
          >
            Smart fill
          </button>
        </footer>
      </article>
    );
  };

  const slotFills = autoResult?.placements.filter((p) => p.kind === "slot").length ?? 0;
  const unfilledCount = autoResult?.unfilledRequirements?.length ?? 0;
  const hasProblems = Boolean(autoResult?.skipped.length) || unfilledCount > 0;
  const canSmartFill = evaluation.openBoxes > 0 || evaluation.unmet.length > 0;

  const bank = (
    <section
      className={sectionClasses}
      aria-labelledby="bank-heading"
      style={sectionStyle}
      {...(canDropFromPlan ? bankDropProps : {})}
    >
      {!collapsed && !inSeparateWindow && (
        <div
          className={`bank-resize-handle mode-${mode} ${resizing ? "is-resizing" : ""}`}
          role="separator"
          aria-orientation={mode === "bottom" ? "horizontal" : "vertical"}
          aria-label={
            mode === "bottom"
              ? "Resize requirements bank height"
              : mode === "popout"
                ? "Resize requirements bank window"
                : "Resize requirements bank width"
          }
          aria-valuemin={mode === "bottom" ? MIN_BOTTOM_HEIGHT : mode === "popout" ? MIN_POPOUT_WIDTH : MIN_BANK_WIDTH}
          aria-valuemax={mode === "bottom" ? MAX_BOTTOM_HEIGHT : mode === "popout" ? 1000 : MAX_BANK_WIDTH}
          aria-valuenow={
            mode === "bottom"
              ? Math.round(bankHeight)
              : mode === "popout"
                ? Math.round(popoutSize.width)
                : Math.round(bankWidth)
          }
          tabIndex={0}
          onPointerDown={startResize}
          onKeyDown={(e) => {
            if (mode === "side") {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setBankWidth((w) => clampBankWidth(w - 24));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setBankWidth((w) => clampBankWidth(w + 24));
              }
            } else if (mode === "bottom") {
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setBankHeight((h) => clampBottomHeight(h + 24));
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setBankHeight((h) => clampBottomHeight(h - 24));
              }
            } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              resizePopoutBy(e.key === "ArrowRight" ? 24 : -24, 0);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              resizePopoutBy(0, e.key === "ArrowDown" ? 24 : -24);
            }
          }}
          title={
            mode === "bottom"
              ? "Drag to make the requirements bank taller or shorter"
              : mode === "popout"
                ? "Drag to resize the requirements bank window"
                : "Drag to make the requirements bank wider or narrower"
          }
        />
      )}
      <div className="bank-head" onPointerDown={mode === "popout" && !inSeparateWindow ? startPopoutDrag : undefined}>
        <div className="bank-head-text">
          <h2 id="bank-heading">
            Requirements bank <span className="bank-count">{cards.length}</span>
          </h2>
          <p className="card-sub">
            Open requirements, grouped with the courses that can fill them. Drag a requirement card into a
            term to place an empty box, drag a course chip into a term that lights up as offered and under
            your credit limit, or smart-fill from a requirement card. Drop planned cards here to save them
            for later.
          </p>
          {mode === "popout" && (
            <p className="bank-popout-hint">
              {inSeparateWindow
                ? "Separate window: move or resize it with the window controls. Browsers block drag-and-drop between windows, so use Choose, Smart fill or Auto-place here. Close the window to dock the bank again."
                : "Drag this header to move the window. Drag the bottom-right corner to resize."}
            </p>
          )}
        </div>
        <div className="bank-actions">
          <div className="bank-mode-toggle" role="group" aria-label="Requirements bank layout">
            {([
              { value: "side", label: "Side", title: "Dock the requirements bank on the left side" },
              { value: "bottom", label: "Bottom", title: "Dock the requirements bank at the bottom" },
              { value: "popout", label: "Popout", title: "Open the requirements bank in a separate window" },
            ] as { value: BankMode; label: string; title: string }[]).map((option) => (
              <button
                key={option.value}
                type="button"
                className={`bank-mode-btn ${mode === option.value ? "is-active" : ""}`}
                aria-pressed={mode === option.value}
                onClick={() => onModeChange(option.value)}
                title={option.title}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => onOpenPicker({ kind: "bank" })}
            aria-label="Add a saved class"
            title="Search the catalog and add a class to Saved courses"
          >
            <SearchIcon size={15} />
            <span className="btn-label">Add class</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSmartFill(selected)}
            disabled={!canSmartFill}
            aria-label="Smart fill open requirements"
            title="Pick and place classes for every open requirement using your credit limit, target term and summer setting"
          >
            <CheckIcon size={15} />
            <span className="btn-label">
              Smart fill{cards.length > 0 ? ` (${cards.length})` : ""}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost bank-collapse-btn"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            title={collapsed ? "Show the requirements bank" : "Hide the requirements bank to see more of the board"}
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
            aria-label="Dismiss smart fill result"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      <div className="bank-tabs" role="tablist" aria-label="Requirements bank views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "requirements"}
          className={`bank-tab ${tab === "requirements" ? "is-active" : ""}`}
          onClick={() => setTab("requirements")}
        >
          Open requirements <span className="bank-count">{cards.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "saved"}
          className={`bank-tab ${tab === "saved" ? "is-active" : ""}`}
          onClick={() => setTab("saved")}
        >
          Saved courses <span className="bank-count">{state.bank.length}</span>
        </button>
      </div>

      {tab === "requirements" ? (
        <div className="req-bank-body">
          {cards.length === 0 ? (
            <p className="bank-empty req-bank-empty">
              All requirements are met. Use <strong>Saved courses</strong> for extra classes or open
              <strong> Sample plans</strong> to look at a reference schedule.
            </p>
          ) : (
            <div className="req-bank-list">{cards.map(renderRequirementCard)}</div>
          )}
        </div>
      ) : (
        <div className="bank-dock-body bank-saved-body">
          <div className={`bank-drop ${state.bank.length === 0 ? "is-empty" : ""}`}>
            <div className="bank-drop-head">
              <span className="bank-section-label">
                Saved courses <span className="bank-count">{state.bank.length}</span>
              </span>
              <div className="bank-saved-tools">
                {state.bank.length > 0 && (
                  <label className="bank-select-all">
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                    <span className="check-box" aria-hidden="true" />
                    <span>Select all</span>
                  </label>
                )}
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => onAutoPlace(selected)}
                  disabled={selected.length === 0}
                  title="Place checked saved classes by prerequisites, offerings, credit cap, target and summer setting"
                >
                  <GripIcon size={13} /> Auto-place selected{selected.length > 0 ? ` (${selected.length})` : ""}
                </button>
              </div>
            </div>
            {state.bank.length === 0 ? (
              <p className="bank-empty">
                Empty. Drag a planned course here or use <strong>Add class</strong> to save a course for later.
              </p>
            ) : (
              <div className="bank-list">{state.bank.map(renderSavedCard)}</div>
            )}
            <p className="bank-drop-hint">
              {canDropFromPlan ? "Drop here to save this class for later" : "Drop zone for planned courses"}
            </p>
          </div>
        </div>
      )}
    </section>
  );

  return mode === "popout" && popupRoot ? createPortal(bank, popupRoot) : bank;
}
