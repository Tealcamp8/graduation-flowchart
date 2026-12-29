import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DragEvent } from "react";
import { createPortal } from "react-dom";
import { ApasImportDialog } from "./components/ApasImportDialog";
import { Board } from "./components/Board";
import { CoursePicker } from "./components/CoursePicker";
import { Header } from "./components/Header";
import { PlanInputsPanel } from "./components/PlanInputs";
import { RequirementsBank } from "./components/RequirementsBank";
import type { BankMode } from "./components/RequirementsBank";
import { SamplePlanFlowChart } from "./components/SamplePlanFlowChart";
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
import { availabilitySourceText } from "./lib/availability";
import {
  AUDIT,
  SLOT_BY_ID,
  SLOT_DEFS,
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
  placeRequirementBox,
  rearrangePlan,
  smartFillRequirements,
  unscheduleExtraToBank,
  unscheduleSlotToBank,
} from "./lib/bank";
import type { AutoPlaceResult } from "./lib/bank";
import { dragFillsLabels } from "./lib/dragTargets";
import { UMD_SAMPLE_PLANS_SOURCE } from "./lib/samplePlans";
import type { UmdSamplePlan } from "./lib/samplePlans";
import { decodePlan, exportPlanFile, toStorageJson } from "./lib/serialize";
import { createDefaultState, emptyRequirementPlan, planReducer, scheduledFutureCount } from "./lib/state";
import { termLabel } from "./lib/terms";
import type { DragPayload, PickerTarget, PlanState } from "./lib/types";
import { evaluatePlan } from "./lib/validate";

const PLAN_STORAGE_KEY = "gradflow-plan-v1";
const THEME_STORAGE_KEY = "gradflow-theme";
const BANK_MODE_STORAGE_KEY = "gradflow-bank-mode";

function loadBankMode(): "side" | "bottom" {
  try {
    const saved = localStorage.getItem(BANK_MODE_STORAGE_KEY);
    if (saved === "side" || saved === "bottom") return saved;
  } catch {
    // ignore
  }
  return "side";
}

/** Copy the app's stylesheets, theme and base body classes into the popup document. */
function prepareBankPopupDocument(popup: Window): HTMLElement {
  const doc = popup.document;
  doc.open();
  doc.write(
    '<!doctype html><html lang="en" class="bank-popup-html"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>GradFlow requirements bank</title></head><body class="bank-popup-body"></body></html>',
  );
  doc.close();
  doc.documentElement.dataset.theme = document.documentElement.dataset.theme || "light";
  for (const node of Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))) {
    if (node.tagName === "LINK") {
      const source = node as HTMLLinkElement;
      const link = doc.createElement("link");
      link.rel = "stylesheet";
      link.href = source.href;
      doc.head.appendChild(link);
    } else {
      doc.head.appendChild(node.cloneNode(true));
    }
  }
  const root = doc.createElement("div");
  root.className = "bank-popup-root";
  doc.body.appendChild(root);
  return root;
}

type Theme = "light" | "dark";

function auditProgramText(override: AuditOverride | null): string {
  if (!override) return "bundled Computer Engineering + Arts in Media Minor";
  if (override.generic) {
    return override.generic.minorProgram
      ? `${override.generic.program} + ${override.generic.minorProgram}`
      : override.generic.program;
  }
  const programs = override.sources.map((s) => s.report.program).filter(Boolean);
  return programs.length > 0 ? programs.join(" + ") : "bundled Computer Engineering + Arts in Media Minor";
}

