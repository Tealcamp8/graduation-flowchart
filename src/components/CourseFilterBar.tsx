import { useMemo } from "react";
import {
  availabilityFilterOptions,
  deliveryFilterOptions,
  disciplineOptions,
  levelOptions,
} from "../lib/courseFilters";
import type {
  AvailabilityFilter,
  AvailabilityScope,
  CourseLevel,
  CourseSort,
  DeliveryFilter,
} from "../lib/courseFilters";

interface CourseFilterBarProps {
  baseCodes: string[];
  discipline: string;
  onDiscipline: (value: string) => void;
  level: CourseLevel;
  onLevel: (value: CourseLevel) => void;
  delivery: DeliveryFilter;
  onDelivery: (value: DeliveryFilter) => void;
  availability: AvailabilityFilter;
  onAvailability: (value: AvailabilityFilter) => void;
  sort: CourseSort;
  onSort: (value: CourseSort) => void;
  scope: AvailabilityScope;
  onReset: () => void;
}

export function CourseFilterBar({
  baseCodes,
  discipline,
  onDiscipline,
  level,
  onLevel,
  delivery,
  onDelivery,
  availability,
  onAvailability,
  sort,
  onSort,
  scope,
  onReset,
}: CourseFilterBarProps) {
  const disciplineChoices = useMemo(() => disciplineOptions(baseCodes), [baseCodes]);
  const levelChoices = useMemo(() => levelOptions(baseCodes), [baseCodes]);
  const deliveryChoices = useMemo(() => deliveryFilterOptions(scope), [scope]);
  const availabilityChoices = useMemo(() => availabilityFilterOptions(scope), [scope]);
  const active =
    discipline !== "all" ||
    level !== "all" ||
    delivery !== "all" ||
    availability !== "all" ||
    sort !== "priority";

  return (
    <div className="picker-filters" role="group" aria-label="Course filters and sorting">
      <label className="picker-filter">
        <span>Discipline</span>
        <select
          aria-label="Filter by discipline"
          value={discipline}
          onChange={(e) => onDiscipline(e.target.value)}
        >
          {disciplineChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="picker-filter">
        <span>Level</span>
        <select
          aria-label="Filter by course level"
          value={level}
          onChange={(e) => onLevel(e.target.value as CourseLevel)}
        >
          {levelChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="picker-filter">
        <span>Delivery</span>
        <select
          aria-label="Filter by delivery mode"
          value={delivery}
          onChange={(e) => onDelivery(e.target.value as DeliveryFilter)}
        >
          {deliveryChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="picker-filter">
        <span>Availability</span>
        <select
          aria-label="Filter by availability"
          value={availability}
          onChange={(e) => onAvailability(e.target.value as AvailabilityFilter)}
        >
          {availabilityChoices.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="picker-filter picker-filter-sort">
        <span>Sort</span>
        <select
          aria-label="Sort courses"
          value={sort}
          onChange={(e) => onSort(e.target.value as CourseSort)}
        >
          <option value="priority">Priority</option>
          <option value="default">Catalog order</option>
          <option value="availability">Availability</option>
          <option value="discipline">Discipline</option>
          <option value="level">Course level</option>
        </select>
      </label>
      {active && (
        <button
          type="button"
          className="picker-filter-reset"
          onClick={onReset}
          aria-label="Reset course filters and sorting"
        >
          Reset
        </button>
      )}
    </div>
  );
}
