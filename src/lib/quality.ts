import { FIRST_PLAN_TERM, creditsOf } from "./curriculum";
import { termIndex, termsBetween } from "./terms";
import type { PlanState } from "./types";
import { evaluatePlan } from "./validate";
import type { PlanEvaluation } from "./validate";

/** Preferred load for balance scoring; keeps raised credit caps from packing terms. */
export const COMFORTABLE_TERM_LOAD = 15;
/** Rearrangement compaction stops adding to a term past this many credits. */
export const COMPACT_TERM_LOAD_CAP = 19;

/**
 * Shared plan-quality model. Every part is lower-is-better and the weights are
 * ordered so hard problems always beat soft preferences:
 *   unmet requirements > blocking errors > open boxes > warnings >
 *   finish term / gaps / term balance / extra credits.
 */
export interface PlanQuality {
  total: number;
  unmetCount: number;
  unmetPenalty: number;
  errorCount: number;
  errorPenalty: number;
  openBoxCount: number;
  openBoxPenalty: number;
  warningCount: number;
  warningPenalty: number;
  finishPenalty: number;
  gapPenalty: number;
  balancePenalty: number;
  positionPenalty: number;
  extraPenalty: number;
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function issueErrorWeight(
  state: PlanState,
  evaluation: PlanEvaluation,
  issue: PlanEvaluation["errors"][number],
): number {
  switch (issue.kind) {
    case "credits": {
      const term = issue.term ?? "";
      const load = evaluation.plannedCreditsByTerm[term] ?? 0;
      const excess = Math.max(0, load - state.inputs.maxCredits);
      return 90_000 + excess * 30_000;
    }
    case "duplicate":
      return 60_000;
    case "prereq":
      return 65_000;
    case "offering":
      return 55_000;
    case "summer":
      return 50_000;
    case "target": {
      const over = issue.term
        ? Math.max(0, termIndex(issue.term) - termIndex(state.inputs.expectedFinal))
        : 1;
      return 45_000 + over * 6_000;
    }
    default:
      return 50_000;
  }
}

/**
 * Score a state using an existing evaluation when the caller already has one.
 * Lower is better; equal scores keep the existing plan in rearrange/repair.
 */
export function evaluatePlanQuality(
  state: PlanState,
  evaluation: PlanEvaluation = evaluatePlan(state),
): PlanQuality {
  let unmetPenalty = 0;
  for (const result of evaluation.unmet) {
    unmetPenalty += 1_000_000 + Math.round((1 - clampProgress(result.progress)) * 200_000);
  }

  let errorPenalty = 0;
  for (const issue of evaluation.errors) {
    errorPenalty += issueErrorWeight(state, evaluation, issue);
  }

  const openBoxPenalty = evaluation.openBoxes * 25_000;
  const warningPenalty = evaluation.warnings.length * 400;
  const extraPenalty = state.extras.reduce(
    (sum, extra) => sum + 400 + creditsOf(extra.code) * 20,
    0,
  );

  const firstIdx = termIndex(FIRST_PLAN_TERM);
  const planned = evaluation.placed.planned;
  const termCredits = new Map<string, number>();
  let position = 0;
  for (const course of planned) {
    const credits = creditsOf(course.code);
    termCredits.set(course.term, (termCredits.get(course.term) ?? 0) + credits);
    position += credits * Math.max(0, course.termIdx - firstIdx);
  }

  let finishPenalty = 0;
  let gapPenalty = 0;
  let balancePenalty = 0;
  if (termCredits.size > 0) {
    const occupied = [...termCredits.keys()].sort((a, b) => termIndex(a) - termIndex(b));
    const lastTerm = occupied[occupied.length - 1];
    const lastIdx = termIndex(lastTerm);
    finishPenalty = Math.max(0, lastIdx - firstIdx) * 12_000;

    let gaps = 0;
    for (const term of termsBetween(FIRST_PLAN_TERM, lastTerm)) {
      if (!state.inputs.includeSummer && term.startsWith("SU")) continue;
      if (!termCredits.has(term)) gaps += 1;
    }
    gapPenalty = gaps * 5_000;

    const loads = [...termCredits.values()];
    // Compare against a comfortable 15-credit load (or the user's lower cap),
    // not the mean, so raising the cap does not make packed terms look ideal.
    const targetLoad = Math.min(state.inputs.maxCredits, COMFORTABLE_TERM_LOAD);
    const variance = loads.reduce((sum, value) => sum + (value - targetLoad) ** 2, 0);
    balancePenalty = Math.round(variance * 50);
  }

  const positionPenalty = Math.round(position * 160);
  const total =
    unmetPenalty +
    errorPenalty +
    openBoxPenalty +
    warningPenalty +
    finishPenalty +
    gapPenalty +
    balancePenalty +
    positionPenalty +
    extraPenalty;

  return {
    total,
    unmetCount: evaluation.unmet.length,
    unmetPenalty,
    errorCount: evaluation.errors.length,
    errorPenalty,
    openBoxCount: evaluation.openBoxes,
    openBoxPenalty,
    warningCount: evaluation.warnings.length,
    warningPenalty,
    finishPenalty,
    gapPenalty,
    balancePenalty,
    positionPenalty,
    extraPenalty,
  };
}

/** Lower-is-better shared score for whole-plan comparisons. */
export function planQualityScore(state: PlanState, evaluation?: PlanEvaluation): number {
  return evaluatePlanQuality(state, evaluation).total;
}
