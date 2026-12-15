# Seasons: season end date, year picker, course images

The theGolfApp half of the BGS seasons plan, [BGS docs/plans/feedback-2026-12-14-seasons.md](../../../BGS/docs/plans/feedback-2026-12-14-seasons.md) (BGS report `511948da`, mrjohnpower). Read that plan for the whole picture: the new-season process, its impact on prior years, and its open questions.

**Decision (from the BGS review):** copy nothing between years. A society's outings and scores stay where they are, and each one belongs to a season by its date. BGS (the Botanic website) shows only the current season. theGolfApp shows every season, through a year picker that opens on the current one.

| Item | Size | Needed before |
|---|---|---|
| [1. Society season end date](#item-1-society-season-end-date) | M | the BGS seasons work, and item 3 |
| [2. Course image field on the Courses page](#item-2-course-image-field-on-the-courses-page) | S | setting up the 2027 courses |
| [3. Year picker: outings, leaderboard, all results](#item-3-year-picker-outings-leaderboard-all-results) | M | — |
| [4. Per-season competition settings](#item-4-per-season-competition-settings) | S–M | a settings change for 2027 |
| [5. Not now: start-of-season handicap adjustment](#item-5-optional-start-of-season-handicap-adjustment) | M | — |

Build order: 1, then 2, 3 and 4. Item 5 isn't built for now (BGS question 2: a bulk discount, if any, is entered by hand).

---

**Live (15 Dec 2026):** items 1-4 (item 5 not built). All browser checks and the 2027 test passed (15 Dec 2026); the checklist is in [BGS's plan](../../../BGS/docs/plans/feedback-2026-12-14-seasons.md#verify-test-checklist). Changes from the plan while building:
- The current/results rules, the per-season settings lookup and the freeze live in `season.ts` (shared with BGS, byte-identical). There's no browser copy: pages ask the API.
- The leaderboard and all-results open on the **results** season (like BGS), the outings page on the **current** one.
- `preserve-society-param.js` needed no change: it only sets `societyId` on links.
- Freeze rule: only seasons **before** the current one are frozen, so a new season's outings go in before its settings change.

## Item 1: Society season end date

**Why:** most societies' seasons match the calendar year, but not all. Every season rule (the year picker here, the current season on BGS, handicap `season_year`) needs the society's own year end.

**What exists today:**
- Nothing stores a season. Outings are keyed by `outing_date`.
- Automatic handicap adjustments set `season_year` to the calendar year of the outing date ([index.ts:464](../../supabase/functions/golfapp-api/index.ts#L464)). Manual adjustments take `seasonYear` from the caller or leave it null ([index.ts:351](../../supabase/functions/golfapp-api/index.ts#L351)).
- `updateSociety` ([index.ts:2240](../../supabase/functions/golfapp-api/index.ts#L2240)) updates named columns, and the captain may call it for their own society.

**The rule:**
- A society has a **season end**: a day and month, defaulting to 31 December.
- A season ends on that date and starts the day after the previous one. Its **key** is the calendar year it ends in.
- **Label (decided, Q6):** the season's key is the year it ends in, used in URLs, `season_year` and the API. Its label shows both years, e.g. "2026/27", **only when that season's outings fall in two calendar years**; otherwise it's that one year, e.g. "2026". So Botanic, on `12-31`, always shows a single year. The API returns `seasonLabel` alongside the key, so BGS and theGolfApp label seasons the same way.
- Examples: with `12-31`, season 2027 is 1 Jan–31 Dec 2027. With `10-31`, season 2027 is 1 Nov 2026–31 Oct 2027, so an outing on 15 Nov 2026 is in season 2027.
- `seasonOf(date, seasonEnd)` returns that year. `seasonRange(year, seasonEnd)` returns the first and last dates.
- The same rule is written in BGS's `bgs-api`; a comment in each copy points at the other, and they must agree.

**Change:**
- **Migration** (shared Apps project, so through the `jp-shared-supabase` skill): add `season_end text not null default '12-31'` to `thegolfapp.societies`, checked against `^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$`, and rejecting `02-29` and impossible dates such as `04-31`. Every society, Botanic included, starts on `12-31`, so nothing changes until a captain sets it.
- **`golfapp-api`:**
  - `getSociety` and `getAllSocieties` return `seasonEnd`.
  - `updateSociety` accepts `seasonEnd`, validated the same way.
  - Add `seasonOf` and `seasonRange` next to the date helpers.
  - `applyOutingAdjustments` sets `season_year` with `seasonOf(outing date)` instead of the calendar year.
  - `saveHandicapAdjustment` sets it with `seasonOf(effectiveDate)` when no `seasonYear` is given.
- **Society admin → Profile:** add a "Season ends on" day and month (two selects), saved with the rest of the Profile through `updateSociety`. The help text says that changing it moves outings between the old and new dates into a different season.
- **Front-end helper:** `seasonOf` and `seasonRange` in a small `assets/js/utils/season.js`, for item 3. Add it to `sw.js` `SHELL` and bump `CACHE`.

**Existing data:** every existing adjustment row is a calendar-year season, and every society is on `12-31`, so no backfill is needed.

**Files:** new migration in `supabase/migrations/`, `supabase/functions/golfapp-api/index.ts`, `admin/society-admin.html`, `assets/js/utils/season.js` (new), `sw.js`.

**Docs to update:** `docs/SUPABASE_API_CONTRACT.md` (`seasonEnd`), `docs/SCHEMA_HANDICAP.md` (`season_year` now follows the society season).

**Verify:**
- In Profile, set a test society's season end to 31 Oct, save and reload: the value stays.
- `getSociety` returns `seasonEnd: "10-31"`.
- Check `seasonOf` on the boundary days: 31 Oct and 1 Nov with `10-31`, and 31 Dec and 1 Jan with `12-31`.
- Apply adjustments for a test outing on 15 Nov 2026 with `10-31`: the rows have `season_year` 2027.
- Put the test society back to 31 Dec.

**Size:** M

---

## Item 2: Course image field on the Courses page

**Why:** BGS will take its outing pictures from `courses.course_image`, and theGolfApp already shows `assets/images/clubs/<course_image>`. But no course has an image set: all 9 Botanic courses have an empty `course_image`, so theGolfApp shows its default picture even though `assets/images/clubs/` has the files.

**What exists today:** the Courses page has no image field, and its save always sends `courseImage: ''` ([admin/courses.html:1064](../../admin/courses.html#L1064)). `saveCourse`/`updateCourse` upsert every column, so any save wipes an image set any other way.

**Change:**
- Add an **Image file** field to the course form: a file name under `assets/images/clubs/`, prefilled when editing, and saved as entered.
- Show a small preview next to it, falling back to the default image if the file is missing.
- No server change is needed: `saveCourse` already stores `courseImage`.

**One-off data (done 15 Dec, SQL):** `course_image` and `club_name` set for the 9 Botanic courses, matching the files in `assets/images/clubs/` (Powerscourt West uses `Powerscourt.png`). BGS's own 2026 pictures weren't used: they have the 2026 date printed on them.

**Files:** `admin/courses.html`.

**Verify:**
- Edit Corballis, set `Corballis.png` and save: the theGolfApp outings page and Next Outing card show the picture.
- Edit Corballis again and change only the URL: the image stays.

**Size:** S

---

## Item 3: Year picker: outings, leaderboard, all results

**Why:** prior seasons are seen in theGolfApp, not on BGS. Without a filter, the Overall Leaders table mixes every year once a second season starts.

There's also a silent problem today: the leaderboard and all-results pages load only the 500 most recent scores ([leaderboard.html:1094](../../leaderboard.html#L1094), [all-results.js](../../assets/js/pages/all-results.js) via `all-results.html:936`). Botanic had 196 scores in 2026, so after two or three seasons older results would silently drop off.

**What exists today:**
- `getOutings` ([index.ts:1788](../../supabase/functions/golfapp-api/index.ts#L1788)) returns every outing.
- `loadScores` ([index.ts:2038](../../supabase/functions/golfapp-api/index.ts#L2038)) filters by outing or player only, newest first, up to `limit`.

**Change:**
- **API.** `getOutings` and `loadScores` take an optional `season`. With it, they filter by `seasonRange(season, seasonEnd)` (scores filter on their outing's date), and `loadScores` raises its cap for a season query. Without it, they behave as now, so BGS and older callers don't break.
- **New action `getSeasons`:** the seasons that have outings for the society, newest first, plus `currentSeason`: the season of the next outing (today or later), or if there's none, the season of the most recent outing. This is the same rule BGS uses.
- **Overall settings** come from the season shown (item 4).
- **Pages.** One shared picker component, `assets/js/components/season-picker.js`: a select above the content on `outings.html`, `leaderboard.html` and `all-results.html`.
  - It opens on `currentSeason`, so users never have to pick a year; the picker is only for looking back. It's hidden when the society has only one season.
  - The chosen season is kept in the URL (`&season=2026`), so a link to a past leaderboard works and survives `preserve-society-param.js`.
  - Each page loads `getOutings` and `loadScores` for that season. Overall Leaders, the outing tabs and all results count only that season.
- **Not filtered:** handicap history (one running chain per player), the society admin Outings tab (admins need every outing; it may group by season later), and the scorecard and Enter Group Score (`getScorecardData`; their course list stays as it is in theGolfApp).
- **Each society sees only its own seasons.**

**Files:** `supabase/functions/golfapp-api/index.ts`, `assets/js/components/season-picker.js` (new), `outings.html`, `leaderboard.html`, `all-results.html`, `assets/js/pages/all-results.js`, `assets/js/utils/preserve-society-param.js` (keep `season`), `sw.js` (`SHELL` + `CACHE`).

**Docs to update:** `docs/SUPABASE_API_CONTRACT.md` (`season` param, `getSeasons`).

**Verify:**
- On Botanic today, the picker is hidden and the pages are unchanged.
- Add a dummy 2027 outing for a test society, with a score:
  - The picker shows 2027 and 2026 and opens on 2027. Overall Leaders shows only the 2027 score.
  - Picking 2026 shows the 2026 table as before, and the URL carries `season=2026`.
- Remove the dummy outing: the picker hides again.

**Size:** M

---

## Item 4: Per-season competition settings

**Decided 15 Dec (BGS open question 5):** each season keeps its own Overall settings.

**Why:** the Overall competition settings (mode, outings to count, visitors) are one code on `societies.status` for all years, e.g. `O10`, `OAP,OBN:6` or `O10V`, decoded by `parseSocietyOverallStatus` in `assets/js/utils/leaderboard-shared.js` (and BGS's copy). Botanic's is `O10`. If the captain changes "outings to count" to 6 for 2027, every earlier season is recomputed as best 6: in the year picker, and on BGS, whose leaderboard keeps showing 2026 over the winter.

**Change:**
- **Migration** (through `jp-shared-supabase`): `thegolfapp.society_season_settings (society_id, season_year, status text, updated_at)`, primary key `(society_id, season_year)`, foreign key to `societies`, RLS like the other `thegolfapp` tables.
- **Freeze on change:** in `updateSociety`, when `status` changes, first insert the **old** value for every season before the current one that has outings and no row yet, then save the new value on `societies`. Past seasons freeze automatically the moment settings change; admins do nothing. A change mid-season still applies to the current season, as today.
- **Read per season:** the settings for season S are its row if there is one, otherwise `societies.status`. `getSociety` takes an optional `season` and returns `status` for it (or a separate `getSeasonSettings`; pick whichever keeps callers simplest).
- **Pages:** `leaderboard.html` and `all-results.html` decode the status for the season in the picker instead of `AppConfig.currentSociety.status`.
- **BGS:** `bgs-api` reads the same table for its leaderboard's season (see the BGS plan).
- **Not included:** editing a past season's settings in the UI; an SQL fix if ever needed.

**One-off data:** none. Until someone changes the settings, every season uses the current `O10`, which is right.

**Depends on:** item 1 (`seasonOf`, to know which seasons are before the current one).

**Files:** new migration, `supabase/functions/golfapp-api/index.ts`, `leaderboard.html`, `all-results.html`, `assets/js/pages/all-results.js` if it reads the status.

**Docs to update:** `docs/SUPABASE_API_CONTRACT.md`.

**Verify:** on a test society with outings in two seasons and `O10`, change "outings to count" to 6: a row appears for the earlier season with `O10`, the picker's earlier season shows the same table as before, and the current season shows best 6. Change it back to All: the earlier season's row is unchanged.

**Size:** S–M

## Item 5: Optional: start-of-season handicap adjustment

**Not built for now** (BGS question 2, decided 15 Dec): a start-of-season bulk discount, if any, is entered by hand per player.

Botanic's 2025 "bulk discount" was imported as `historical` rows. There's no tool for the next one: an admin would enter one manual adjustment per player.

The tool: in Profile → Handicap Rules, a "Start of season" action that takes one amount (or pastes a per-player list) and writes a `manual` row per player. Each row has `season_year` set, `outing_label` "Bulk discount <year>" (so the existing sort puts it first in the season), and the season's first day as `effective_date`.

**Size:** M
