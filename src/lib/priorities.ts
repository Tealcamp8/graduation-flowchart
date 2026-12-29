import {
  SLOT_DEFS,
  courseRequirementTags,
  curriculumSignature,
  slotAllowedCodes,
} from "./curriculum";
import { PREREQS } from "./prereqs";

interface PriorityCache {
  signature: string;
  prereqScores: Map<string, number>;
}

let cache: PriorityCache | null = null;

/**
 * Courses that are prerequisites (directly or through a chain) for courses
 * allowed in required degree boxes. Each required target adds weight to its
 * prerequisites; closer prerequisites get a higher score.
 */
function buildPrereqScores(): Map<string, number> {
  const requiredTargets = new Set<string>();
  for (const def of SLOT_DEFS) {
    if (def.optional) continue;
    for (const code of slotAllowedCodes(def)) requiredTargets.add(code);
  }
  const scores = new Map<string, number>();
  for (const target of requiredTargets) {
    const visited = new Set<string>([target]);
    let frontier = [target];
    for (let depth = 1; depth <= 4; depth += 1) {
      const next: string[] = [];
      for (const course of frontier) {
        const rule = PREREQS[course];
        if (!rule) continue;
        for (const group of rule.groups) {
          for (const prereq of group.anyOf) {
            if (visited.has(prereq)) continue;
            visited.add(prereq);
            scores.set(prereq, (scores.get(prereq) ?? 0) + Math.max(1, 5 - depth));
            next.push(prereq);
          }
        }
      }
      frontier = next;
      if (frontier.length === 0) break;
    }
  }
  return scores;
}

function prereqScores(): Map<string, number> {
  const signature = curriculumSignature();
  if (!cache || cache.signature !== signature) {
    cache = { signature, prereqScores: buildPrereqScores() };
  }
  return cache.prereqScores;
}

/** True when this course is a prerequisite for a required course. */
export function isRequiredPrereq(code: string): boolean {
  return (prereqScores().get(code) ?? 0) > 0;
}

/** Higher means the course is a prerequisite for more or closer required courses. */
export function requiredPrereqScore(code: string): number {
  return prereqScores().get(code) ?? 0;
}

/** Number of requirement labels this course can satisfy. */
export function requirementCoverageCount(code: string): number {
  return courseRequirementTags(code).length;
}

/**
 * Shared priority score for bank options, smart fill and course sorting.
 * Prerequisites for required courses come first, then courses that fulfill
 * more requirements, then stronger prerequisite links.
 */
export function coursePriorityScore(code: string, extraRequirementCount = 0): number {
  const prereq = requiredPrereqScore(code);
  const requirements = Math.max(requirementCoverageCount(code), extraRequirementCount);
  return (prereq > 0 ? 1000 : 0) + requirements * 10 + Math.min(prereq, 9);
}
