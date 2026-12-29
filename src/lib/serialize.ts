import {
  DEFAULT_INPUTS,
  FIRST_PLAN_TERM,
  SLOT_DEFS,
  bundledSlotDefs,
  curatedMajorSlotDefsFor,
  genericSlotDefsFor,
} from "./curriculum";
import type { SlotDef } from "./curriculum";
import { auditPayloadForSave, parseAuditPayload } from "./auditStore";
import type { AuditOverride } from "./auditStore";
import { defaultSlotState, STATE_VERSION } from "./state";
import { isTermId, termIndex } from "./terms";
import { compress, decompress } from "./haMr/compress.js";
import { outputAlphabetEmoji } from "./haMr/alphabets.js";
import type { ExtraCourse, PlanInputs, PlanState, SlotState } from "./types";

export const SEED_PREFIX = "GF1.";
export const EMOJI_SEED_PREFIX = "GF2.";
const EMOJI_URL_PREFIX = "https://gradflow.app/s/";
const CODE_RE = /^[A-Z]{2,5} \d{3,4}[A-Z]?$/;

// ha.mr's full emoji alphabet has multi-codepoint entries whose suffixes overlap.
// Keep single-codepoint emojis so every encoded string decodes without ambiguity.
const EMOJI_SEED_ALPHABET = outputAlphabetEmoji.filter(
  (glyph) => Array.from(glyph).length === 1 && !/\p{Emoji_Modifier}/u.test(glyph),
);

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
  /** Saved APAS reports (major/minor), when an uploaded override is active. */
  u?: unknown;
}

interface DecodedPlan {
  state: PlanState;
  audit: AuditOverride | null;
}

function toCompact(state: PlanState, audit: AuditOverride | null = null): CompactPayload {
  const slotDefs = audit ? slotDefsForAudit(audit) : SLOT_DEFS;
  const s: Record<string, [string | null, string, number]> = {};
  for (const def of slotDefs) {
    const st = state.slots[def.id];
    if (!st) continue;
    s[def.id] = [st.course, st.term, st.autoHidden ? 2 : st.hidden ? 1 : 0];
  }
  const payload: CompactPayload = {
    a: 1,
    i: [state.inputs.expectedFinal, state.inputs.maxCredits, state.inputs.includeSummer ? 1 : 0],
    s,
    x: state.extras.map((e) => [e.code, e.term]),
    b: state.bank,
  };
  if (audit) payload.u = auditPayloadForSave(audit);
  return payload;
}

function encodeBaseSeed(state: PlanState, audit: AuditOverride | null = null): string {
  const json = JSON.stringify(toCompact(state, audit));
  const bytes = new TextEncoder().encode(json);
  return SEED_PREFIX + bytesToBase64Url(bytes);
}

/** Decode a legacy "GF1." base64url seed or a "GF2." emoji seed payload. */
function decodeBaseSeed(seed: string): DecodedPlan {
  const bytes = base64UrlToBytes(seed);
  const json = new TextDecoder().decode(bytes);
  return decodeCompactPayload(JSON.parse(json));
}

/** Compressed emoji seed code: "GF2." + ha.mr emoji payload. */
export function encodeSeed(state: PlanState, audit: AuditOverride | null = null): string {
  const url = EMOJI_URL_PREFIX + encodeBaseSeed(state, audit);
  return EMOJI_SEED_PREFIX + compress(url, EMOJI_SEED_ALPHABET);
}

function decodeEmojiSeed(payload: string): DecodedPlan {
  const url = decompress(payload, EMOJI_SEED_ALPHABET);
  const basePrefix = EMOJI_URL_PREFIX + SEED_PREFIX;
  if (!url.startsWith(basePrefix)) throw new Error("Unsupported seed code version.");
  return decodeBaseSeed(url.slice(basePrefix.length));
}

