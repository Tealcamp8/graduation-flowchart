import {
  AUDIT,
  REQUIREMENTS,
  SLOT_BY_ID,
  SLOT_DEFS,
  TRANSFER_COLUMN,
  columnForTakenTerm,
  creditsOf,
  numberLevel,
  poolCodes,
  subjectOf,
  unionPools,
} from "./curriculum";
import type { RequirementDef } from "./curriculum";
import { isTermId, termIndex } from "./terms";
import type { PlanState, Section } from "./types";

export interface PlacedCourse {
  uid: string;
  code: string;
  /** Term id, or "TRANSFER" for transfer/AP credit. */
  term: string;
  /** Sortable term index; -1 for transfer credit. */
  termIdx: number;
  taken: boolean;
  inProgress: boolean;
  slotId?: string;
  extraId?: string;
}

export interface PlacedIndex {
  /** Every course in the plan: locked (taken) + planned. Sorted by term. */
  all: PlacedCourse[];
  taken: PlacedCourse[];
  planned: PlacedCourse[];
  byCode: Map<string, PlacedCourse[]>;
}

export interface RequirementResult {
  def: RequirementDef;
  satisfied: boolean;
  matched: string[];
  statusText: string;
  /** 0..1 completion fraction for progress bars. */
  progress: number;
}

const KD_POOLS = {
  fa: ["FINEARTS2:0", "FINEARTS2:1"],
  hum: ["HUMAN:0"],
  ss: ["SOCSCI:0"],
  ns: ["NATSCI2:0", "NATSCILAB:0"],
} as const;

/** Taken courses APAS already counts toward the Knowledge Domain total. */
const KD_BASE: { code: string; category: keyof typeof KD_POOLS }[] = [
  { code: "BIOL 1001", category: "ns" },
  { code: "EES 1130", category: "ns" },
  { code: "POL 1011", category: "ss" },
];

const EE_POOLS = { cat1: "MELE-CPE:0", cat2: "MELE-CPE:1", cat3: "MELE-CPE:2" } as const;
const MINOR_POOLS = ["NCOREARTM:0", "NELE1ARTM:0", "NELE2ARTM:0", "NRES-ARTM:0"];

export function buildPlaced(state: PlanState): PlacedIndex {
  const taken: PlacedCourse[] = AUDIT.taken.map((t) => {
    const col = columnForTakenTerm(t.term);
    return {
      uid: `taken:${t.code}`,
      code: t.code,
      term: col,
      termIdx: col === TRANSFER_COLUMN ? -1 : termIndex(col),
      taken: true,
      inProgress: t.inProgress,
    };
  });

  const planned: PlacedCourse[] = [];
  for (const def of SLOT_DEFS) {
    const st = state.slots[def.id];
    if (!st || st.hidden || !st.course || !isTermId(st.term)) continue;
    planned.push({
      uid: `slot:${def.id}`,
      code: st.course,
      term: st.term,
      termIdx: termIndex(st.term),
      taken: false,
      inProgress: false,
      slotId: def.id,
    });
  }
  for (const ex of state.extras) {
    if (!isTermId(ex.term)) continue;
    planned.push({
      uid: `extra:${ex.id}`,
      code: ex.code,
      term: ex.term,
      termIdx: termIndex(ex.term),
      taken: false,
      inProgress: false,
      extraId: ex.id,
    });
  }

  planned.sort((a, b) => a.termIdx - b.termIdx || a.uid.localeCompare(b.uid));

  const all = [...taken, ...planned].sort(
    (a, b) => a.termIdx - b.termIdx || Number(a.taken) - Number(b.taken) || a.code.localeCompare(b.code),
  );

  const byCode = new Map<string, PlacedCourse[]>();
  for (const p of all) {
    const arr = byCode.get(p.code);
    if (arr) arr.push(p);
    else byCode.set(p.code, [p]);
  }
  return { all, taken, planned, byCode };
}

function uniqueCodes(courses: PlacedCourse[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of courses) {
    if (!seen.has(c.code)) {
      seen.add(c.code);
      out.push(c.code);
    }
  }
  return out;
}

