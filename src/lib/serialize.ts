import {
  DEFAULT_INPUTS,
  FIRST_PLAN_TERM,
  SLOT_BY_ID,
  SLOT_DEFS,
} from "./curriculum";
import { defaultSlotState, STATE_VERSION } from "./state";
import { isTermId, termIndex } from "./terms";
import type { ExtraCourse, PlanInputs, PlanState, SlotState } from "./types";

export const SEED_PREFIX = "GF1.";
const CODE_RE = /^[A-Z]{2,5} \d{3,4}[A-Z]?$/;

// ---------------------------------------------------------------------------
// Base64url helpers that work in browsers, Bun, and Node-like runtimes.
// ---------------------------------------------------------------------------
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = btoa(binary);
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------
interface CompactPayload {
  a: 1;
  i: [string, number, number];
  s: Record<string, [string | null, string, number]>;
  x: [string, string][];
  b: string[];
}

function toCompact(state: PlanState): CompactPayload {
  const s: Record<string, [string | null, string, number]> = {};
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st) continue;
    s[def.id] = [st.course, st.term, st.hidden ? 1 : 0];
  }
  return {
    a: 1,
    i: [state.inputs.expectedFinal, state.inputs.maxCredits, state.inputs.includeSummer ? 1 : 0],
    s,
    x: state.extras.map((e) => [e.code, e.term]),
    b: state.bank,
  };
}

/** Compact seed code: "GF1." + base64url of the compact JSON payload. */
export function encodeSeed(state: PlanState): string {
  const json = JSON.stringify(toCompact(state));
  const bytes = new TextEncoder().encode(json);
  return SEED_PREFIX + bytesToBase64Url(bytes);
}

/** Human-readable JSON plan file (pretty printed, safe to edit by hand). */
export function exportPlanFile(state: PlanState): string {
  return JSON.stringify(
    {
      app: "gradflow",
      version: STATE_VERSION,
      savedAt: new Date().toISOString(),
      inputs: state.inputs,
      slots: state.slots,
      extras: state.extras,
      bank: state.bank,
    },
    null,
    2,
  );
}

// ---------------------------------------------------------------------------
// Decoding / validation
// ---------------------------------------------------------------------------
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase().replace(/\s+/g, " ");
  return CODE_RE.test(code) ? code : null;
}

function cleanTerm(value: unknown, slotId: string): string {
  const def = SLOT_BY_ID[slotId];
  const fallback = def?.defaultTerm ?? FIRST_PLAN_TERM;
  return cleanTermOrNull(value) ?? fallback;
}

function cleanTermOrNull(value: unknown): string | null {
  if (typeof value !== "string" || !isTermId(value)) return null;
  if (termIndex(value) < termIndex(FIRST_PLAN_TERM)) return null;
  if (termIndex(value) > termIndex("F2040")) return null;
  return value;
}

function cleanBank(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of value) {
    if (out.length >= 120) break;
    const code = cleanCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push(code);
  }
  return out;
}

function cleanInputs(expectedFinal: unknown, maxCredits: unknown, includeSummer: unknown): PlanInputs {
  let expected = typeof expectedFinal === "string" && isTermId(expectedFinal) ? expectedFinal : DEFAULT_INPUTS.expectedFinal;
  if (termIndex(expected) < termIndex("SP2028") || termIndex(expected) > termIndex("F2040")) {
    expected = DEFAULT_INPUTS.expectedFinal;
  }
  const n = Number(maxCredits);
  const credits = Number.isFinite(n) ? Math.min(30, Math.max(1, Math.round(n))) : DEFAULT_INPUTS.maxCredits;
  return {
    expectedFinal: expected,
    maxCredits: credits,
    includeSummer: includeSummer === true || includeSummer === 1 || includeSummer === "1",
  };
}

function buildState(
  inputs: PlanInputs,
  slotEntries: Map<string, SlotState>,
  extrasIn: { code: string; term: string }[],
  bank: string[] = [],
): PlanState {
  const slots: Record<string, SlotState> = defaultSlotState();
  for (const def of SLOT_DEFS) {
    const st = slotEntries.get(def.id);
    if (!st) continue;
    const hidden = Boolean(st.hidden) && st.course === null;
    slots[def.id] = { course: st.course, term: st.term, ...(hidden ? { hidden: true } : {}) };
  }
  const extras: ExtraCourse[] = extrasIn.map((e, index) => ({
    id: `x${index + 1}`,
    code: e.code,
    term: e.term,
  }));
  return { version: STATE_VERSION, inputs, slots, extras, bank };
}

