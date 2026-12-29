import { availabilityCompactText, availabilityFor, availabilityTerms, SCHEDULE_BUILDER } from "./availability";
import type { ScheduleBuilderData } from "./availability";
import { courseInfo, subjectOf } from "./curriculum";
import { termLabel } from "./terms";
import { coursePriorityScore } from "./priorities";
import { offeringAllowsTerm } from "./validate";

export type AvailabilityFilter = "all" | "offered" | "open" | "waitlist" | "no-open" | "not-offered";
export type DeliveryFilter = "all" | "online" | "in-person" | "not-online";
export type CourseSort = "priority" | "default" | "availability" | "discipline" | "level";

const STANDARD_LEVELS = ["1000", "2000", "3000", "4000", "5000", "6000", "7000", "8000", "9000"] as const;
export type CourseLevel = "all" | (typeof STANDARD_LEVELS)[number] | "other";

export type AvailabilityScope =
  | { kind: "term"; term: string; covered: boolean }
  | { kind: "published" };

export interface AvailabilityFilterOption {
  value: AvailabilityFilter;
  label: string;
}

/** Scope for the availability filters: one exact term, a catalog term, or published terms. */
export function availabilityScopeForTerm(
  term: string | null,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): AvailabilityScope {
  if (!term) return { kind: "published" };
  return { kind: "term", term, covered: Boolean(data.terms[term]) };
}

export const PUBLISHED_AVAILABILITY_SCOPE: AvailabilityScope = { kind: "published" };

function termAllows(code: string, term: string, data: ScheduleBuilderData): boolean | null {
  const exact = availabilityFor(code, term, data);
  if (exact) return exact.offered;
  return offeringAllowsTerm(courseInfo(code).offered, term);
}

function publishedStates(code: string, data: ScheduleBuilderData) {
  const states = availabilityTerms(data)
    .map((term) => availabilityFor(code, term, data))
    .filter((info): info is NonNullable<typeof info> => info !== null);
  const offeredStates = states.filter((info) => info.offered);
  const open = offeredStates.reduce((sum, info) => sum + info.open, 0);
  const waitlistedOnly = offeredStates.some((info) => info.open === 0 && info.waitlist > 0);
  const waitlist = offeredStates.reduce((sum, info) => sum + info.waitlist, 0);
  const online = offeredStates.reduce((sum, info) => sum + (info.online ?? 0), 0);
  const inPerson = offeredStates.reduce((sum, info) => sum + (info.inPerson ?? 0), 0);
  return {
    anyOffered: offeredStates.length > 0,
    open,
    waitlistedOnly,
    waitlist,
    anyOfferedNoOpen: offeredStates.some((info) => info.open === 0),
    anyOnline: offeredStates.some((info) => (info.online ?? 0) > 0),
    anyInPerson: offeredStates.some((info) => (info.inPerson ?? 0) > 0),
    online,
    inPerson,
  };
}

/** Filter options with labels that match the current picker context. */
export function availabilityFilterOptions(scope: AvailabilityScope): AvailabilityFilterOption[] {
  if (scope.kind === "term" && scope.covered) {
    const label = termLabel(scope.term);
    return [
      { value: "all", label: "All availability" },
      { value: "offered", label: `Offered in ${label}` },
      { value: "open", label: `Open sections in ${label}` },
      { value: "waitlist", label: `Waitlist only in ${label}` },
      { value: "no-open", label: `No open seats in ${label}` },
      { value: "not-offered", label: `Not offered in ${label}` },
    ];
  }
  if (scope.kind === "term") {
    const label = termLabel(scope.term);
    return [
      { value: "all", label: "All availability" },
      { value: "offered", label: `Offered in ${label} (catalog pattern)` },
      { value: "not-offered", label: `Not offered in ${label} (catalog pattern)` },
      { value: "open", label: "Open sections (published terms)" },
      { value: "waitlist", label: "Waitlist only (published terms)" },
      { value: "no-open", label: "No open seats (published terms)" },
    ];
  }
  return [
    { value: "all", label: "All availability" },
    { value: "offered", label: "Offered in a published term" },
    { value: "open", label: "Open sections (published terms)" },
    { value: "waitlist", label: "Waitlist only (published terms)" },
    { value: "no-open", label: "No open seats (published terms)" },
    { value: "not-offered", label: "Not offered in published terms" },
  ];
}

export function matchesAvailabilityFilter(
  code: string,
  filter: AvailabilityFilter,
  scope: AvailabilityScope,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): boolean {
  if (filter === "all") return true;

  if (scope.kind === "term" && scope.covered) {
    const info = availabilityFor(code, scope.term, data);
    if (!info) return true;
    switch (filter) {
      case "offered":
        return info.offered;
      case "open":
        return info.offered && info.open > 0;
      case "waitlist":
        return info.offered && info.open === 0 && info.waitlist > 0;
      case "no-open":
        return info.offered && info.open === 0;
      case "not-offered":
        return !info.offered;
    }
  }

  if (scope.kind === "term") {
    if (filter === "offered") return termAllows(code, scope.term, data) !== false;
    if (filter === "not-offered") return termAllows(code, scope.term, data) === false;
  }

  const pub = publishedStates(code, data);
  switch (filter) {
    case "offered":
      return pub.anyOffered;
    case "open":
      return pub.open > 0;
    case "waitlist":
      return pub.waitlistedOnly;
    case "no-open":
      return pub.anyOfferedNoOpen;
    case "not-offered":
      return !pub.anyOffered;
    default:
      return true;
  }
}

