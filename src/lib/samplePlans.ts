import samplePlansJson from "../data/samplePlans.json";

/** The directory page these plans were built from. */
export const UMD_SAMPLE_PLANS_SOURCE = "https://sampleplan.umn.edu/duluth-sample-plans";

export type SamplePlanSeason = "fall" | "spring" | "summer";

export interface SamplePlanRow {
  /** Normalized course code (e.g. "BIOL 1011"), or null for a placeholder row. */
  code: string | null;
  /** Course code for concrete rows, or the placeholder label (e.g. "LE Humanities"). */
  label: string;
  credits: number;
  /** Liberal education code(s) printed on the sheet, if any. */
  le: string;
}

export interface SamplePlanTerm {
  year: number;
  season: SamplePlanSeason;
  courses: SamplePlanRow[];
}

export interface UmdSamplePlan {
  id: string;
  title: string;
  college: string | null;
  totalCredits: number | null;
  sheet: string;
  terms: SamplePlanTerm[];
}

type RawCourse = [string, number, string?] | [null, string, number, string?];
type RawTerm = { year: number; season: SamplePlanSeason; courses: RawCourse[] };
type RawPlan = {
  id: string;
  title: string;
  college: string | null;
  totalCredits: number | null;
  sheet: string;
  terms: RawTerm[];
};
type RawFile = { source: string; generatedAt: string; plans: RawPlan[] };

const RAW = samplePlansJson as unknown as RawFile;

function decodeCourse(raw: RawCourse): SamplePlanRow {
  if (typeof raw[0] === "string") {
    return {
      code: raw[0],
      label: raw[0],
      credits: raw[1],
      le: typeof raw[2] === "string" ? raw[2] : "",
    };
  }
  return {
    code: null,
    label: raw[1],
    credits: raw[2],
    le: typeof raw[3] === "string" ? raw[3] : "",
  };
}

/** All UMD Duluth sample plans bundled from sampleplan.umn.edu. */
export const UMD_SAMPLE_PLANS: UmdSamplePlan[] = RAW.plans.map((plan) => ({
  id: plan.id,
  title: plan.title,
  college: plan.college,
  totalCredits: plan.totalCredits,
  sheet: plan.sheet,
  terms: plan.terms.map((term) => ({
    year: term.year,
    season: term.season,
    courses: term.courses.map(decodeCourse),
  })),
}));

export const UMD_SAMPLE_PLANS_GENERATED_AT = RAW.generatedAt;

/** Lowercase and strip degree punctuation so "B.Acc." and "BAcc" compare equal. */
export function normalizeProgramName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\bpre[-\s]?major\b/g, " ")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const DEGREE_RE = /\b(basc|bacc|bba|bfa|baa|bsw|bscpe|bsce|bsme|bsche|bsep|bsc|bs|ba)\b/;

function degreeToken(normalized: string): string | null {
  return DEGREE_RE.exec(normalized)?.[1] ?? null;
}

function tokensOf(normalized: string): Set<string> {
  return new Set(normalized.split(" ").filter(Boolean));
}

function hasVariant(name: string, variant: RegExp): boolean {
  return variant.test(name);
}

/**
 * Score how well an APAS program name (e.g. "Accounting BAcc - Pre-Major")
 * matches an official sample-plan title (e.g. "Accounting B.Acc.").
 */
export function scoreSamplePlanMatch(program: string, planTitle: string): number {
  const query = normalizeProgramName(program);
  const title = normalizeProgramName(planTitle);
  if (!query || !title) return 0;

  const queryDegree = degreeToken(query);
  const titleDegree = degreeToken(title);
  if (queryDegree && titleDegree && queryDegree !== titleDegree) return 0;

  const queryBase = normalizeProgramName(program.split(/\s+-\s+/)[0] ?? program);
  const titleBase = normalizeProgramName(planTitle.split(/\s+-\s+/)[0] ?? planTitle);

  let score = 0;
  if (query === title) score = 1000;
  else if (query === titleBase) score = 760;
  else if (queryBase === title) score = 720;
  else if (queryBase === titleBase) score = 640;
  else if (title.startsWith(`${query} `) || query.startsWith(`${title} `)) {
    score = 500 + Math.min(query.length, title.length) / 10;
  } else if (title.includes(query) || query.includes(title)) {
    score = 430 + Math.min(query.length, title.length) / 20;
  } else {
    const qTokens = tokensOf(query);
    const tTokens = tokensOf(title);
    let common = 0;
    for (const token of qTokens) if (tTokens.has(token)) common += 1;
    const union = new Set([...qTokens, ...tTokens]).size;
    const jaccard = union > 0 ? common / union : 0;
    if (jaccard >= 0.6) score = 320 + jaccard * 100;
  }
  if (score < 320) return 0;

  // Prefer the standard plan when the query does not ask for a special variant.
  const variants: { pattern: RegExp; penalty: number }[] = [
    { pattern: /\bstudy abroad\b/i, penalty: 140 },
    { pattern: /\btransfer\b/i, penalty: 110 },
    { pattern: /\bonline\b/i, penalty: 90 },
    { pattern: /\b2\s*yr\b|two[-\s]year/i, penalty: 70 },
  ];
  const titleSource = planTitle;
  for (const { pattern, penalty } of variants) {
    const inTitle = hasVariant(titleSource, pattern);
    const inQuery = hasVariant(program, pattern);
    if (inTitle && !inQuery) score -= penalty;
    if (!inTitle && inQuery) score -= penalty / 2;
  }
  // Slightly prefer a plan whose wording matches the query's full sub-plan.
  const commonTokens = [...tokensOf(query)].filter((t) => tokensOf(title).has(t)).length;
  score += commonTokens;
  return Math.max(0, score);
}

/**
 * Find the best official UMD Duluth sample plan for a parsed APAS program.
 * Returns null when no plan title is close enough.
 */
export function findSamplePlan(program: string): UmdSamplePlan | null {
  let best: UmdSamplePlan | null = null;
  let bestScore = 0;
  for (const plan of UMD_SAMPLE_PLANS) {
    const score = scoreSamplePlanMatch(program, plan.title);
    if (score > bestScore) {
      best = plan;
      bestScore = score;
    }
  }
  return bestScore >= 400 ? best : null;
}
