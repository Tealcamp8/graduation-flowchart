import { useEffect, useMemo, useRef, useState } from "react";
import type { AuditOverride } from "../lib/auditStore";
import { decodePlan, encodeSeed } from "../lib/serialize";
import type { PlanState } from "../lib/types";
import { CheckIcon, CloseIcon, DownloadIcon, LinkIcon } from "./icons";

interface SeedDialogProps {
  state: PlanState;
  audit: AuditOverride | null;
  onLoad: (state: PlanState, audit: AuditOverride | null) => void;
  onSaveFile: () => void;
  onClose: () => void;
}

export function SeedDialog({ state, audit, onLoad, onSaveFile, onClose }: SeedDialogProps) {
  const seed = useMemo(() => encodeSeed(state, audit), [state, audit]);
  const [copied, setCopied] = useState(false);
  const [loadText, setLoadText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const seedRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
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

  const copySeed = async () => {
    try {
      await navigator.clipboard.writeText(seed);
      setCopied(true);
    } catch {
      const el = seedRef.current;
      if (el) {
        el.focus();
        el.select();
        try {
          document.execCommand("copy");
          setCopied(true);
        } catch {
          setError("Could not copy automatically — select the code and copy it manually.");
        }
      }
    }
    window.setTimeout(() => setCopied(false), 2200);
  };

  const loadSeed = () => {
    const result = decodePlan(loadText);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    try {
      onLoad(result.state, result.audit);
      onClose();
    } catch {
      setError("The APAS data in that plan could not be applied. Nothing was changed.");
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        className="modal seed-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="seed-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <span className="picker-kicker">
              <LinkIcon size={13} /> Save &amp; load
            </span>
            <h2 id="seed-title">Seed code</h2>
            <p className="picker-desc">
              A seed code holds your whole editable plan — course choices, terms, inputs, extra courses and any
              uploaded APAS major/minor data — as plain text, compressed into emojis with ha.mr. Paste it back later
              or on another device. Older GF1 seed codes and readable <code>.json</code> files also load.
            </p>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close seed code dialog">
            <CloseIcon size={18} />
          </button>
        </header>

        <section className="seed-section">
          <h3>Your seed code</h3>
          <textarea
            ref={seedRef}
            className="seed-text"
            readOnly
            value={seed}
            rows={4}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="Current plan seed code"
          />
          <div className="seed-actions">
            <button type="button" className="btn btn-primary" onClick={copySeed}>
              {copied ? <CheckIcon size={15} /> : <LinkIcon size={15} />}
              {copied ? "Copied!" : "Copy seed code"}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onSaveFile}>
              <DownloadIcon size={15} /> Download .json
            </button>
          </div>
        </section>

        <section className="seed-section">
          <h3>Load a seed code or plan file</h3>
          <textarea
            className="seed-text"
            value={loadText}
            onChange={(e) => {
              setLoadText(e.target.value);
              if (error) setError(null);
            }}
            rows={4}
            placeholder="Paste a GF2.… emoji seed code, a GF1.… seed code, or the text of a saved gradflow-plan.json here"
            aria-label="Seed code, emoji seed code, or plan JSON to load"
            spellCheck={false}
          />
          {error && (
            <p className="seed-error" role="alert">
              {error}
            </p>
          )}
          <div className="seed-actions">
            <button type="button" className="btn btn-primary" onClick={loadSeed} disabled={!loadText.trim()}>
              Load plan
            </button>
            <span className="seed-hint">Loading replaces the current plan. Save first if you want to keep it.</span>
          </div>
        </section>
      </div>
    </div>
  );
}
