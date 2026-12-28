import { AUDIT, activeSamplePlan, isGenericCurriculum } from "../lib/curriculum";
import { UMD_SAMPLE_PLANS_SOURCE } from "../lib/samplePlans";
import { termLabel } from "../lib/terms";
import { TrashIcon, UploadIcon } from "./icons";
import type { PlanInputs as Inputs, PlanState } from "../lib/types";
import type { PlanAction } from "../lib/state";
import { expectedFinalChoices, scheduledFutureCount } from "../lib/state";

interface PlanInputsProps {
  state: PlanState;
  dispatch: (action: PlanAction) => void;
  onOpenApas: () => void;
  onReset: () => void;
  onDeleteFuture: () => void;
}

export function PlanInputsPanel({ state, dispatch, onOpenApas, onReset, onDeleteFuture }: PlanInputsProps) {
  const { inputs } = state;
  const choices = expectedFinalChoices(state);
  const generic = isGenericCurriculum();
  const samplePlan = generic ? activeSamplePlan() : null;

  const setInputs = (patch: Partial<Inputs>) => dispatch({ type: "setInputs", patch });

  const stepCredits = (delta: number) => {
    const next = Math.min(30, Math.max(1, inputs.maxCredits + delta));
    setInputs({ maxCredits: next });
  };

  return (
    <section className="card inputs-card" aria-labelledby="inputs-heading">
      <div className="card-head">
        <div>
          <h2 id="inputs-heading">Plan inputs</h2>
          <p className="card-sub">Tune the rules; the flow chart and checks update instantly.</p>
        </div>
        <span className="logic-badge" title="Every check is deterministic code: APAS pools, catalog rules and simple arithmetic. No AI model is used.">
          Logic only · no AI
        </span>
      </div>

      <div className="inputs-grid">
        <div className="field">
          <label htmlFor="expected-final">Expected final semester</label>
          <select
            id="expected-final"
            value={inputs.expectedFinal}
            onChange={(e) => setInputs({ expectedFinal: e.target.value })}
          >
            {choices.map((term) => (
              <option key={term} value={term}>
                {termLabel(term)}
                {term === "F2030" && !generic ? " · sample plan" : ""}
              </option>
            ))}
          </select>
          <span className="field-hint">Courses placed after this term are flagged.</span>
        </div>

        <div className="field">
          <label htmlFor="max-credits">Max credits per semester</label>
          <div className="stepper">
            <button
              type="button"
              onClick={() => stepCredits(-1)}
              disabled={inputs.maxCredits <= 1}
              aria-label="Decrease max credits"
            >
              −
            </button>
            <input
              id="max-credits"
              type="number"
              inputMode="numeric"
              min={1}
              max={30}
              value={inputs.maxCredits}
              onChange={(e) => {
                const value = Number(e.target.value);
                if (Number.isFinite(value) && value >= 1 && value <= 30) setInputs({ maxCredits: Math.round(value) });
              }}
            />
            <button
              type="button"
              onClick={() => stepCredits(1)}
              disabled={inputs.maxCredits >= 30}
              aria-label="Increase max credits"
            >
              +
            </button>
          </div>
          <span className="field-hint">Future terms over this limit get flagged.</span>
        </div>

        <div className="field field-switch">
          <span className="field-label" id="summer-label">
            Summer classes
          </span>
          <label className="switch">
            <input
              type="checkbox"
              checked={inputs.includeSummer}
              onChange={(e) => setInputs({ includeSummer: e.target.checked })}
              aria-labelledby="summer-label"
            />
            <span className="switch-track" aria-hidden="true">
              <span className="switch-thumb" />
            </span>
            <span className="switch-text">{inputs.includeSummer ? "Summer terms allowed" : "No summer terms"}</span>
          </label>
          <span className="field-hint">Adds Summer columns starting Summer 2027 between Spring and Fall.</span>
        </div>
      </div>

      <div className="inputs-foot">
        <div className="inputs-source-stack">
          <div className="source-note" title={AUDIT.meta.sources.map((s) => s.file).join(" · ")}>
            <span className="source-dot" />
            Built from {AUDIT.meta.sources.length} sources:{" "}
            {AUDIT.meta.sources.map((s) => s.file.replace(/\.(html|pdf|csv)$/i, "")).join(" · ")}
          </div>
          {generic && (
            <div
              className="source-note sample-plan-note"
              title={
                samplePlan
                  ? `Official UMD Duluth sample plan from ${UMD_SAMPLE_PLANS_SOURCE}`
                  : `No matching plan on ${UMD_SAMPLE_PLANS_SOURCE}`
              }
            >
              <span className="source-dot sample-plan-dot" />
              {samplePlan ? (
                <>
                  UMD sample plan:{" "}
                  <a href={samplePlan.sheet} target="_blank" rel="noreferrer">
                    {samplePlan.title}
                  </a>
                </>
              ) : (
                <>No matching UMD Duluth sample plan — using empty choice boxes</>
              )}
            </div>
          )}
        </div>
        <div className="inputs-actions">
          <button
            type="button"
            className="btn btn-small btn-primary"
            onClick={onOpenApas}
            title="Upload APAS PDFs or paste APAS report text"
          >
            <UploadIcon size={13} /> APAS PDFs / paste text
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost btn-danger-ghost"
            onClick={onDeleteFuture}
            disabled={scheduledFutureCount(state) === 0}
            title="Delete all scheduled future classes and additional courses. Locked history cards, inputs and the class bank stay."
          >
            <TrashIcon size={13} /> Delete future classes
            {scheduledFutureCount(state) > 0 ? ` (${scheduledFutureCount(state)})` : ""}
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={onReset}
            title={
              generic
                ? samplePlan
                  ? "Reset the uploaded program to its matched UMD Duluth sample plan (inputs are kept)"
                  : "Reset the uploaded program to its empty requirement boxes (inputs are kept)"
                : "Restore the recommended 7-semester plan (inputs are kept)"
            }
          >
            {samplePlan ? "Reset to UMD sample plan" : generic ? "Reset choice boxes" : "Reset to sample plan"}
          </button>
        </div>
      </div>
    </section>
  );
}