/** Filter options for online/in-person delivery, based on covered or published terms. */
export function deliveryFilterOptions(
  scope: AvailabilityScope,
): { value: DeliveryFilter; label: string }[] {
  if (scope.kind === "term" && scope.covered) {
    const label = termLabel(scope.term);
    return [
      { value: "all", label: "All delivery modes" },
      { value: "online", label: `Online in ${label}` },
      { value: "in-person", label: `In person in ${label}` },
      { value: "not-online", label: `Not online in ${label}` },
    ];
  }
  return [
    { value: "all", label: "All delivery modes" },
    { value: "online", label: "Online (published terms)" },
    { value: "in-person", label: "In person (published terms)" },
    { value: "not-online", label: "Not online (published terms)" },
  ];
}

export function matchesDeliveryFilter(
  code: string,
  filter: DeliveryFilter,
  scope: AvailabilityScope,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): boolean {
  if (filter === "all") return true;

  if (scope.kind === "term" && scope.covered) {
    const info = availabilityFor(code, scope.term, data);
    if (!info || !info.offered) return false;
    const online = info.online ?? 0;
    const inPerson = info.inPerson ?? 0;
    if (filter === "online") return online > 0;
    if (filter === "in-person") return inPerson > 0;
    return online === 0;
  }

  const pub = publishedStates(code, data);
  if (filter === "online") return pub.anyOnline;
  if (filter === "in-person") return pub.anyInPerson;
  return pub.anyOffered && !pub.anyOnline;
}

/** Higher score sorts first when the user sorts by availability. */
export function availabilitySortScore(
  code: string,
  scope: AvailabilityScope,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): number {
  if (scope.kind === "term" && scope.covered) {
    const info = availabilityFor(code, scope.term, data);
    if (!info || !info.offered) return 0;
    if (info.open > 0) return 300 + info.open;
    if (info.waitlist > 0) return 200 + info.waitlist;
    return 100;
  }
  const pub = publishedStates(code, data);
  if (scope.kind === "term") {
    const allowed = termAllows(code, scope.term, data);
    const base = allowed === true ? 300 : allowed === null ? 200 : 100;
    return base + availabilitySortScore(code, PUBLISHED_AVAILABILITY_SCOPE, data) / 10000;
  }
  if (pub.open > 0) return 300 + pub.open;
  if (pub.waitlistedOnly) return 200 + pub.waitlist;
  if (pub.anyOffered) return 100;
  return 0;
}

export function matchesDiscipline(code: string, discipline: string): boolean {
  return discipline === "all" || subjectOf(code) === discipline;
}

export function disciplineOptions(codes: string[]): { value: string; label: string }[] {
  const counts = new Map<string, number>();
  for (const code of codes) {
    const subject = subjectOf(code);
    if (!subject) continue;
    counts.set(subject, (counts.get(subject) ?? 0) + 1);
  }
  const subjects = [...counts.keys()].sort((a, b) => a.localeCompare(b));
  return [
    { value: "all", label: "All disciplines" },
    ...subjects.map((subject) => ({
      value: subject,
      label: `${subject} (${counts.get(subject)})`,
    })),
  ];
}

/** Course level from the number: CS 1151 is 1000 level, CS 8993 is 8000 level. */
export function courseLevelOf(code: string): Exclude<CourseLevel, "all"> {
  const match = /\s(\d+)[A-Z]?$/.exec(code.trim());
  if (!match) return "other";
  const number = Number.parseInt(match[1], 10);
  if (!Number.isFinite(number) || number < 1000) return "other";
  const level = Math.floor(number / 1000) * 1000;
  if (level < 1000 || level > 9000) return "other";
  return String(level) as Exclude<CourseLevel, "all">;
}

function levelOrder(level: Exclude<CourseLevel, "all">): number {
  return level === "other" ? Number.MAX_SAFE_INTEGER : Number(level);
}

export function levelOptions(codes: string[]): { value: CourseLevel; label: string }[] {
  const counts = new Map<Exclude<CourseLevel, "all">, number>();
  for (const code of codes) {
    const level = courseLevelOf(code);
    counts.set(level, (counts.get(level) ?? 0) + 1);
  }
  const levels = [...counts.keys()].sort((a, b) => levelOrder(a) - levelOrder(b));
  return [
    { value: "all", label: "All course levels" },
    ...levels.map((level) => ({
      value: level,
      label: level === "other" ? `Other (${counts.get(level)})` : `${level} level (${counts.get(level)})`,
    })),
  ];
}

export function matchesLevel(code: string, level: CourseLevel): boolean {
  return level === "all" || courseLevelOf(code) === level;
}

export function courseMatchesQuery(
  code: string,
  query: string,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const info = courseInfo(code);
  const haystack = `${code} ${info.title} ${info.offered} ${availabilityCompactText(code, data) ?? ""}`.toLowerCase();
  return q
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => haystack.includes(token));
}

export function sortCourses(
  codes: string[],
  sort: CourseSort,
  scope: AvailabilityScope,
  data: ScheduleBuilderData = SCHEDULE_BUILDER,
): string[] {
  if (sort === "default") return [...codes];
  if (sort === "discipline") {
    return [...codes].sort(
      (a, b) =>
        subjectOf(a).localeCompare(subjectOf(b)) ||
        a.localeCompare(b, undefined, { numeric: true }),
    );
  }
  if (sort === "level") {
    return [...codes].sort(
      (a, b) =>
        levelOrder(courseLevelOf(a)) - levelOrder(courseLevelOf(b)) ||
        a.localeCompare(b, undefined, { numeric: true }),
    );
  }
  if (sort === "priority") {
    return codes
      .map((code, index) => ({ code, index, score: coursePriorityScore(code) }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((entry) => entry.code);
  }
  return codes
    .map((code, index) => ({ code, index, score: availabilitySortScore(code, scope, data) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.code);
}