function evaluatePoolRequirement(def: RequirementDef, placed: PlacedIndex): RequirementResult {
  const allowed = new Set<string>([
    ...(def.poolKeys ? unionPools(def.poolKeys) : []),
    ...(def.codes ?? []),
  ]);
  const matched = uniqueCodes(
    placed.all.filter((p) => {
      if (!allowed.has(p.code)) return false;
      if (def.excludeSubjects?.includes(subjectOf(p.code))) return false;
      return true;
    }),
  );
  const count = def.count ?? 1;
  const noun = count === 1 ? "course" : "courses";
  const credits = matched.reduce((sum, code) => sum + creditsOf(code), 0);
  const allKnown = matched.every((code) => {
    const info = AUDIT.catalog[code];
    return Boolean(info && typeof info.credits === "number") || AUDIT.taken.some((t) => t.code === code);
  });
  const countMet = matched.length >= count;
  const creditMet =
    def.minCredits === undefined ||
    credits >= def.minCredits ||
    (!allKnown && matched.length > 0 && def.count !== undefined);
  const satisfied = countMet && creditMet;
  let statusText: string;
  if (satisfied) {
    statusText =
      def.minCredits !== undefined && def.count === undefined
        ? `Met · ${credits} cr`
        : matched.length === 1
          ? `Met by ${matched[0]}`
          : `Met by ${matched.length} courses`;
  } else if (def.minCredits !== undefined && def.count === undefined && matched.length > 0) {
    statusText = `${credits} of ${def.minCredits} cr`;
  } else if (matched.length === 0) {
    statusText =
      def.minCredits !== undefined && def.count === undefined
        ? `Needs ${def.minCredits} credits from the list`
        : `Needs ${count} ${noun} from the list`;
  } else if (!countMet) {
    statusText = `${matched.length} of ${count} ${noun} placed`;
  } else {
    statusText = `${credits} of ${def.minCredits} cr`;
  }
  const progress =
    def.minCredits !== undefined && def.count === undefined
      ? Math.min(1, credits / def.minCredits)
      : Math.min(1, matched.length / count) * (creditMet ? 1 : 0.5);
  return {
    def,
    satisfied,
    matched,
    statusText,
    progress,
  };
}

function evaluateKdTotal(def: RequirementDef, placed: PlacedIndex): RequirementResult {
  const used = new Set<string>();
  const perCategory: Record<keyof typeof KD_POOLS, string[]> = { ns: [], ss: [], fa: [], hum: [] };
  const chosen: string[] = [];

  const addToCategory = (category: keyof typeof KD_POOLS, candidates: string[]) => {
    const subjects = new Set<string>();
    for (const code of candidates) {
      if (used.has(code)) continue;
      const subject = subjectOf(code);
      if (subjects.has(subject)) continue;
      subjects.add(subject);
      used.add(code);
      perCategory[category].push(code);
      chosen.push(code);
      if (perCategory[category].length >= 2) break;
    }
  };

  // 1. Base taken courses (APAS maps them to a category even though they are
  //    not in the current Select-from lists).
  for (const category of ["ns", "ss"] as const) {
    const baseCodes = KD_BASE.filter((b) => b.category === category)
      .map((b) => b.code)
      .filter((code) => placed.byCode.has(code));
    addToCategory(category, baseCodes);
  }

  // 2. Pool courses in plan order.
  for (const category of ["ns", "ss", "fa", "hum"] as const) {
    const pools = KD_POOLS[category];
    const allowed = new Set(unionPools([...pools]));
    const candidates = uniqueCodes(placed.all.filter((p) => allowed.has(p.code)));
    addToCategory(category, candidates);
  }

  const totalCount = chosen.length;
  const totalCredits = chosen.reduce((sum, code) => sum + creditsOf(code), 0);
  const satisfied = totalCount >= 6 && totalCredits >= 18;
  const statusText = satisfied
    ? `Met · ${totalCount} courses, ${totalCredits} cr`
    : `${totalCount} of 6 courses · ${totalCredits} of 18 cr`;
  return {
    def,
    satisfied,
    matched: chosen,
    statusText,
    progress: Math.min(1, Math.min(totalCount / 6, totalCredits / 18)),
  };
}

