import { REQUIRED_MAJOR_POOLS, REQUIRED_MINOR_POOLS } from "./apasParser";
import type { ParsedReport, ReportKind } from "./apasParser";
import { AUDIT, TAKEN_LABELS } from "./curriculum";
import { apasTermToId, termIndex } from "./terms";
import type { AuditData, TakenCourse } from "./types";

/**
 * Runtime audit store. The app starts from the bundled audit.json. APAS
 * reports read in the browser (PDF upload or pasted text) can replace the
 * taken-course list and requirement pools in memory and in localStorage.
 * Catalog titles/credits/offering terms always stay on the bundled catalog.
 */

export const AUDIT_STORAGE_KEY = "gradflow-audit-v1";
const STORAGE_VERSION = 2 as const;

/** One applied APAS report: where it came from and what was parsed. */
export interface AuditSource {
  name: string;
  report: ParsedReport;
}

export interface AuditOverride {
  version: 2;
  loadedAt: string;
  /** Applied reports, at most one major and one minor, newest per kind. */
  sources: AuditSource[];
  /** Derived from the applied reports (not stored in localStorage). */
  taken: TakenCourse[];
  pools: Record<string, string[]>;
}

export interface ParsedSource {
  id: string;
  name: string;
  report: ParsedReport;
}

export interface AuditSourceSummary {
  uploaded: string[];
  keptBundled: string[];
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const BASE_TAKEN: TakenCourse[] = clone(AUDIT.taken);
const BASE_POOLS: Record<string, string[]> = clone(AUDIT.pools);
const BASE_META: AuditData["meta"] = clone(AUDIT.meta);

const BUNDLED_MINOR_TAKEN = BASE_TAKEN.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section === "minor");
const BUNDLED_MAJOR_TAKEN = BASE_TAKEN.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section !== "minor");

const PROGRAM_NAMES: Record<ReportKind, string> = {
  major: "Computer Engineering BSCpE",
  minor: "Arts in Media Minor",
};

let nextSourceId = 0;

function termOrder(term: string): number {
  const id = apasTermToId(term);
  return id ? termIndex(id) : -1;
}

export function mergeTaken(lists: TakenCourse[][]): TakenCourse[] {
  const byCode = new Map<string, TakenCourse>();
  for (const list of lists) {
    for (const row of list) {
      const prev = byCode.get(row.code);
      if (!prev || (prev.grade === "W" && row.grade !== "W")) byCode.set(row.code, row);
    }
  }
  return [...byCode.values()]
    .filter((row) => row.grade !== "W")
    .sort((a, b) => termOrder(a.term) - termOrder(b.term) || a.code.localeCompare(b.code));
}

function bundledKindOf(source: AuditData["meta"]["sources"][number]): ReportKind | null {
  if (source.kind !== "apas") return null;
  return source.program.includes("Minor") ? "minor" : "major";
}

/** Add or replace parsed reports, keeping at most one major and one minor. */
export function upsertParsedSources(
  current: ParsedSource[],
  incoming: ParsedReport[],
  name: string,
): ParsedSource[] {
  const byKind = new Map<ReportKind, ParsedSource>();
  for (const source of current) byKind.set(source.report.kind, source);
  for (const report of incoming) {
    nextSourceId += 1;
    byKind.set(report.kind, { id: `source-${nextSourceId}`, name, report });
  }
  return (["major", "minor"] as ReportKind[])
    .map((kind) => byKind.get(kind))
    .filter((source): source is ParsedSource => Boolean(source));
}

function canonicalSources(sources: { name: string; report: ParsedReport }[]): AuditSource[] {
  const byKind = new Map<ReportKind, AuditSource>();
  for (const source of sources) byKind.set(source.report.kind, { name: source.name, report: clone(source.report) });
  return (["major", "minor"] as ReportKind[])
    .map((kind) => byKind.get(kind))
    .filter((source): source is AuditSource => Boolean(source));
}

function buildFromSources(sources: AuditSource[], loadedAt: string): AuditOverride {
  const canonical = canonicalSources(sources);
  const major = canonical.find((s) => s.report.kind === "major");
  const minor = canonical.find((s) => s.report.kind === "minor");

  const pools = clone(BASE_POOLS);
  if (major) {
    for (const key of REQUIRED_MAJOR_POOLS) pools[key] = [...(major.report.pools[key] ?? [])];
  }
  if (minor) {
    for (const key of REQUIRED_MINOR_POOLS) pools[key] = [...(minor.report.pools[key] ?? [])];
  }

  let taken: TakenCourse[];
  if (major && minor) {
    taken = mergeTaken([major.report.taken, minor.report.taken]);
  } else if (major) {
    taken = mergeTaken([major.report.taken, BUNDLED_MINOR_TAKEN]);
  } else if (minor) {
    taken = mergeTaken([BUNDLED_MAJOR_TAKEN, minor.report.taken]);
  } else {
    taken = mergeTaken([BASE_TAKEN]);
  }

  return {
    version: STORAGE_VERSION,
    loadedAt,
    sources: canonical,
    taken,
    pools,
  };
}

/**
 * Build an effective data set from parsed reports.
 * - Both reports present: both replace the bundled reports.
 * - Only one kind present: the other kind keeps the bundled data.
 */
