import { REQUIREMENTS, SECTION_META, isGenericCurriculum } from "../lib/curriculum";
import type { PlanAction } from "../lib/state";
import { termLabel } from "../lib/terms";
import type { PlanState, Section } from "../lib/types";
import type { PlanEvaluation } from "../lib/validate";
import { ISSUE_LABELS } from "../lib/validate";
import { hiddenSlotCount } from "../lib/board";
import { CheckIcon, CircleIcon, WarningIcon } from "./icons";

interface SummaryPanelProps {
  state: PlanState;
  evaluation: PlanEvaluation;
  dispatch: (action: PlanAction) => void;
  onSmartFill: (requirementIds?: string[]) => void;
}

const SECTION_ORDER: Section[] = ["lided", "major", "minor", "support"];

export function SummaryPanel({ state, evaluation, dispatch, onSmartFill }: SummaryPanelProps) {
  const degreeResults = evaluation.requirements.filter((r) => r.def.section !== "support");
  const degreeMet = degreeResults.filter((r) => r.satisfied).length;
  const hiddenCount = hiddenSlotCount(state);
  const { feasible, unmet, errors, warnings, plannedCredits, lastPlannedTerm, requirements, openBoxes } = evaluation;
  const target = state.inputs.expectedFinal;
  const degreeUnmet = unmet.filter((r) => r.def.section !== "support");

  return (
    <section className={`card summary-card ${feasible ? "is-good" : "is-bad"}`} aria-labelledby="summary-heading">
      <div className="summary-top">
        <div className="status-block">
          <div className="status-line">
            <span className={`status-dot ${feasible ? "good" : "bad"}`} aria-hidden="true" />
            <h2 id="summary-heading">
              {feasible ? `Feasible for ${termLabel(target)}` : `Not feasible for ${termLabel(target)} yet`}
            </h2>
          </div>
          <p className="status-sub">
            {feasible ? (
              <>
                All {degreeResults.length} degree requirements met. Last course planned in{" "}
                <strong>{lastPlannedTerm ? termLabel(lastPlannedTerm) : "—"}</strong>.
              </>
            ) : (
              <>
                {degreeUnmet.length > 0 && (
                  <>
                    <strong>{degreeUnmet.length}</strong> requirement{degreeUnmet.length === 1 ? "" : "s"} still open
                  </>
                )}
                {degreeUnmet.length > 0 && errors.length > 0 && " · "}
                {errors.length > 0 && (
                  <>
                    <strong>{errors.length}</strong> scheduling issue{errors.length === 1 ? "" : "s"}
                  </>
                )}
                {(degreeUnmet.length > 0 || errors.length > 0) && openBoxes > 0 && " · "}
                {openBoxes > 0 && (
                  <>
                    <strong>{openBoxes}</strong> choice box{openBoxes === 1 ? "" : "es"} still open
                  </>
                )}
              </>
            )}
          </p>
        </div>

        <div className="stat-grid">
          <div className="stat">
            <span className="stat-value">
              {degreeMet}
              <span className="stat-den">/{degreeResults.length}</span>
            </span>
            <span className="stat-label">Requirements</span>
          </div>
          <div className="stat">
            <span className="stat-value">{plannedCredits}</span>
            <span className="stat-label">Planned credits</span>
          </div>
          <div className="stat">
            <span className={`stat-value ${openBoxes > 0 ? "amber" : ""}`}>{openBoxes}</span>
            <span className="stat-label">Open boxes</span>
          </div>
          <div className="stat">
            <span className={`stat-value ${errors.length > 0 ? "red" : warnings.length > 0 ? "amber" : ""}`}>
              {errors.length + warnings.length}
            </span>
            <span className="stat-label">Issues</span>
          </div>
        </div>
      </div>

      {unmet.length > 0 && (
        <div className="unmet-row" aria-label="Unmet requirements">
          {unmet.map((r) => (
            <span key={r.def.id} className={`unmet-chip section-chip-${r.def.section}`}>
              <span className="chip-dot" />
              {SECTION_META[r.def.section].label} · {r.def.label}
            </span>
          ))}
        </div>
      )}

      {(errors.length > 0 || warnings.length > 0) && (
        <div className="issues-box">
          <div className="issues-head">
            <WarningIcon size={15} />
            <span>
              {errors.length > 0
                ? `${errors.length} issue${errors.length === 1 ? "" : "s"} to fix`
                : "Notes"}
            </span>
          </div>
          <ul className="issue-list">
            {[...errors, ...warnings].map((issue) => (
              <li key={issue.id} className={`issue-item ${issue.severity}`}>
                <span className="issue-kind">{ISSUE_LABELS[issue.kind]?.summary ?? "Note"}</span>
                <span className="issue-msg">{issue.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {feasible && warnings.length === 0 && (
        <p className="all-clear">
          <CheckIcon size={15} /> Prerequisites, offering terms, credit caps, summer setting and target term all check
          out.
        </p>
      )}

      {hiddenCount > 0 && (
        <div className="restore-row">
          <span>
            {hiddenCount} choice box{hiddenCount === 1 ? "" : "es"} hidden.
          </span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => dispatch({ type: "unhideAllSlots" })}>
            Restore hidden boxes
          </button>
        </div>
      )}

      <details className="audit-details">
        <summary>
          <span className="audit-summary-title">Requirement checklist</span>
          <span className="audit-summary-meta">
            {degreeMet} of {degreeResults.length} degree requirements met · see how each course counts
          </span>
        </summary>
        <div className="audit-body">
          <div className="audit-toolbar">
            <span className="audit-toolbar-text">
              Smart fill picks valid classes using credits, target term, prerequisites and summer setting.
            </span>
            <button
              type="button"
              className="btn btn-small btn-primary"
              onClick={() => onSmartFill()}
              disabled={unmet.length === 0 && openBoxes === 0}
              title="Smart fill every unmet requirement and open choice box"
            >
              <CheckIcon size={13} /> Smart fill requirements
              {unmet.length > 0 ? ` (${unmet.length})` : openBoxes > 0 ? ` (${openBoxes})` : ""}
            </button>
          </div>
          {SECTION_ORDER.map((section) => {
            const rows = requirements.filter((r) => r.def.section === section);
            if (rows.length === 0) return null;
            return (
              <div className="audit-group" key={section}>
                <h3 className={`audit-group-title section-text-${section}`}>
                  <span className="chip-dot" />
                  {SECTION_META[section].label}
                  <span className="audit-group-blurb">{SECTION_META[section].blurb}</span>
                </h3>
                <ul className="req-list">
                  {rows.map((res) => {
                    const shown = res.matched.slice(0, 6);
                    const extra = res.matched.length - shown.length;
                    return (
                      <li key={res.def.id} className={`req-row ${res.satisfied ? "met" : "unmet"}`} title={res.def.description}>
                        <span className="req-icon" aria-label={res.satisfied ? "Met" : "Not met"}>
                          {res.satisfied ? <CheckIcon size={15} /> : <CircleIcon size={15} />}
                        </span>
                        <div className="req-main">
                          <div className="req-line">
                            <span className="req-name">{res.def.label}</span>
                            <span className="req-status">{res.statusText}</span>
                          </div>
                          {res.matched.length > 0 && (
                            <div className="req-codes">
                              {shown.map((code) => (
                                <span key={code} className="mini-code">
                                  {code}
                                </span>
                              ))}
                              {extra > 0 && (
                                <span className="mini-more" title={res.matched.slice(6).join(", ")}>
                                  +{extra} more
                                </span>
                              )}
                            </div>
                          )}
                          {!res.satisfied && <p className="req-desc">{res.def.description}</p>}
                        </div>
                        {!res.satisfied && (
                          <button
                            type="button"
                            className="btn btn-small btn-ghost req-fill-btn"
                            onClick={() => onSmartFill([res.def.id])}
                            title={`Smart fill the ${res.def.label} requirement with valid classes`}
                          >
                            Smart fill
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
          <p className="audit-foot">
            {isGenericCurriculum()
              ? `Requirement pools and counts come from the uploaded APAS report. A course can count toward more than one requirement when it appears in several lists. Total tracked items: ${REQUIREMENTS.length}.`
              : `Requirement pools and rules come from the APAS reports. A course can count toward more than one requirement (for example ART 1900 counts for both Fine Arts and the minor core). Total tracked items: ${REQUIREMENTS.length}.`}
          </p>
        </div>
      </details>
    </section>
  );
}