/** Human-readable JSON plan file (pretty printed, safe to edit by hand). */
export function exportPlanFile(state: PlanState, audit: AuditOverride | null = null): string {
  const payload: Record<string, unknown> = {
    app: "gradflow",
    version: STATE_VERSION,
    savedAt: new Date().toISOString(),
    inputs: state.inputs,
    slots: state.slots,
    extras: state.extras,
    bank: state.bank,
  };
  if (audit) payload.audit = auditPayloadForSave(audit);
  return JSON.stringify(payload, null, 2);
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

function cleanTerm(value: unknown, fallback: string): string {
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
  slotDefs: SlotDef[] = SLOT_DEFS,
): PlanState {
  const slots: Record<string, SlotState> = defaultSlotState(slotDefs);
  for (const def of slotDefs) {
    const st = slotEntries.get(def.id);
    if (!st) continue;
    const hidden = Boolean(st.hidden) && st.course === null;
    const autoHidden = Boolean(st.autoHidden) && hidden;
    slots[def.id] = {
      course: st.course,
      term: st.term,
      ...(hidden ? { hidden: true } : {}),
      ...(autoHidden ? { autoHidden: true } : {}),
    };
  }
  const extras: ExtraCourse[] = extrasIn.map((e, index) => ({
    id: `x${index + 1}`,
    code: e.code,
    term: e.term,
  }));
  return { version: STATE_VERSION, inputs, slots, extras, bank };
}

function extractAudit(rawAudit: unknown, where: string): AuditOverride | null {
  if (rawAudit === undefined || rawAudit === null) return null;
  const override = parseAuditPayload(rawAudit);
  if (!override) throw new Error(`The APAS data in this ${where} is damaged or incomplete.`);
  return override;
}

function slotDefsForAudit(override: AuditOverride | null, fallbackSlotDefs?: SlotDef[]): SlotDef[] {
  if (override) {
    if (override.generic) {
      if (override.generic.curatedMajor) {
        return curatedMajorSlotDefsFor(override.generic.requirements, override.taken, override.pools);
      }
      return genericSlotDefsFor(override.generic.requirements, override.taken, override.pools);
    }
    return bundledSlotDefs();
  }
  return fallbackSlotDefs ?? bundledSlotDefs();
}

function decodeCompact(payload: unknown, slotDefs: SlotDef[]): PlanState {
  if (!isRecord(payload) || payload.a !== 1) throw new Error("Unsupported seed code version.");
  const i = payload.i;
  if (!Array.isArray(i)) throw new Error("Seed code is missing plan inputs.");
  const inputs = cleanInputs(i[0], i[1], i[2]);

  const slotEntries = new Map<string, SlotState>();
  if (isRecord(payload.s)) {
    for (const def of slotDefs) {
      const raw = payload.s[def.id];
      if (!Array.isArray(raw)) continue;
      const course = raw[0] === null || raw[0] === undefined ? null : cleanCode(raw[0]);
      slotEntries.set(def.id, {
        course,
        term: cleanTerm(raw[1], def.defaultTerm),
        hidden: raw[2] === 1 || raw[2] === 2 || raw[2] === true,
        autoHidden: raw[2] === 2,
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
  return buildState(inputs, slotEntries, extrasIn, cleanBank(payload.b), slotDefs);
}

function decodeCompactPayload(payload: unknown, fallbackSlotDefs?: SlotDef[]): DecodedPlan {
  const override = extractAudit(isRecord(payload) ? payload.u : undefined, "seed code");
  return { state: decodeCompact(payload, slotDefsForAudit(override, fallbackSlotDefs)), audit: override };
}

function decodeFile(payload: unknown, slotDefs: SlotDef[]): PlanState {
  if (!isRecord(payload)) throw new Error("Plan file is not a JSON object.");
  if (payload.app !== "gradflow") {
    throw new Error("This JSON file is not a GradFlow plan.");
  }
  const sourceInputs = isRecord(payload.inputs) ? payload.inputs : {};
  const inputs = cleanInputs(sourceInputs.expectedFinal, sourceInputs.maxCredits, sourceInputs.includeSummer);

  const slotEntries = new Map<string, SlotState>();
  if (isRecord(payload.slots)) {
    for (const def of slotDefs) {
      const raw = payload.slots[def.id];
      if (!isRecord(raw)) continue;
      const course = raw.course === null || raw.course === undefined ? null : cleanCode(raw.course);
      slotEntries.set(def.id, {
        course,
        term: cleanTerm(raw.term, def.defaultTerm),
        hidden: raw.hidden === true || raw.autoHidden === true,
        autoHidden: raw.autoHidden === true,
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
  return buildState(inputs, slotEntries, extrasIn, cleanBank(payload.bank), slotDefs);
}

function decodePlanFile(payload: unknown, fallbackSlotDefs?: SlotDef[]): DecodedPlan {
  if (!isRecord(payload)) throw new Error("Plan file is not a JSON object.");
  if (payload.app !== "gradflow") {
    throw new Error("This JSON file is not a GradFlow plan.");
  }
  const override = extractAudit(payload.audit, "plan file");
  return { state: decodeFile(payload, slotDefsForAudit(override, fallbackSlotDefs)), audit: override };
}

export type DecodeResult =
  | { ok: true; state: PlanState; audit: AuditOverride | null }
  | { ok: false; error: string };

/**
 * Decode a seed code, a seed with a prefix, or a saved JSON plan file.
 * Saved APAS data is rebuilt and returned with the plan. When a saved plan has
 * no APAS data, fallbackSlotDefs (used for localStorage) or the bundled
 * curriculum defines the slots.
 */
export function decodePlan(text: string, fallbackSlotDefs?: SlotDef[]): DecodeResult {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return { ok: false, error: "Paste a seed code or plan file first." };
  try {
    const emojiIndex = trimmed.indexOf(EMOJI_SEED_PREFIX);
    if (emojiIndex !== -1 && !trimmed.startsWith("{")) {
      const payload = trimmed.slice(emojiIndex + EMOJI_SEED_PREFIX.length).split(/\s+/)[0] ?? "";
      if (!payload) {
        return {
          ok: false,
          error: "That emoji seed code is damaged or incomplete. Copy the whole code and try again.",
        };
      }
      try {
        const decoded = decodeEmojiSeed(payload);
        return { ok: true, state: decoded.state, audit: decoded.audit };
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.startsWith("Unsupported seed code") || err.message.startsWith("The APAS data"))
        ) {
          return { ok: false, error: err.message };
        }
        return {
          ok: false,
          error: "That emoji seed code is damaged or incomplete. Copy the whole code and try again.",
        };
      }
    }
    const seedIndex = trimmed.indexOf(SEED_PREFIX);
    const looksLikeSeed = seedIndex !== -1 && !trimmed.startsWith("{");
    if (looksLikeSeed) {
      const seed = trimmed.slice(seedIndex + SEED_PREFIX.length).split(/\s+/)[0] ?? "";
      try {
        const decoded = decodeBaseSeed(seed);
        return { ok: true, state: decoded.state, audit: decoded.audit };
      } catch (err) {
        if (
          err instanceof Error &&
          (err.message.startsWith("Unsupported seed code") || err.message.startsWith("The APAS data"))
        ) {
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
      return { ok: false, error: "That is not a seed code (starts with GF2. or GF1.) or a valid JSON plan file." };
    }
    if (isRecord(parsed) && parsed.a === 1) {
      const decoded = decodeCompactPayload(parsed, fallbackSlotDefs);
      return { ok: true, state: decoded.state, audit: decoded.audit };
    }
    const decoded = decodePlanFile(parsed, fallbackSlotDefs);
    return { ok: true, state: decoded.state, audit: decoded.audit };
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
