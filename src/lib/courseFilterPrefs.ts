import {
  availabilityFilterOptions,
  deliveryFilterOptions,
  disciplineOptions,
  levelOptions,
} from "./courseFilters";
import type {
  AvailabilityFilter,
  AvailabilityScope,
  CourseLevel,
  CourseSort,
  DeliveryFilter,
} from "./courseFilters";

export const COURSE_FILTER_STORAGE_KEY = "gradflow-course-filters-v1";

export interface CourseFilterPrefs {
  discipline: string;
  level: CourseLevel;
  delivery: DeliveryFilter;
  availability: AvailabilityFilter;
  sort: CourseSort;
}

export const DEFAULT_COURSE_FILTER_PREFS: CourseFilterPrefs = {
  discipline: "all",
  level: "all",
  delivery: "all",
  availability: "all",
  sort: "priority",
};

const LEVEL_VALUES = new Set([
  "all",
  "1000",
  "2000",
  "3000",
  "4000",
  "5000",
  "6000",
  "7000",
  "8000",
  "9000",
  "other",
]);
const DELIVERY_VALUES = new Set(["all", "online", "in-person", "not-online"]);
const AVAILABILITY_VALUES = new Set(["all", "offered", "open", "waitlist", "no-open", "not-offered"]);
const SORT_VALUES = new Set(["priority", "default", "availability", "discipline", "level"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Keep only valid stored values and fill missing fields with defaults. */
export function cleanCourseFilterPrefs(value: unknown): CourseFilterPrefs {
  if (!isRecord(value)) return { ...DEFAULT_COURSE_FILTER_PREFS };
  const discipline =
    typeof value.discipline === "string" && value.discipline.trim() && value.discipline.length <= 20
      ? value.discipline
      : "all";
  return {
    discipline,
    level:
      typeof value.level === "string" && LEVEL_VALUES.has(value.level) ? (value.level as CourseLevel) : "all",
    delivery:
      typeof value.delivery === "string" && DELIVERY_VALUES.has(value.delivery)
        ? (value.delivery as DeliveryFilter)
        : "all",
    availability:
      typeof value.availability === "string" && AVAILABILITY_VALUES.has(value.availability)
        ? (value.availability as AvailabilityFilter)
        : "all",
    sort:
      typeof value.sort === "string" && SORT_VALUES.has(value.sort) ? (value.sort as CourseSort) : "priority",
  };
}

/** Read the last chosen course-picker filters from localStorage. */
export function loadCourseFilterPrefs(): CourseFilterPrefs {
  try {
    if (typeof localStorage === "undefined") return { ...DEFAULT_COURSE_FILTER_PREFS };
    const raw = localStorage.getItem(COURSE_FILTER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COURSE_FILTER_PREFS };
    return cleanCourseFilterPrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_COURSE_FILTER_PREFS };
  }
}

/** Save the last chosen course-picker filters. */
export function saveCourseFilterPrefs(prefs: CourseFilterPrefs): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(COURSE_FILTER_STORAGE_KEY, JSON.stringify(cleanCourseFilterPrefs(prefs)));
  } catch {
    // ignore quota / privacy mode errors
  }
}

/**
 * Adapt saved filters to a picker pool and term scope. Valid choices stay;
 * choices that do not exist in this picker fall back to "all".
 */
export function fitCourseFilterPrefs(
  prefs: CourseFilterPrefs,
  baseCodes: string[],
  scope: AvailabilityScope,
): CourseFilterPrefs {
  const disciplines = new Set(disciplineOptions(baseCodes).map((option) => option.value));
  const levels = new Set<string>(levelOptions(baseCodes).map((option) => option.value));
  const deliveries = new Set(deliveryFilterOptions(scope).map((option) => option.value));
  const availabilities = new Set(availabilityFilterOptions(scope).map((option) => option.value));
  const cleaned = cleanCourseFilterPrefs(prefs);
  return {
    discipline: disciplines.has(cleaned.discipline) ? cleaned.discipline : "all",
    level: levels.has(cleaned.level) ? cleaned.level : "all",
    delivery: deliveries.has(cleaned.delivery) ? cleaned.delivery : "all",
    availability: availabilities.has(cleaned.availability) ? cleaned.availability : "all",
    sort: cleaned.sort,
  };
}
