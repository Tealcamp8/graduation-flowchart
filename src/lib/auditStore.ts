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

export interface AuditSourceLabel {
  name: string;
  kind: ReportKind;
}

export interface AuditOverride {
  version: 1;
  loadedAt: string;
  sources: AuditSourceLabel[];
  taken: TakenCourse[];
  pools: Record<string, string[]>;
}

export interface ParsedSource {
  id: string;
  name: string;
  report: ParsedReport;
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const BASE_TAKEN: TakenCourse[] = clone(AUDIT.taken);
const BASE_POOLS: Record<string, string[]> = clone(AUDIT.pools);
const BASE_META: AuditData["meta"] = clone(AUDIT.meta);

const BUNDLED_MINOR_TAKEN = BASE_TAKEN.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section === "minor");
const BUNDLED_MAJOR_TAKEN = BASE_TAKEN.filter((t) => TAKEN_LABELS[t.code]?.[0]?.section !== "minor");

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

/**
 * Build an effective data set from the parsed sources.
 * - Both reports present: both replace the bundled reports.
 * - Only one kind present: the other kind keeps the bundled data.
 */
export function buildAuditOverride(sources: ParsedSource[]): AuditOverride {
  const major = [...sources].reverse().find((s) => s.report.kind === "major");
  const minor = [...sources].reverse().find((s) => s.report.kind === "minor");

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

  const labels: AuditSourceLabel[] = [];
  if (major) labels.push({ name: major.name, kind: "major" });
  if (minor) labels.push({ name: minor.name, kind: "minor" });

  return {
    version: 1,
    loadedAt: new Date().toISOString(),
    sources: labels,
    taken,
    pools,
  };
}

/** Replace the in-memory audit data with a browser-built override. */
export function applyAuditOverride(override: AuditOverride): void {
  AUDIT.taken = clone(override.taken);
  AUDIT.pools = clone(override.pools);
  const catalogSources = BASE_META.sources.filter((s) => s.kind === "catalog");
  const uploadedKinds = new Set(override.sources.map((s) => s.kind));
  // Keep showing the bundled report for the kind the user did not upload.
  const remainingBundled = BASE_META.sources.filter(
    (s) => s.kind === "apas" && !uploadedKinds.has(s.program.includes("Minor") ? "minor" : "major"),
  );
  AUDIT.meta = {
    ...clone(BASE_META),
    generatedAt: override.loadedAt,
    note: "Bundled catalog with APAS data parsed in your browser from uploaded PDFs or pasted text. No AI involved.",
    sources: [
      ...override.sources.map((s) => ({
        file: s.name,
        kind: "apas",
        program: s.kind === "major" ? "Computer Engineering BSCpE" : "Arts in Media Minor",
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

function isAuditOverride(value: unknown): value is AuditOverride {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  if (v.version !== 1) return false;
  if (!Array.isArray(v.taken) || typeof v.pools !== "object" || v.pools === null) return false;
  if (!Array.isArray(v.sources)) return false;
  for (const row of v.taken) {
    if (typeof row !== "object" || row === null) return false;
    const r = row as Record<string, unknown>;
    if (typeof r.code !== "string" || typeof r.term !== "string") return false;
  }
  for (const list of Object.values(v.pools as Record<string, unknown>)) {
    if (!Array.isArray(list) || list.some((c) => typeof c !== "string")) return false;
  }
  const hasMajor = REQUIRED_MAJOR_POOLS.every((key) => Array.isArray((v.pools as Record<string, unknown>)[key]));
  const hasMinor = REQUIRED_MINOR_POOLS.every((key) => Array.isArray((v.pools as Record<string, unknown>)[key]));
  return hasMajor && hasMinor;
}

export function readStoredAudit(): AuditOverride | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(AUDIT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isAuditOverride(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStoredAudit(override: AuditOverride): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(override));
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
  const stored = readStoredAudit();
  if (stored) applyAuditOverride(stored);
  return stored;
}

