import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { parseApasText } from "../lib/apasParser";
import { buildAuditOverride, upsertParsedSources } from "../lib/auditStore";
import type { AuditOverride, ParsedSource } from "../lib/auditStore";
import { findSamplePlan } from "../lib/samplePlans";
import { CloseIcon, UploadIcon } from "./icons";

interface ApasImportDialogProps {
  override: AuditOverride | null;
  onApply: (override: AuditOverride) => void;
  onRestoreBundled: () => void;
  onClose: () => void;
}

export function ApasImportDialog({ override, onApply, onRestoreBundled, onClose }: ApasImportDialogProps) {
  // Start from the reports already applied so uploading one kind keeps the other.
  const [sources, setSources] = useState<ParsedSource[]>(() =>
    override
      ? override.sources.map((s) => ({ id: `applied-${s.report.kind}`, name: s.name, report: s.report }))
      : [],
  );
  const [pasteText, setPasteText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmZeroTaken, setConfirmZeroTaken] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    dialog?.focus();

    const focusables = (): HTMLElement[] => {
      if (!dialog) return [];
      return Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not(:disabled), textarea:not(:disabled), input:not([type="file"]):not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialog) return;
      const list = focusables();
      if (list.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (active === dialog || !dialog.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus();
    };
  }, []);

  const addFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setErrors([]);
    let next = [...sources];
    const nextErrors: string[] = [];
    for (const file of files) {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (!isPdf) {
        nextErrors.push(`${file.name}: only PDF files are supported.`);
        continue;
      }
      if (file.size > 25 * 1024 * 1024) {
        nextErrors.push(`${file.name}: this file is larger than 25 MB.`);
        continue;
      }
      setBusy(`Reading ${file.name}…`);
      try {
        // Load pdf.js only when a PDF is actually imported, keeping the initial page light.
        const { extractTextFromPdf } = await import("../lib/pdfExtract");
        const { text } = await extractTextFromPdf(await file.arrayBuffer());
        const outcome = parseApasText(text);
        if (!outcome.ok) {
          nextErrors.push(`${file.name}: ${outcome.error}`);
          continue;
        }
        next = upsertParsedSources(next, outcome.reports, file.name);
      } catch (err) {
        const detail = err instanceof Error ? err.message : "unknown error";
        nextErrors.push(`${file.name}: could not read this PDF (${detail}).`);
      } finally {
        setBusy(null);
      }
    }
    setSources(next);
    setConfirmZeroTaken(false);
    setErrors(nextErrors);
  };

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) void addFiles(files);
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (busy) return;
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void addFiles(event.dataTransfer.files);
    }
  };

  const parsePasted = () => {
    setErrors([]);
    const outcome = parseApasText(pasteText);
    if (!outcome.ok) {
      setErrors([outcome.error]);
      return;
    }
    setSources((prev) => upsertParsedSources(prev, outcome.reports, "Pasted APAS text"));
    setConfirmZeroTaken(false);
    setPasteText("");
  };

  const removeSource = (id: string) => {
    setSources((prev) => prev.filter((s) => s.id !== id));
    setConfirmZeroTaken(false);
  };

  const zeroTakenKinds = sources.filter((s) => s.report.taken.length === 0).map((s) => s.report.kind);
  const needsZeroConfirm = zeroTakenKinds.length > 0;
  const canApply = sources.length > 0 && !busy && (!needsZeroConfirm || confirmZeroTaken);

  const apply = () => {
    if (!canApply) return;
    onApply(buildAuditOverride(sources));
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose} role="presentation">
      <div
        ref={dialogRef}
        className="modal apas-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="apas-title"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="picker-head">
          <div className="picker-head-text">
            <span className="picker-kicker">
              <UploadIcon size={13} /> APAS reports
            </span>
            <h2 id="apas-title">Load APAS reports in your browser</h2>
            <p className="picker-desc">
              Upload an <strong>Audit Results</strong> PDF for any degree program or minor, or paste the report text.
              Reading uses plain rules in this page — no AI and no server. Files stay in your browser.
            </p>
            <p className="apas-current">
              {override
                ? `Using uploaded reports: ${override.sources.map((s) => s.name).join(" · ")}`
                : "Currently using the bundled sample APAS data."}
            </p>
          </div>
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label="Close APAS reports dialog">
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="apas-body">
          <section className="seed-section apas-section">
            <h3>1 · Upload APAS PDFs</h3>
            <div
              className={`apas-drop ${dragOver ? "is-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={(e) => {
                const next = e.relatedTarget instanceof Node ? e.relatedTarget : null;
                if (!e.currentTarget.contains(next)) setDragOver(false);
              }}
              onDrop={onDrop}
            >
              <UploadIcon size={22} />
              <div className="apas-drop-text">
                <strong>Drop APAS PDF files here</strong>
                <span>
                  Any major or minor Audit Results report works. You can also select a major report and a minor report
                  together.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={Boolean(busy)}
                onClick={() => fileInputRef.current?.click()}
              >
                Choose PDF files
              </button>
              <input
                ref={fileInputRef}
                className="apas-file-input"
                type="file"
                accept=".pdf,application/pdf"
                multiple
                aria-label="Upload APAS PDF files"
                onChange={onFileInput}
              />
            </div>
            {busy && <p className="apas-busy">{busy}</p>}
          </section>

          <section className="seed-section apas-section">
            <h3>2 · Or paste APAS text</h3>
            <label className="apas-paste-label" htmlFor="apas-paste">
              Open the Audit Results PDF or page, select all text (Ctrl+A, then Ctrl+C), and paste it here.
            </label>
            <textarea
              id="apas-paste"
              className="seed-text apas-textarea"
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste Audit Results text here…"
              spellCheck={false}
              aria-label="APAS report text to paste"
            />
            <div className="seed-actions">
              <button type="button" className="btn btn-primary" onClick={parsePasted} disabled={!pasteText.trim() || Boolean(busy)}>
                Parse pasted text
              </button>
              <span className="seed-hint">Paste one report at a time, or both together.</span>
            </div>
          </section>

          {(errors.length > 0 || sources.length > 0) && (
            <section className="seed-section apas-section">
              <h3>3 · Review and apply</h3>
              {errors.length > 0 && (
                <div className="apas-errors" role="alert">
                  {errors.map((message, idx) => (
                    <p className="seed-error" key={`${idx}-${message.slice(0, 24)}`}>
                      {message}
                    </p>
                  ))}
                </div>
              )}
              {sources.length > 0 && (
                <ul className="apas-source-list" aria-label="Parsed APAS reports">
                  {sources.map(({ id, name, report }) => {
                    const samplePlan = report.format === "generic" ? findSamplePlan(report.program) : null;
                    return (
                    <li key={id} className="apas-source" data-kind={report.kind}>
                      <span className={`apas-kind apas-kind-${report.kind}`}>
                        {report.format === "generic" ? (report.kind === "major" ? "Program" : "Minor") : report.kind === "major" ? "Major" : "Minor"}
                      </span>
                      <div className="apas-source-main">
                        <strong>{report.program}</strong>
                        <span>
                          {name} · {report.taken.length} taken course{report.taken.length === 1 ? "" : "s"} ·{" "}
                          {report.format === "generic"
                            ? `${report.requirements?.length ?? 0} requirement${report.requirements?.length === 1 ? "" : "s"}`
                            : `${Object.keys(report.pools).length} course list${Object.keys(report.pools).length === 1 ? "" : "s"}`}
                        </span>
                        {samplePlan && (
                          <span className="apas-sample-match">
                            UMD sample plan available in Sample plans:{" "}
                            <a href={samplePlan.sheet} target="_blank" rel="noreferrer">
                              {samplePlan.title}
                            </a>
                          </span>
                        )}
                        {report.warnings.map((w) => (
                          <span className="apas-warning" key={w}>
                            {w}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => removeSource(id)}
                        aria-label={`Remove ${report.program} report`}
                        title="Remove this report"
                      >
                        <CloseIcon size={15} />
                      </button>
                    </li>
                    );
                  })}
                </ul>
              )}
              {needsZeroConfirm && (
                <label className="apas-confirm">
                  <input
                    type="checkbox"
                    checked={confirmZeroTaken}
                    onChange={(e) => setConfirmZeroTaken(e.target.checked)}
                  />
                  <span>
                    I understand applying will leave 0 taken courses for the {zeroTakenKinds.join(" and ")} report
                    {zeroTakenKinds.length === 1 ? "" : "s"}.
                  </span>
                </label>
              )}
              <p className="seed-hint">
                Applying replaces the taken courses and requirement lists with the reports shown above. A generic
                program report replaces the active curriculum and combines with an uploaded minor report when one is
                shown; your plan is reset to empty requirement boxes (keeping your inputs) and is not auto-filled, so
                you can choose courses yourself.
                Sample plans stay separate in the Sample plans view. For the bundled Computer Engineering + Arts minor
                layout, uploading one kind updates that kind and keeps the other, then resets the plan to empty
                requirement boxes. Saved seed codes and JSON plan files keep the loaded APAS major/minor data. Course
                titles, credits and offering terms come from the bundled UMD catalog.
              </p>
            </section>
          )}
        </div>

        <footer className="apas-foot">
          <div className="apas-foot-left">
            {override && (
              <button type="button" className="btn btn-ghost" onClick={onRestoreBundled}>
                Restore bundled APAS data
              </button>
            )}
          </div>
          <div className="apas-foot-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={apply} disabled={!canApply}>
              {override ? "Apply and replace data" : "Apply APAS data"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
