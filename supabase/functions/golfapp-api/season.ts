/**
 * Society seasons. A society's season ends on `societies.season_end` ('MM-DD', default '12-31') and starts the
 * day after the previous one. A season's key is the calendar year it ends in: with '10-31', season 2027 runs
 * 1 Nov 2026 - 31 Oct 2027.
 *
 * KEEP IN STEP: BGS has an identical copy at BGS/supabase/functions/bgs-api/season.ts, and the browser copy is
 * assets/js/utils/season.js. All three must give the same answers.
 */

export const DEFAULT_SEASON_END = "12-31";

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** 'MM-DD' if `v` is a valid season end (29 February is not allowed), otherwise null. */
export function normalizeSeasonEnd(v: unknown): string | null {
  const m = String(v ?? "").trim().match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const month = parseInt(m[1], 10);
  const day = parseInt(m[2], 10);
  if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH[month - 1]) return null;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** The season key (year) that a 'YYYY-MM-DD' date falls in, or null for a bad date. */
export function seasonOf(date: unknown, seasonEnd: unknown = DEFAULT_SEASON_END): number | null {
  const d = String(date ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const end = normalizeSeasonEnd(seasonEnd) || DEFAULT_SEASON_END;
  const year = parseInt(d.slice(0, 4), 10);
  return d.slice(5) <= end ? year : year + 1;
}

/** First and last dates ('YYYY-MM-DD') of season `year`. */
export function seasonRange(year: number, seasonEnd: unknown = DEFAULT_SEASON_END): { from: string; to: string } {
  const end = normalizeSeasonEnd(seasonEnd) || DEFAULT_SEASON_END;
  const month = parseInt(end.slice(0, 2), 10);
  const day = parseInt(end.slice(3), 10);
  const from = new Date(Date.UTC(year - 1, month - 1, day + 1)).toISOString().slice(0, 10);
  return { from, to: `${year}-${end}` };
}

/**
 * Label for season `year`: "2026/27" when the season's outing dates fall in two calendar years, otherwise the one
 * calendar year they fall in (the season key when there are no dates).
 */
export function seasonLabel(year: number, outingDates: string[] = []): string {
  const years = Array.from(new Set(
    outingDates.map((d) => parseInt(String(d || "").slice(0, 4), 10)).filter((y) => Number.isFinite(y)),
  )).sort();
  if (years.length === 0) return String(year);
  if (years.length === 1) return String(years[0]);
  return `${years[0]}/${String(years[years.length - 1]).slice(-2)}`;
}
