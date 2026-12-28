import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DragEvent } from "react";
import { ApasImportDialog } from "./components/ApasImportDialog";
import { Board } from "./components/Board";
import { CoursePicker } from "./components/CoursePicker";
import { Header } from "./components/Header";
import { PlanInputsPanel } from "./components/PlanInputs";
import { RequirementsBank } from "./components/RequirementsBank";
import { SamplePlansDialog } from "./components/SamplePlansDialog";
import { SeedDialog } from "./components/SeedDialog";
import { SummaryPanel } from "./components/SummaryPanel";
import {
  applyAuditOverride,
  clearStoredAudit,
  getAuditSourceSummary,
  restoreBundledAudit,
  restoreStoredAudit,
  saveStoredAudit,
} from "./lib/auditStore";
import type { AuditOverride } from "./lib/auditStore";
import {
  AUDIT,
  SLOT_BY_ID,
  activeProgramName,
  activeSamplePlan,
  courseInfo,
  creditsOf,
  curriculumSignature,
  isGenericCurriculum,
} from "./lib/curriculum";
import {
  autoPlaceBank,
  placeBankCourse,
  smartFillRequirements,
  unscheduleExtraToBank,
  unscheduleSlotToBank,
} from "./lib/bank";
import type { AutoPlaceResult } from "./lib/bank";
import { dragFillsLabels } from "./lib/dragTargets";
import { UMD_SAMPLE_PLANS_SOURCE } from "./lib/samplePlans";
import { decodePlan, exportPlanFile, toStorageJson } from "./lib/serialize";
import { createDefaultState, planReducer, scheduledFutureCount } from "./lib/state";
import { termLabel } from "./lib/terms";
import type { DragPayload, PickerTarget, PlanState } from "./lib/types";
import { evaluatePlan } from "./lib/validate";

const PLAN_STORAGE_KEY = "gradflow-plan-v1";
const THEME_STORAGE_KEY = "gradflow-theme";

type Theme = "light" | "dark";

function loadInitialPlan(): PlanState {
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY);
    if (raw) {
      const result = decodePlan(raw);
      if (result.ok) return result.state;
    }
  } catch {
    // localStorage unavailable or blocked — fall back to the sample plan.
  }
  return createDefaultState();
}

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore
  }
  if (typeof document !== "undefined" && document.documentElement.dataset.theme === "dark") return "dark";
  return "light";
}

interface ToastState {
  id: number;
  message: string;
  tone: "info" | "error";
}