export function buildAuditOverride(sources: ParsedSource[]): AuditOverride {
  return buildFromSources(sources, new Date().toISOString());
}

/** Where the current APAS data comes from, for the footer and source note. */
export function getAuditSourceSummary(override: AuditOverride | null): AuditSourceSummary {
  if (!override) return { uploaded: [], keptBundled: [] };
  const uploadedKinds = new Set(override.sources.map((s) => s.report.kind));
  return {
    uploaded: override.sources.map((s) => s.name),
    keptBundled: BASE_META.sources
      .filter((s) => {
        const kind = bundledKindOf(s);
        return kind !== null && !uploadedKinds.has(kind);
      })
      .map((s) => s.file),
  };
}

/** Replace the in-memory audit data with a browser-built override. */
export function applyAuditOverride(override: AuditOverride): void {
  AUDIT.taken = clone(override.taken);
  AUDIT.pools = clone(override.pools);
  const uploadedKinds = new Set(override.sources.map((s) => s.report.kind));
  const catalogSources = BASE_META.sources.filter((s) => s.kind === "catalog");
  // Keep showing the bundled report for the kind the user did not upload.
  const remainingBundled = BASE_META.sources.filter((s) => {
    const kind = bundledKindOf(s);
    return kind !== null && !uploadedKinds.has(kind);
  });
  AUDIT.meta = {
    ...clone(BASE_META),
    generatedAt: override.loadedAt,
    note: "Bundled catalog with APAS data parsed in your browser from uploaded PDFs or pasted text. No AI involved.",
    sources: [
      ...override.sources.map((s) => ({
        file: s.name,
        kind: "apas",
        program: PROGRAM_NAMES[s.report.kind],
      })),
      ...remainingBundled,
      ...catalogSources,
    ],
  };
}

/** Put the original bundled APAS data back in memory. */
export function restoreBundledAudit(): void {
  AUDIT.taken = clone(BASE_TAKEN);
  AUDIT.pools = clone(BASE_POOLS);
  AUDIT.meta = clone(BASE_META);
}

// ---------------------------------------------------------------------------
// Persisted override validation (localStorage can hold stale or damaged data)
// ---------------------------------------------------------------------------
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validTakenCourse(value: unknown): value is TakenCourse {
  if (!isRecord(value)) return false;
  return (
    typeof value.code === "string" &&
    value.code.trim().length > 0 &&
    typeof value.term === "string" &&
    typeof value.credits === "number" &&
    Number.isFinite(value.credits) &&
    value.credits >= 0 &&
    typeof value.grade === "string" &&
    typeof value.inProgress === "boolean" &&
    typeof value.title === "string"
  );
}

function validReport(value: unknown): value is ParsedReport {
  if (!isRecord(value)) return false;
  if (value.kind !== "major" && value.kind !== "minor") return false;
  if (typeof value.program !== "string") return false;
  if (!Array.isArray(value.taken) || !value.taken.every(validTakenCourse)) return false;
  if (!Array.isArray(value.warnings) || !value.warnings.every((w) => typeof w === "string")) return false;
  if (!isRecord(value.pools)) return false;
  const required = value.kind === "major" ? REQUIRED_MAJOR_POOLS : REQUIRED_MINOR_POOLS;
  for (const key of required) {
    const list = value.pools[key];
    if (!Array.isArray(list) || !list.every((code) => typeof code === "string" && code.length > 0)) return false;
  }
  return true;
}

function parseStoredOverride(value: unknown): AuditOverride | null {
  if (!isRecord(value) || value.version !== STORAGE_VERSION) return null;
  if (typeof value.loadedAt !== "string" || Number.isNaN(Date.parse(value.loadedAt))) return null;
  if (!Array.isArray(value.sources) || value.sources.length === 0 || value.sources.length > 2) return null;
  const sources: AuditSource[] = [];
  const seenKinds = new Set<ReportKind>();
  for (const entry of value.sources) {
    if (!isRecord(entry) || typeof entry.name !== "string" || entry.name.trim().length === 0) return null;
    if (!validReport(entry.report)) return null;
    if (seenKinds.has(entry.report.kind)) return null;
    seenKinds.add(entry.report.kind);
    sources.push({ name: entry.name, report: entry.report });
  }
  return buildFromSources(sources, value.loadedAt);
}

export function readStoredAudit(): AuditOverride | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      clearStoredAudit();
      return null;
    }
    const override = parseStoredOverride(parsed);
    if (!override) clearStoredAudit();
    return override;
  } catch {
    return null;
  }
}

export function saveStoredAudit(override: AuditOverride): void {
  try {
    if (typeof localStorage === "undefined") return;
    // Store only the source reports; derived taken/pools are rebuilt on load.
    const stored = { version: override.version, loadedAt: override.loadedAt, sources: override.sources };
    localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage may be full or blocked; the override still works for this session.
  }
}

export function clearStoredAudit(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(AUDIT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** Read a saved upload from localStorage and apply it. Returns it, if any. */
export function restoreStoredAudit(): AuditOverride | null {
  try {
    const stored = readStoredAudit();
    if (!stored) return null;
    applyAuditOverride(stored);
    return stored;
  } catch {
    clearStoredAudit();
    restoreBundledAudit();
    return null;
  }
}