function decodeCompact(payload: unknown): PlanState {
  if (!isRecord(payload) || payload.a !== 1) throw new Error("Unsupported seed code version.");
  const i = payload.i;
  if (!Array.isArray(i)) throw new Error("Seed code is missing plan inputs.");
  const inputs = cleanInputs(i[0], i[1], i[2]);

  const slotEntries = new Map<string, SlotState>();
  if (isRecord(payload.s)) {
    for (const def of SLOT_DEFS) {
      const raw = payload.s[def.id];
      if (!Array.isArray(raw)) continue;
      const course = raw[0] === null || raw[0] === undefined ? null : cleanCode(raw[0]);
      slotEntries.set(def.id, {
        course,
        term: cleanTerm(raw[1], def.id),
        hidden: raw[2] === 1 || raw[2] === true,
      });
    }
  }

  const extrasIn: { code: string; term: string }[] = [];
  if (Array.isArray(payload.x)) {
    for (const raw of payload.x) {
      if (!Array.isArray(raw) || extrasIn.length >= 60) continue;
      const code = cleanCode(raw[0]);
      if (!code) continue;
      const term = cleanTermOrNull(raw[1]);
      if (!term) continue;
      extrasIn.push({ code, term });
    }
  }
  return buildState(inputs, slotEntries, extrasIn, cleanBank(payload.b));
}

function decodeFile(payload: unknown): PlanState {
  if (!isRecord(payload)) throw new Error("Plan file is not a JSON object.");
  if (payload.app !== "gradflow") {
    throw new Error("This JSON file is not a GradFlow plan.");
  }
  const sourceInputs = isRecord(payload.inputs) ? payload.inputs : {};
  const inputs = cleanInputs(sourceInputs.expectedFinal, sourceInputs.maxCredits, sourceInputs.includeSummer);

  const slotEntries = new Map<string, SlotState>();
  if (isRecord(payload.slots)) {
    for (const def of SLOT_DEFS) {
      const raw = payload.slots[def.id];
      if (!isRecord(raw)) continue;
      const course = raw.course === null || raw.course === undefined ? null : cleanCode(raw.course);
      slotEntries.set(def.id, {
        course,
        term: cleanTerm(raw.term, def.id),
        hidden: raw.hidden === true,
      });
    }
  }

  const extrasIn: { code: string; term: string }[] = [];
  if (Array.isArray(payload.extras)) {
    for (const raw of payload.extras) {
      if (!isRecord(raw) || extrasIn.length >= 60) continue;
      const code = cleanCode(raw.code);
      if (!code) continue;
      const term = cleanTermOrNull(raw.term);
      if (!term) continue;
      extrasIn.push({ code, term });
    }
  }
  return buildState(inputs, slotEntries, extrasIn, cleanBank(payload.bank));
}

export type DecodeResult = { ok: true; state: PlanState } | { ok: false; error: string };

/** Decode a seed code, a seed with a prefix, or a saved JSON plan file. */
export function decodePlan(text: string): DecodeResult {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { ok: false, error: "Paste a seed code or plan file first." };
  try {
    const seedIndex = trimmed.indexOf(SEED_PREFIX);
    const looksLikeSeed = seedIndex !== -1 && !trimmed.startsWith("{");
    if (looksLikeSeed) {
      const seed = trimmed.slice(seedIndex + SEED_PREFIX.length).split(/\s+/)[0] ?? "";
      try {
        const bytes = base64UrlToBytes(seed);
        const json = new TextDecoder().decode(bytes);
        return { ok: true, state: decodeCompact(JSON.parse(json)) };
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("Unsupported seed code")) {
          return { ok: false, error: err.message };
        }
        return {
          ok: false,
          error: "That seed code is damaged or incomplete. Copy the whole code and try again.",
        };
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { ok: false, error: "That is not a seed code (starts with GF1.) or a valid JSON plan file." };
    }
    if (isRecord(parsed) && parsed.a === 1) return { ok: true, state: decodeCompact(parsed) };
    return { ok: true, state: decodeFile(parsed) };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not read the plan.";
    return { ok: false, error: message };
  }
}

/** Round-trip helper used by tests and localStorage persistence. */
export function toStorageJson(state: PlanState): string {
  return JSON.stringify({
    app: "gradflow",
    version: STATE_VERSION,
    inputs: state.inputs,
    slots: state.slots,
    extras: state.extras,
    bank: state.bank,
  });
}
