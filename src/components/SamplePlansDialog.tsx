import { useEffect, useMemo, useRef, useState } from "react";
import { activeProgramName, activeSamplePlan, courseInfo } from "../lib/curriculum";
import { UMD_SAMPLE_PLANS, UMD_SAMPLE_PLANS_SOURCE } from "../lib/samplePlans";
import type { UmdSamplePlan } from "../lib/samplePlans";
import { CloseIcon, SearchIcon } from "./icons";

interface SamplePlansDialogProps {
  onClose: () => void;
  onOpenFlowChart: (plan: UmdSamplePlan) => void;
}

function seasonLabel(season: "fall" | "spring" | "summer"): string {
  return season === "fall" ? "Fall" : season === "spring" ? "Spring" : "Summer";
}

function defaultPlan(): UmdSamplePlan | null {
  const matched = activeSamplePlan();
  if (matched) return matched;
  return (
    UMD_SAMPLE_PLANS.find((plan) => /computer engineering/i.test(plan.title)) ??
    UMD_SAMPLE_PLANS[0] ??
    null
  );
}

/**
 * Read-only sample plan browser. It never changes the working plan; students
 * can look up official UMD Duluth sample schedules and return to their plan.
 */
export function SamplePlansDialog({ onClose, onOpenFlowChart }: SamplePlansDialogProps) {
  const initial = useMemo(defaultPlan, []);
  const [selectedId, setSelectedId] = useState(initial?.id ?? UMD_SAMPLE_PLANS[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return UMD_SAMPLE_PLANS;
    const tokens = q.split(/\s+/).filter(Boolean);
    return UMD_SAMPLE_PLANS.filter((plan) => {
      const hay = `${plan.title} ${plan.college ?? ""}`.toLowerCase();
      return tokens.every((token) => hay.includes(token));
    });
  }, [query]);

  const selected =
    UMD_SAMPLE_PLANS.find((plan) => plan.id === selectedId) ??
    filtered[0] ??
    UMD_SAMPLE_PLANS[0] ??
    null;
  const matched = activeSamplePlan();
  const program = activeProgramName();

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="modal sample-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sample-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <span className="picker-kicker">
              <SearchIcon size={13} /> Read-only preview
            </span>
            <h2 id="sample-title">Sample plans</h2>
            <p className="picker-desc">
              Browse official UMD Duluth sample schedules without changing your plan. Open any plan as an
              interactive flow-chart template, or preview its course list here.
            </p>
            {program && (
              <p className="sample-note">
                Your uploaded program: <strong>{program}</strong>
                {matched ? ` · closest sample: ${matched.title}` : " · no matching sample plan"}
              </p>
            )}
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Back to my plan">
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="sample-layout">
          <aside className="sample-sidebar" aria-label="Sample plan list">
            <div className="picker-search sample-search">
              <SearchIcon size={16} />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search 203 sample plans…"
                aria-label="Search sample plans"
                spellCheck={false}
              />
            </div>
            <p className="sample-count">
              {filtered.length} of {UMD_SAMPLE_PLANS.length} plans
            </p>
            <div className="sample-list" role="listbox" aria-label="Sample plans">
              {filtered.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  role="option"
                  aria-selected={plan.id === selected?.id}
                  className={`sample-option ${plan.id === selected?.id ? "is-selected" : ""} ${
                    plan.id === matched?.id ? "is-match" : ""
                  }`}
                  onClick={() => setSelectedId(plan.id)}
                >
                  <span className="sample-option-title">{plan.title}</span>
                  {plan.id === matched?.id && <span className="sample-match-tag">Closest match</span>}
                  <span className="sample-option-meta">
                    {plan.college ?? "UMD Duluth"}
                    {plan.totalCredits ? ` · ${plan.totalCredits} cr` : ""}
                  </span>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="picker-empty">No sample plan matches “{query.trim()}”.</p>
              )}
            </div>
          </aside>

          <section className="sample-preview" aria-label="Selected sample plan">
            {selected ? (
              <>
                <div className="sample-preview-head">
                  <div>
                    <h3>{selected.title}</h3>
                    <p className="sample-preview-meta">
                      {selected.college ?? "UMD Duluth"}
                      {selected.totalCredits ? ` · ${selected.totalCredits} total credits` : ""}
                    </p>
                  </div>
                  <div className="sample-preview-actions">
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      onClick={() => onOpenFlowChart(selected)}
                    >
                      Open interactive template
                    </button>
                    <a
                      className="btn btn-small btn-ghost"
                      href={selected.sheet}
                      target="_blank"
                      rel="noreferrer"
                      title={`Official sample plan sheet on ${UMD_SAMPLE_PLANS_SOURCE}`}
                    >
                      Official sheet
                    </a>
                  </div>
                </div>
                <div className="sample-terms">
                  {selected.terms.map((term, index) => (
                    <div className="sample-term" key={`${term.year}-${term.season}-${index}`}>
                      <h4>
                        Year {term.year} · {seasonLabel(term.season)}
                        <span className="sample-term-count">{term.courses.length} courses</span>
                      </h4>
                      <ul className="sample-course-list">
                        {term.courses.map((row, rowIndex) => {
                          const info = row.code ? courseInfo(row.code) : null;
                          return (
                            <li className="sample-course" key={`${row.code ?? row.label}-${rowIndex}`}>
                              <span className="sample-course-code">{row.code ?? "Choice"}</span>
                              <span className="sample-course-title">
                                {row.code ? info?.title ?? row.label : row.label}
                                {row.le && <span className="sample-le">{row.le}</span>}
                              </span>
                              <span className="sample-course-credits">{row.credits} cr</span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="picker-empty">Choose a sample plan to look at it.</p>
            )}
          </section>
        </div>

        <footer className="sample-foot">
          <span className="seed-hint">
            Sample plans are reference schedules from {UMD_SAMPLE_PLANS_SOURCE}. They do not change your plan.
            Open a plan as an interactive template to move cards, add courses and test prerequisite arrows.
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Back to my plan
          </button>
        </footer>
      </div>
    </div>
  );
}
