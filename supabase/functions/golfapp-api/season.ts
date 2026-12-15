/**
 * Society seasons. A society's season ends on `societies.season_end` ('MM-DD', default '12-31') and starts the
 * day after the previous one. A season's key is the calendar year it ends in: with '10-31', season 2027 runs
 * 1 Nov 2026 - 31 Oct 2027.
 *
 * KEEP IN STEP: BGS has a byte-identical copy at BGS/supabase/functions/bgs-api/season.ts. Change both together
 * (copy the file) and deploy both functions. Browsers never work seasons out themselves: they ask the API.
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

// ---------------------------------------------------------------------------------------------------------------
// Season context: which season is current (the schedule) and which has the latest results. Takes a Supabase client
// for the `thegolfapp` schema. Both apps use these, so the rules can't drift apart.
// ---------------------------------------------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type Db = any;

export type SeasonOuting = { outing_id: string; outing_date: string; season: number };
export type SeasonContext = {
  seasonEnd: string;
  /** The society's outings, date ascending, each with its season. */
  outings: SeasonOuting[];
  /** The schedule: the next outing's season (today or later), else the latest outing's. */
  current: number;
  /** The latest season, up to `current`, with at least one score (else `current`). */
  results: number;
};

export async function seasonContext(sb: Db, societyId: string): Promise<SeasonContext> {
  const [socRes, outRes] = await Promise.all([
    sb.from("societies").select("season_end").eq("society_id", societyId).maybeSingle(),
    sb.from("outings").select("outing_id, outing_date").eq("society_id", societyId).order("outing_date", { ascending: true }),
  ]);
  if (socRes.error) throw new Error(socRes.error.message);
  if (outRes.error) throw new Error(outRes.error.message);
  const seasonEnd = normalizeSeasonEnd(socRes.data?.season_end) || DEFAULT_SEASON_END;
  const today = new Date().toISOString().slice(0, 10);
  const outings: SeasonOuting[] = (outRes.data || []).map((o: { outing_id: unknown; outing_date: unknown }) => {
    const date = String(o.outing_date || "").slice(0, 10);
    return { outing_id: String(o.outing_id), outing_date: date, season: seasonOf(date, seasonEnd) ?? 0 };
  });
  const next = outings.find((o) => o.outing_date >= today);
  const latest = outings[outings.length - 1];
  const current = next?.season || latest?.season || seasonOf(today, seasonEnd) || new Date().getUTCFullYear();

  let results = current;
  const seasons = Array.from(new Set(outings.map((o) => o.season))).filter((y) => y && y <= current).sort((a, b) => b - a);
  for (const y of seasons) {
    const ids = outings.filter((o) => o.season === y).map((o) => o.outing_id);
    const { data, error } = await sb.from("scores").select("outing_id").eq("society_id", societyId).in("outing_id", ids).limit(1);
    if (error) throw new Error(error.message);
    if (data && data.length) {
      results = y;
      break;
    }
  }
  return { seasonEnd, outings, current, results };
}

/** A `season` argument: a year, "current", "results", or empty for `fallback`. */
export function resolveSeason(raw: unknown, ctx: SeasonContext, fallback: "current" | "results"): number {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "results") return ctx.results;
  if (v === "current") return ctx.current;
  if (/^\d{4}$/.test(v)) return parseInt(v, 10);
  return fallback === "results" ? ctx.results : ctx.current;
}

export function seasonOutings(ctx: SeasonContext, season: number): SeasonOuting[] {
  return ctx.outings.filter((o) => o.season === season);
}

/** `{ seasonYear, seasonLabel }` for API responses. */
export function seasonFields(ctx: SeasonContext, season: number): { seasonYear: number; seasonLabel: string } {
  return {
    seasonYear: season,
    seasonLabel: seasonLabel(season, seasonOutings(ctx, season).map((o) => o.outing_date)),
  };
}

/** Every season with outings, newest first. */
export function seasonList(ctx: SeasonContext): { seasonYear: number; seasonLabel: string }[] {
  return Array.from(new Set(ctx.outings.map((o) => o.season)))
    .filter((y) => y)
    .sort((a, b) => b - a)
    .map((y) => seasonFields(ctx, y));
}

/** A season's frozen Overall settings (`societies.status` format), or null when none was frozen. */
export async function seasonStatus(sb: Db, societyId: string, season: number): Promise<string | null> {
  const { data, error } = await sb
    .from("society_season_settings")
    .select("status")
    .eq("society_id", societyId)
    .eq("season_year", season)
    .maybeSingle();
  if (error) {
    console.warn("society_season_settings:", error.message);
    return null;
  }
  return data ? String(data.status ?? "") : null;
}

/**
 * Before a society's Overall settings change: freeze the old `status` for every season before the current one that
 * has outings and nothing frozen yet, so earlier seasons' tables don't change.
 */
export async function freezeSeasonStatus(sb: Db, societyId: string, oldStatus: string): Promise<void> {
  const ctx = await seasonContext(sb, societyId);
  const past = Array.from(new Set(ctx.outings.map((o) => o.season))).filter((y) => y && y < ctx.current);
  if (!past.length) return;
  const { data, error } = await sb
    .from("society_season_settings")
    .select("season_year")
    .eq("society_id", societyId)
    .in("season_year", past);
  if (error) throw new Error(error.message);
  const have = new Set((data || []).map((r: { season_year: unknown }) => Number(r.season_year)));
  const rows = past.filter((y) => !have.has(y)).map((y) => ({
    society_id: societyId,
    season_year: y,
    status: oldStatus,
    updated_at: new Date().toISOString(),
  }));
  if (!rows.length) return;
  const { error: insErr } = await sb.from("society_season_settings").insert(rows);
  if (insErr) throw new Error(insErr.message);
}