export default function App() {
  // Restore any saved APAS override before the plan is decoded, because an
  // uploaded program defines its own slot ids and requirement layout.
  const [audit, setAudit] = useState<{ override: AuditOverride | null; version: number }>(() => ({
    override: restoreStoredAudit(),
    version: 0,
  }));
  const [state, dispatch] = useReducer(planReducer, undefined, loadInitialPlan);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [seedOpen, setSeedOpen] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [apasOpen, setApasOpen] = useState(false);
  const [focusUid, setFocusUid] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<DragPayload | null>(null);
  const [autoResult, setAutoResult] = useState<AutoPlaceResult | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | null>(null);

  const evaluation = useMemo(() => evaluatePlan(state), [state, audit.version]);

  // Persist the working plan so a refresh does not lose it.
  useEffect(() => {
    try {
      localStorage.setItem(PLAN_STORAGE_KEY, toStorageJson(state));
    } catch {
      // ignore quota / privacy mode errors
    }
  }, [state]);

  // A result banner describes one plan snapshot; any other edit makes it stale.
  useEffect(() => {
    if (autoResult && autoResult.state !== state) setAutoResult(null);
  }, [state, autoResult]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const showToast = useCallback((message: string, tone: ToastState["tone"] = "info") => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), tone === "error" ? 4200 : 2600);
  }, []);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  const handleDragStart = useCallback(
    (event: DragEvent<HTMLDivElement>, payload: DragPayload) => {
      setDragPayload(payload);
      event.dataTransfer.effectAllowed = payload.kind === "bank" ? "copyMove" : "move";
      event.dataTransfer.setData(
        "text/plain",
        payload.kind === "bank" ? `bank:${payload.code}` : `${payload.kind}:${payload.id}`,
      );

      // Make the drag preview carry the course and its requirement, so the
      // requirement stays visible while dragging into a term.
      let code = "";
      const requirementLabel = dragFillsLabels(state, payload).join(", ");
      if (payload.kind === "bank") {
        code = payload.code;
      } else if (payload.kind === "slot") {
        code = state.slots[payload.id]?.course ?? "";
      } else {
        code = state.extras.find((e) => e.id === payload.id)?.code ?? "";
      }
      if (code && typeof event.dataTransfer.setDragImage === "function") {
        try {
          const info = courseInfo(code);
          const ghost = document.createElement("div");
          ghost.className = "drag-ghost";
          const head = document.createElement("div");
          head.className = "drag-ghost-head";
          head.textContent = `${code} · ${info.credits === null ? "cr ?" : `${creditsOf(code)} cr`}`;
          const title = document.createElement("div");
          title.className = "drag-ghost-title";
          title.textContent = info.title;
          const req = document.createElement("div");
          req.className = `drag-ghost-req${requirementLabel ? "" : " is-extra"}`;
          req.textContent = requirementLabel ? `Requirement: ${requirementLabel}` : "Additional course";
          ghost.append(head, title, req);
          document.body.appendChild(ghost);
          window.setTimeout(() => ghost.remove(), 200);
          event.dataTransfer.setDragImage(ghost, 14, 14);
        } catch {
          // A browser without a custom drag image falls back to the card itself.
        }
      }
    },
    [state],
  );

  const handleDragEnd = useCallback(() => setDragPayload(null), []);

  const handleSave = useCallback(() => {
    try {
      const blob = new Blob([exportPlanFile(state)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "gradflow-plan.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast("Saved gradflow-plan.json");
    } catch {
      showToast("Could not download the plan file in this browser.", "error");
    }
  }, [state, showToast]);

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const result = decodePlan(text);
        if (!result.ok) {
          showToast(`${file.name}: ${result.error}`, "error");
          return;
        }
        dispatch({ type: "loadState", state: result.state });
        setFocusUid(null);
        setAutoResult(null);
        showToast(`Loaded plan from ${file.name}`);
      } catch {
        showToast(`Could not read ${file.name}.`, "error");
      }
    },
    [showToast],
  );

  const handlePickerSelect = (code: string) => {
    if (!pickerTarget) return;
    setAutoResult(null);
    if (pickerTarget.kind === "slot") {
      const slot = SLOT_BY_ID[pickerTarget.slotId];
      dispatch({ type: "fillSlot", slotId: pickerTarget.slotId, code });
      showToast(`${code} (${creditsOf(code)} cr) placed in ${slot?.boxLabel ?? "the box"}`);
    } else if (pickerTarget.kind === "extra") {
      dispatch({ type: "addExtra", code, term: pickerTarget.term });
      showToast(`${code} added to ${termLabel(pickerTarget.term)}`);
    } else {
      dispatch({ type: "addToBank", code });
      showToast(`${code} added to the class bank`);
    }
    setPickerTarget(null);
  };

  const handleDropBankCourse = useCallback(
    (code: string, term: string, preferredSlotId?: string, requirementLabel?: string) => {
      const outcome = placeBankCourse(state, code, term, preferredSlotId);
      setDragPayload(null);
      if (!outcome.placed) {
        showToast(`${code}: ${outcome.reason ?? "Could not place it."}`, "error");
        return;
      }
      setAutoResult(null);
      dispatch({ type: "loadState", state: outcome.state });
      showToast(
        `${code} placed in ${termLabel(term)}${
          outcome.kind === "slot" && outcome.slotLabel
            ? ` · ${outcome.slotLabel}`
            : requirementLabel
              ? ` · ${requirementLabel}`
              : " · Additional course"
        }`,
      );
    },
    [state, showToast],
  );

  const handleMoveToBank = useCallback(
    (payload: { kind: "slot" | "extra"; id: string }) => {
      setDragPayload(null);
      setAutoResult(null);
      if (payload.kind === "slot") {
        const slot = state.slots[payload.id];
        if (!slot?.course) return;
        dispatch({ type: "loadState", state: unscheduleSlotToBank(state, payload.id) });
        showToast(`${slot.course} moved to the class bank`);
      } else {
        const extra = state.extras.find((e) => e.id === payload.id);
        if (!extra) return;
        dispatch({ type: "loadState", state: unscheduleExtraToBank(state, payload.id) });
        showToast(`${extra.code} moved to the class bank`);
      }
    },
    [state, showToast],
  );

  const handleRemoveFromBank = useCallback(
    (code: string) => {
      setAutoResult(null);
      dispatch({ type: "removeFromBank", code });
      showToast(`${code} removed from the class bank`);
    },
    [showToast],
  );

  const handleAutoPlaceBank = useCallback(
    (codes: string[]) => {
      const result = autoPlaceBank(state, codes);
      setAutoResult(result);
      if (result.placements.length > 0) dispatch({ type: "loadState", state: result.state });
      const placed = result.placements.length;
      const skipped = result.skipped.length;
      if (placed === 0) {
        showToast(
          skipped > 0
            ? `${skipped} selected class${skipped === 1 ? "" : "es"} could not be placed`
            : "No classes selected",
          "error",
        );
      } else if (skipped > 0) {
        showToast(`Auto-placed ${placed} class${placed === 1 ? "" : "es"} · ${skipped} skipped`, "error");
      } else {
        showToast(`Auto-placed ${placed} class${placed === 1 ? "" : "es"}`);
      }
    },
    [state, showToast],
  );

  const handleSmartFill = useCallback(
    (codes: string[], requirementIds?: string[]) => {
      const result = smartFillRequirements(state, codes, requirementIds);
      setAutoResult(result);
      const placed = result.placements.length;
      const slotsFilled = result.placements.filter((p) => p.kind === "slot").length;
      const openLeft = result.unfilledRequirements?.length ?? 0;
      if (placed > 0) dispatch({ type: "loadState", state: result.state });
      if (placed === 0) {
        showToast(
          openLeft > 0 ? "Smart fill could not place any classes" : "No open requirement boxes to fill",
          openLeft > 0 ? "error" : "info",
        );
      } else if (openLeft > 0) {
        showToast(
          `Smart-filled ${slotsFilled} box${slotsFilled === 1 ? "" : "es"} · ${openLeft} still open`,
          "error",
        );
      } else {
        showToast(
          `Smart-filled ${placed} class${placed === 1 ? "" : "es"}${
            slotsFilled > 0 ? ` · ${slotsFilled} requirement box${slotsFilled === 1 ? "" : "es"}` : ""
          }`,
        );
      }
    },
    [state, showToast],
  );

  const handleDeleteFuture = useCallback(() => {
    const count = scheduledFutureCount(state);
    setFocusUid(null);
    setAutoResult(null);
    setDragPayload(null);
    if (count === 0) {
      showToast("No future classes to delete");
      return;
    }
    dispatch({ type: "deleteFutureCourses" });
    showToast(`Deleted ${count} future class${count === 1 ? "" : "es"}`);
  }, [state, showToast]);

  const handleLoadSeed = (loaded: PlanState) => {
    dispatch({ type: "loadState", state: loaded });
    setFocusUid(null);
    setAutoResult(null);
    showToast("Plan loaded from seed code");
  };

  const auditSourceSummary = getAuditSourceSummary(audit.override);
  const footerDate = new Date(audit.override ? audit.override.loadedAt : AUDIT.meta.generatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const handleApplyAudit = (override: AuditOverride) => {
    saveStoredAudit(override);
    applyAuditOverride(override);

    // Start from empty visible boxes for the applied curriculum (keeping the
    // current inputs), then build a plan from the requirements. Sample plans
    // are never loaded automatically; use the separate Sample plans view.
    let base = planReducer(state, { type: "resetPlan" });
    base = planReducer(base, { type: "unhideAllSlots" });
    base = planReducer(base, { type: "deleteFutureCourses" });
    const smart = smartFillRequirements(base);
    dispatch({ type: "loadState", state: smart.state });
    setAudit((prev) => ({ override, version: prev.version + 1 }));
    setApasOpen(false);
    setFocusUid(null);
    setAutoResult(smart);
    setDragPayload(null);

    const placed = smart.placements.length;
    const openLeft = smart.unfilledRequirements?.length ?? 0;
    showToast(
      `Applied APAS data${override.generic ? ` for ${override.generic.program}` : ""} · ${override.taken.length} taken courses · smart-filled ${placed} class${
        placed === 1 ? "" : "es"
      }${openLeft > 0 ? ` · ${openLeft} still open` : ""}`,
      openLeft > 0 ? "error" : "info",
    );
  };

  const handleRestoreBundled = () => {
    const previousSignature = curriculumSignature();
    clearStoredAudit();
    restoreBundledAudit();
    if (curriculumSignature() !== previousSignature) dispatch({ type: "resetPlan" });
    setAudit((prev) => ({ override: null, version: prev.version + 1 }));
    setApasOpen(false);
    setFocusUid(null);
    setAutoResult(null);
    setDragPayload(null);
    showToast("Restored bundled APAS data");
  };

  return (
    <div className="app">
      <Header
        theme={theme}
        onToggleTheme={toggleTheme}
        onSave={handleSave}
        onImportFile={handleImportFile}
        onOpenSeed={() => setSeedOpen(true)}
        onOpenSamplePlans={() => setSampleOpen(true)}
      />

      <main className="app-main">
        <div className="top-grid">
          <PlanInputsPanel
            state={state}
            dispatch={dispatch}
            onOpenApas={() => setApasOpen(true)}
            onReset={() => {
              dispatch({ type: "resetPlan" });
              setFocusUid(null);
              setAutoResult(null);
              setDragPayload(null);
              showToast(
                isGenericCurriculum()
                  ? "Reset to empty requirement boxes"
                  : "Reset to the sample 7-semester plan",
              );
            }}
            onDeleteFuture={handleDeleteFuture}
          />
          <SummaryPanel
            state={state}
            evaluation={evaluation}
            dispatch={dispatch}
            onSmartFill={(requirementIds) => handleSmartFill([], requirementIds)}
          />
        </div>

        <Board
          state={state}
          evaluation={evaluation}
          focusUid={focusUid}
          onToggleFocus={setFocusUid}
          onOpenPicker={setPickerTarget}
          dispatch={dispatch}
          dragging={dragPayload}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDropBankCourse={handleDropBankCourse}
        />

        <RequirementsBank
          state={state}
          evaluation={evaluation}
          dragging={dragPayload}
          autoResult={autoResult}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onOpenPicker={setPickerTarget}
          onRemoveFromBank={handleRemoveFromBank}
          onMoveToBank={handleMoveToBank}
          onAutoPlace={handleAutoPlaceBank}
          onSmartFill={handleSmartFill}
          onDismissAutoResult={() => setAutoResult(null)}
        />

        <footer className="app-footer">
          <span>
            GradFlow runs entirely in your browser with deterministic logic — APAS requirement pools, catalog
            prerequisite/offering rules and credit arithmetic. No AI model is called.
          </span>
          <span className="footer-meta">
            {audit.override?.generic
              ? `APAS data loaded ${footerDate} from ${auditSourceSummary.uploaded.join(", ")} for ${activeProgramName() ?? audit.override.generic.program}.${
                  activeSamplePlan()
                    ? ` UMD Duluth sample plan: ${activeSamplePlan()!.title} (${UMD_SAMPLE_PLANS_SOURCE}).`
                    : ""
                } Pools and requirement counts come from the upload; titles, credits and offering terms come from the bundled UMD catalog export (subjects missing from the export show as unknown).`
              : audit.override
                ? `APAS data loaded ${footerDate} from ${auditSourceSummary.uploaded.join(", ")}${
                    auditSourceSummary.keptBundled.length > 0
                      ? ` (bundled ${auditSourceSummary.keptBundled.join(", ")} kept)`
                      : ""
                  }; course titles, credits and prerequisites from the bundled UMD catalog export.`
                : `Data generated ${footerDate} from ${AUDIT.meta.sources.map((s) => s.file).join(", ")} via scripts/build-data.py.`}
          </span>
        </footer>
      </main>

      {pickerTarget && (
        <CoursePicker
          target={pickerTarget}
          state={state}
          evaluation={evaluation}
          onSelect={handlePickerSelect}
          onClose={() => setPickerTarget(null)}
        />
      )}

      {sampleOpen && <SamplePlansDialog onClose={() => setSampleOpen(false)} />}

      {seedOpen && (
        <SeedDialog
          state={state}
          onLoad={handleLoadSeed}
          onSaveFile={handleSave}
          onClose={() => setSeedOpen(false)}
        />
      )}

      {apasOpen && (
        <ApasImportDialog
          override={audit.override}
          onApply={handleApplyAudit}
          onRestoreBundled={handleRestoreBundled}
          onClose={() => setApasOpen(false)}
        />
      )}

      {toast && (
        <div key={toast.id} className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
          {toast.message}
        </div>
      )}
    </div>
  );
}