function evaluateEeElectives(def: RequirementDef, placed: PlacedIndex): RequirementResult {
  const cat1 = new Set(poolCodes(EE_POOLS.cat1));
  const cat2 = new Set(poolCodes(EE_POOLS.cat2));
  const cat3 = new Set(poolCodes(EE_POOLS.cat3));
  const codes = uniqueCodes(placed.all).filter((c) => cat1.has(c) || cat2.has(c) || cat3.has(c));
  let c1 = 0;
  let c2 = 0;
  let total = 0;
  for (const code of codes) {
    const cr = creditsOf(code);
    total += cr;
    if (cat1.has(code)) c1 += cr;
    else if (cat2.has(code)) c2 += cr;
  }
  const satisfied = total >= 19 && c1 >= 6 && c2 >= 6;
  const statusText = `${total} of 19 cr · Cat 1: ${c1} / 6 · Cat 2: ${c2} / 6`;
  return {
    def,
    satisfied,
    matched: codes,
    statusText,
    progress: Math.min(1, Math.min(total / 19, c1 / 6, c2 / 6)),
  };
}

function evaluateSeniorDesign(def: RequirementDef, placed: PlacedIndex): RequirementResult {
  const has = (code: string) => placed.byCode.has(code);
  const has4951 = has("EE 4951");
  const has4899 = has("EE 4899");
  const has4999 = has("EE 4999");
  const matched: string[] = [];
  let satisfied = false;
  if (has4951) {
    matched.push("EE 4951");
    satisfied = true;
  } else if (has4899 && has4999) {
    matched.push("EE 4899", "EE 4999");
    satisfied = true;
  } else {
    if (has4899) matched.push("EE 4899");
    if (has4999) matched.push("EE 4999");
  }
  const complete = (has4899 ? 1 : 0) + (has4999 ? 1 : 0);
  const statusText = satisfied
    ? has4951 && !has4899 && !has4999
      ? "Met by EE 4951"
      : "Met by EE 4899 + EE 4999"
    : `${complete} of 2 courses (or EE 4951)`;
  return {
    def,
    satisfied,
    matched,
    statusText,
    progress: satisfied ? 1 : has4951 ? 1 : complete / 2,
  };
}

function evaluateMinorUpper(def: RequirementDef, placed: PlacedIndex): RequirementResult {
  const allowed = new Set(unionPools(MINOR_POOLS));
  const matched = uniqueCodes(
    placed.all.filter((p) => allowed.has(p.code) && numberLevel(p.code) >= 3000),
  );
  const credits = matched.reduce((sum, code) => sum + creditsOf(code), 0);
  const satisfied = credits >= 3;
  return {
    def,
    satisfied,
    matched,
    statusText: satisfied
      ? `Met · ${credits} cr upper-division`
      : `${credits} of 3 cr upper-division`,
    progress: Math.min(1, credits / 3),
  };
}

/** Evaluate every degree requirement against all taken + planned courses. */
export function evaluateRequirements(
  state: PlanState,
  placed: PlacedIndex = buildPlaced(state),
): RequirementResult[] {
  return REQUIREMENTS.map((def) => {
    switch (def.kind) {
      case "pool":
        return evaluatePoolRequirement(def, placed);
      case "kdTotal":
        return evaluateKdTotal(def, placed);
      case "eeElectives":
        return evaluateEeElectives(def, placed);
      case "seniorDesign":
        return evaluateSeniorDesign(def, placed);
      case "minorUpper":
        return evaluateMinorUpper(def, placed);
    }
  });
}

export interface AlsoTag {
  section: Section;
  label: string;
}

/**
 * Outer-box "also" chips, derived from the coverage result instead of being
 * hard-coded on the template slot. A one-course requirement that is met by a
 * course sitting in a different requirement's box is credited to the first
 * such planned course, so chips stay truthful when a course is swapped.
 */
export function computeAlsoTags(
  state: PlanState,
  placed: PlacedIndex,
  results: RequirementResult[],
): Record<string, AlsoTag[]> {
  const slotReq = new Map<string, string>();
  for (const p of placed.planned) {
    if (!p.slotId) continue;
    const def = SLOT_BY_ID[p.slotId];
    const st = state.slots[p.slotId];
    if (def && st && !st.hidden) slotReq.set(p.uid, def.requirementId);
  }
  const out: Record<string, AlsoTag[]> = {};
  for (const res of results) {
    const def = res.def;
    if (!res.satisfied || def.kind !== "pool" || (def.count ?? 1) !== 1) continue;
    const matched = new Set(res.matched);
    const owner = placed.planned.find(
      (p) => slotReq.has(p.uid) && slotReq.get(p.uid) !== def.id && matched.has(p.code),
    );
    if (!owner) continue;
    const list = out[owner.uid] ?? (out[owner.uid] = []);
    if (!list.some((t) => t.section === def.section && t.label === def.label)) {
      list.push({ section: def.section, label: def.label });
    }
  }
  return out;
}
