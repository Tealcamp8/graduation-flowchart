// Term helpers. Every term is identified by a short id such as "F2027" or "SP2028".

export type Season = "SP" | "SU" | "F";

export interface TermInfo {
  id: string;
  season: Season;
  year: number;
  /** "Fall 2027" */
  label: string;
  /** "F 27" */
  short: string;
}

export const SEASON_ORDER: Record<Season, number> = { SP: 0, SU: 1, F: 2 };
export const SEASON_NAME: Record<Season, string> = { SP: "Spring", SU: "Summer", F: "Fall" };
export const SEASON_SHORT: Record<Season, string> = { SP: "SP", SU: "SU", F: "F" };

export function termId(season: Season, year: number): string {
  return `${season}${year}`;
}

export function parseTerm(id: string): TermInfo {
  const m = /^(SP|SU|F)(\d{4})$/.exec(id);
  if (!m) throw new Error(`Unknown term id: ${id}`);
  const season = m[1] as Season;
  const year = Number(m[2]);
  return {
    id,
    season,
    year,
    label: `${SEASON_NAME[season]} ${year}`,
    short: `${SEASON_SHORT[season]} ${String(year).slice(2)}`,
  };
}

export function isTermId(id: string): boolean {
  return /^(SP|SU|F)\d{4}$/.test(id);
}

/** Sortable index: Spring < Summer < Fall inside a year. */
export function termIndex(id: string): number {
  const t = parseTerm(id);
  return t.year * 10 + SEASON_ORDER[t.season];
}

export function addTerms(id: string, count: number): string {
  let season = parseTerm(id).season;
  let year = parseTerm(id).year;
  const step = count >= 0 ? 1 : -1;
  let left = Math.abs(count);
  while (left > 0) {
    const order = SEASON_ORDER[season] + step;
    if (order > 2) {
      season = "SP";
      year += 1;
    } else if (order < 0) {
      season = "F";
      year -= 1;
    } else {
      season = (["SP", "SU", "F"] as Season[])[order];
    }
    left -= 1;
  }
  return termId(season, year);
}

export function nextTerm(id: string): string {
  return addTerms(id, 1);
}

export function prevTerm(id: string): string {
  return addTerms(id, -1);
}

/** All terms from `start` to `end`, inclusive. */
export function termsBetween(start: string, end: string): string[] {
  const out: string[] = [];
  let cur = start;
  const limit = termIndex(end);
  let guard = 0;
  while (termIndex(cur) <= limit && guard < 200) {
    out.push(cur);
    cur = nextTerm(cur);
    guard += 1;
  }
  return out;
}

/** APAS prints terms as "F 25", "SP27", "SU26". Map them to our term ids. */
export function apasTermToId(apasTerm: string): string | null {
  const m = /^(SP|SU|F)\s*(\d{2,4})$/.exec(apasTerm.trim().toUpperCase());
  if (!m) return null;
  const season = m[1] as Season;
  const raw = m[2];
  const year = raw.length === 2 ? 2000 + Number(raw) : Number(raw);
  return termId(season, year);
}

export function termLabel(id: string): string {
  return parseTerm(id).label;
}

export function termShort(id: string): string {
  return parseTerm(id).short;
}