function loadInitialPlan(): PlanState {
  try {
    const raw = localStorage.getItem(PLAN_STORAGE_KEY);
    if (raw) {
      // A stored APAS override is restored before this runs; decode unknown
      // layouts against the active curriculum rather than the bundled one.
      const result = decodePlan(raw, SLOT_DEFS);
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
  const [bankMode, setBankMode] = useState<BankMode>(loadBankMode);
  const [bankPopupRoot, setBankPopupRoot] = useState<HTMLElement | null>(null);
  const bankPopupRef = useRef<Window | null>(null);
  const bankPopupRootRef = useRef<HTMLElement | null>(null);
  const lastDockedBankModeRef = useRef<"side" | "bottom">(bankMode === "bottom" ? "bottom" : "side");
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [seedOpen, setSeedOpen] = useState(false);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [samplePlanView, setSamplePlanView] = useState<UmdSamplePlan | null>(null);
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
    const popup = bankPopupRef.current;
    if (popup && !popup.closed) {
      try {
        popup.document.documentElement.dataset.theme = theme;
      } catch {
        // popup was closed
      }
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (bankMode === "popout") return;
    try {
      localStorage.setItem(BANK_MODE_STORAGE_KEY, bankMode);
    } catch {
      // ignore
    }
  }, [bankMode]);

  useEffect(() => {
    const closePopup = () => {
      const popup = bankPopupRef.current;
      if (popup && !popup.closed) {
        try {
          popup.close();
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("pagehide", closePopup);
    return () => {
      window.removeEventListener("pagehide", closePopup);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      closePopup();
      bankPopupRef.current = null;
      bankPopupRootRef.current = null;
    };
  }, []);

  const showToast = useCallback((message: string, tone: ToastState["tone"] = "info") => {
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = window.setTimeout(() => setToast(null), tone === "error" ? 4200 : 2600);
  }, []);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  const activateAudit = useCallback((override: AuditOverride | null) => {
    if (override) {
      applyAuditOverride(override);
      saveStoredAudit(override);
    } else {
      clearStoredAudit();
      restoreBundledAudit();
    }
    setAudit((prev) => ({ override, version: prev.version + 1 }));
  }, []);

  const openBankPopup = useCallback((): Window | null => {
    const existing = bankPopupRef.current;
    if (existing && !existing.closed && bankPopupRootRef.current) {
      existing.focus();
      return existing;
    }
    const width = 600;
    const height = Math.min(820, Math.max(460, (window.outerHeight || window.innerHeight) - 100));
    // Keep the popup near the main window, including windows on another monitor with negative coordinates.
    const left = Math.round((window.screenX ?? 0) + Math.max(0, (window.outerWidth || window.innerWidth) - width - 32));
    const top = Math.round((window.screenY ?? 0) + 64);
    const popup = window.open(
      "",
      "gradflow-requirements-bank",
      `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
    );
    if (!popup) return null;
    try {
      const root = prepareBankPopupDocument(popup);
      bankPopupRef.current = popup;
      bankPopupRootRef.current = root;
      setBankPopupRoot(root);
      popup.focus();
      return popup;
    } catch {
      try {
        popup.close();
      } catch {
        // ignore
      }
      return null;
    }
  }, []);

  const closeBankPopup = useCallback(() => {
    const popup = bankPopupRef.current;
    bankPopupRef.current = null;
    bankPopupRootRef.current = null;
    setBankPopupRoot(null);
    if (popup && !popup.closed) {
      try {
        popup.close();
      } catch {
        // ignore
      }
    }
  }, []);

  const handleBankModeChange = useCallback(
    (nextMode: BankMode) => {
      if (nextMode === bankMode) return;
      if (nextMode === "popout") {
        const popup = openBankPopup();
        if (!popup) {
          showToast("Allow pop-ups for this site to open the requirements bank in a separate window.", "error");
          return;
        }
        lastDockedBankModeRef.current = bankMode === "bottom" ? "bottom" : "side";
        setBankMode("popout");
        return;
      }
      lastDockedBankModeRef.current = nextMode;
      if (bankMode === "popout") closeBankPopup();
      setBankMode(nextMode);
    },
    [bankMode, closeBankPopup, openBankPopup, showToast],
  );

  // If the separate bank window is closed directly, dock the bank again.
  useEffect(() => {
    if (bankMode !== "popout") return;
    const popup = bankPopupRef.current;
    if (!popup) return;
    const timer = window.setInterval(() => {
      if (bankPopupRef.current !== popup) return;
      let alive = !popup.closed;
      if (alive) {
        const root = bankPopupRootRef.current;
        try {
          // A reload or navigation inside the popup replaces its document and drops the portal root.
          alive = Boolean(root && root.isConnected && root.ownerDocument === popup.document);
        } catch {
          alive = false;
        }
      }
      if (alive) return;
      bankPopupRef.current = null;
      bankPopupRootRef.current = null;
      setBankPopupRoot(null);
      if (!popup.closed) {
        try {
          popup.close();
        } catch {
          // ignore
        }
      }
      setBankMode(lastDockedBankModeRef.current);
      showToast("Requirements bank window closed. The bank is docked again.");
    }, 350);
    return () => window.clearInterval(timer);
  }, [bankMode, showToast]);

  // The bank is not shown in the sample-plan view; close its separate window there.
  useEffect(() => {
    if (!samplePlanView || bankMode !== "popout") return;
    closeBankPopup();
    setBankMode(lastDockedBankModeRef.current);
  }, [samplePlanView, bankMode, closeBankPopup]);

  const handleDragStart = useCallback(
    (event: DragEvent<HTMLElement>, payload: DragPayload) => {
      setDragPayload(payload);
      event.dataTransfer.effectAllowed = payload.kind === "bank" ? "copyMove" : "move";
      event.dataTransfer.setData(
        "text/plain",
        payload.kind === "bank"
          ? `bank:${payload.code}`
          : payload.kind === "requirement"
            ? `requirement:${payload.requirementId}`
            : `${payload.kind}:${payload.id}`,
      );

      // Make the drag preview carry the course and its requirement, so the
      // requirement stays visible while dragging into a term.
      let code = "";
      const requirementLabel = dragFillsLabels(state, payload).join(", ");
      if (payload.kind === "bank") {
        code = payload.code;
      } else if (payload.kind === "slot") {
        code = state.slots[payload.id]?.course ?? "";
      } else if (payload.kind === "extra") {
        code = state.extras.find((e) => e.id === payload.id)?.code ?? "";
      }
      if ((code || payload.kind === "requirement") && typeof event.dataTransfer.setDragImage === "function") {
        try {
          const ghost = document.createElement("div");
          ghost.className = "drag-ghost";
          const head = document.createElement("div");
          head.className = "drag-ghost-head";
          const title = document.createElement("div");
          title.className = "drag-ghost-title";
          const req = document.createElement("div");
          if (payload.kind === "requirement") {
            head.textContent = "Requirement box";
            title.textContent = requirementLabel || "Requirement";
            req.className = "drag-ghost-req";
            req.textContent = "Drop in a term to place an empty box";
          } else {
            const info = courseInfo(code);
            head.textContent = `${code} · ${info.credits === null ? "cr ?" : `${creditsOf(code)} cr`}`;
            title.textContent = info.title;
            req.className = `drag-ghost-req${requirementLabel ? "" : " is-extra"}`;
            req.textContent = requirementLabel ? `Requirement: ${requirementLabel}` : "Additional course";
          }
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
      const blob = new Blob([exportPlanFile(state, audit.override)], { type: "application/json" });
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
  }, [state, audit.override, showToast]);

  const handleImportFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const result = decodePlan(text);
        if (!result.ok) {
          showToast(`${file.name}: ${result.error}`, "error");
          return;
        }
        activateAudit(result.audit);
        dispatch({ type: "loadState", state: result.state });
        setSamplePlanView(null);
        setFocusUid(null);
        setAutoResult(null);
        showToast(`Loaded plan from ${file.name} · ${auditProgramText(result.audit)}`);
      } catch {
        showToast(`Could not read ${file.name}.`, "error");
      }
    },
    [activateAudit, showToast],
  );

  const handlePickerSelect = (code: string) => {
    if (!pickerTarget) return;
    setAutoResult(null);
    if (pickerTarget.kind === "slot") {
      const slot = SLOT_BY_ID[pickerTarget.slotId];
      dispatch({ type: "fillSlot", slotId: pickerTarget.slotId, code });
      showToast(`${code} (${creditsOf(code)} cr) placed in ${slot?.boxLabel ?? "the box"}`);
    } else if (pickerTarget.kind === "extra") {
      const outcome = placeBankCourse(state, code, pickerTarget.term);
      if (!outcome.placed) {
        showToast(`${code}: ${outcome.reason ?? "Could not place it."}`, "error");
        setPickerTarget(null);
        return;
      }
      dispatch({ type: "loadState", state: outcome.state });
      showToast(
        outcome.kind === "slot" && outcome.slotLabel
          ? `${code} (${creditsOf(code)} cr) placed in ${outcome.slotLabel} · ${termLabel(pickerTarget.term)}`
          : `${code} (${creditsOf(code)} cr) added to ${termLabel(pickerTarget.term)} as an extra course`,
      );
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

  const handleDropRequirement = useCallback(
    (requirementId: string, term: string, preferredSlotId?: string, requirementLabel?: string) => {
      const outcome = placeRequirementBox(state, requirementId, term, preferredSlotId);
      setDragPayload(null);
      if (!outcome.placed) {
        showToast(outcome.reason ?? "Could not place the requirement box.", "error");
        return;
      }
      setAutoResult(null);
      dispatch({ type: "loadState", state: outcome.state });
      showToast(`${requirementLabel ?? outcome.slotLabel ?? "Requirement"} empty box placed in ${termLabel(term)}`);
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

  const handleRearrange = useCallback(() => {
    const result = rearrangePlan(state);
    setAutoResult(null);
    setDragPayload(null);
    if (!result.changed) {
      showToast("Nothing could be rearranged");
      return;
    }
    dispatch({ type: "loadState", state: result.state });
    const parts: string[] = [];
    if (result.reassigned > 0) {
      parts.push(`assigned ${result.reassigned} class${result.reassigned === 1 ? "" : "es"} to requirements`);
    }
    if (result.moved > 0) {
      parts.push(`moved ${result.moved} class${result.moved === 1 ? "" : "es"}`);
    }
    if (result.banked > 0) {
      parts.push(`saved ${result.banked} cop${result.banked === 1 ? "y" : "ies"} to the bank`);
    }
    showToast(`Rearranged plan${parts.length > 0 ? ` · ${parts.join(" · ")}` : ""}`);
  }, [state, showToast]);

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

  const handleLoadSeed = (loaded: PlanState, loadedAudit: AuditOverride | null) => {
    activateAudit(loadedAudit);
    dispatch({ type: "loadState", state: loaded });
    setSamplePlanView(null);
    setFocusUid(null);
    setAutoResult(null);
    setDragPayload(null);
    showToast(`Plan loaded from seed code · ${auditProgramText(loadedAudit)}`);
  };

  const auditSourceSummary = getAuditSourceSummary(audit.override);
  const footerDate = new Date(audit.override ? audit.override.loadedAt : AUDIT.meta.generatedAt).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const handleApplyAudit = (override: AuditOverride) => {
    applyAuditOverride(override);
    saveStoredAudit(override);

    // Start from empty requirement boxes for the applied major/minor (keeping
    // the current inputs). Loading APAS data never auto-fills courses into
    // terms; sample plans stay in the separate Sample plans view.
    dispatch({ type: "loadState", state: emptyRequirementPlan(state) });
    setAudit((prev) => ({ override, version: prev.version + 1 }));
    setSamplePlanView(null);
    setApasOpen(false);
    setFocusUid(null);
    setAutoResult(null);
    setDragPayload(null);

    showToast(
      `Applied APAS data${
        override.generic
          ? ` for ${override.generic.program}${override.generic.minorProgram ? ` + ${override.generic.minorProgram}` : ""}`
          : ""
      } · ${override.taken.length} taken courses · requirement boxes left empty`,
    );
  };

  const handleRestoreBundled = () => {
    const previousSignature = curriculumSignature();
    clearStoredAudit();
    restoreBundledAudit();
    if (curriculumSignature() !== previousSignature) dispatch({ type: "resetPlan" });
    setAudit((prev) => ({ override: null, version: prev.version + 1 }));
    setSamplePlanView(null);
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

      {samplePlanView ? (
        <main className="app-main sample-view">
          <SamplePlanFlowChart
            key={samplePlanView.id}
            plan={samplePlanView}
            onBack={() => setSamplePlanView(null)}
            onBrowse={() => setSampleOpen(true)}
          />
        </main>
      ) : (
        <div className={`workspace bank-mode-${bankMode}`}>
          <RequirementsBank
            state={state}
            evaluation={evaluation}
            dragging={dragPayload}
            autoResult={autoResult}
            mode={bankMode}
            popupRoot={bankPopupRoot}
            onModeChange={handleBankModeChange}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onOpenPicker={setPickerTarget}
            onRemoveFromBank={handleRemoveFromBank}
            onMoveToBank={handleMoveToBank}
            onAutoPlace={handleAutoPlaceBank}
            onSmartFill={handleSmartFill}
            onDismissAutoResult={() => setAutoResult(null)}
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
          onDropRequirement={handleDropRequirement}
          onRearrange={handleRearrange}
        />

        <footer className="app-footer">
          <span>
            GradFlow runs entirely in your browser with deterministic logic — APAS requirement pools, ScheduleBuilder
            course availability, catalog prerequisite rules and credit arithmetic. No AI model is called.
          </span>
          <span className="footer-meta">
            {audit.override?.generic
              ? `APAS data loaded ${footerDate} from ${auditSourceSummary.uploaded.join(", ")} for ${activeProgramName() ?? audit.override.generic.program}.${
                  activeSamplePlan()
                    ? ` UMD Duluth sample plan: ${activeSamplePlan()!.title} (${UMD_SAMPLE_PLANS_SOURCE}).`
                    : ""
                } Pools and requirement counts come from the upload; titles, credits and offering terms come from the bundled UMD catalog.`
              : audit.override
                ? `APAS data loaded ${footerDate} from ${auditSourceSummary.uploaded.join(", ")}${
                    auditSourceSummary.keptBundled.length > 0
                      ? ` (bundled ${auditSourceSummary.keptBundled.join(", ")} kept)`
                      : ""
                  }; course titles, credits and prerequisites from the bundled UMD catalog export.`
                : `Data generated ${footerDate} from ${AUDIT.meta.sources.map((s) => s.file).join(", ")} via scripts/build-data.py.`}
          </span>
          <span className="footer-meta footer-availability">{availabilitySourceText()}</span>
        </footer>
          </main>
        </div>
      )}

      {pickerTarget &&
        (() => {
          const picker = (
            <CoursePicker
              target={pickerTarget}
              state={state}
              evaluation={evaluation}
              onSelect={handlePickerSelect}
              onClose={() => setPickerTarget(null)}
            />
          );
          return bankMode === "popout" && bankPopupRoot ? createPortal(picker, bankPopupRoot) : picker;
        })()}

      {sampleOpen && (
        <SamplePlansDialog
          onClose={() => setSampleOpen(false)}
          onOpenFlowChart={(plan) => {
            setSamplePlanView(plan);
            setSampleOpen(false);
          }}
        />
      )}

      {seedOpen && (
        <SeedDialog
          state={state}
          audit={audit.override}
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
      {toast &&
        bankMode === "popout" &&
        bankPopupRoot &&
        createPortal(
          <div key={`popup-${toast.id}`} className={`toast toast-${toast.tone}`} role="status" aria-live="polite">
            {toast.message}
          </div>,
          bankPopupRoot,
        )}
    </div>
  );
}
