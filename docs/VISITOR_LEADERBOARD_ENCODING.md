# Visitor flag, encoding, and leaderboard behaviour

This document describes how **visitor** players are identified, how **include / exclude visitors** is encoded in `thegolfapp.societies.status` and `thegolfapp.outings.comps`, and how **leaderboard** (and related) clients must apply those rules. Use it when porting the same schema to another application.

---

## 1. Who is a visitor?

| Source | Field | Meaning |
|--------|--------|--------|
| `thegolfapp.players` | `visitor` (boolean, NOT NULL, default `false`) | `true` = guest / visitor; `false` = member. |

- Score rows (`thegolfapp.scores`) do **not** carry a visitor column. Clients load players (e.g. `getPlayers`) and resolve each score’s player via **`playerId`** (preferred) or **`playerName`** (fallback) to obtain `visitor === true`.

**Reference implementation:** `LeaderboardShared.buildIsVisitorFromPlayers(players)` in `assets/js/utils/leaderboard-shared.js` returns a function `(score) => boolean`.

---

## 2. Society `status` — Overall leaderboard only

Stored on **`thegolfapp.societies.status`**. Parsed as upper-case tokens split on commas and/or whitespace.

### 2.1 Mode tokens (Overall on/off)

| Token | `overallMode` (parser output) | Overall UI |
|-------|----------------------------------|------------|
| *(none)* | `''` | Overall off |
| `OAP` | `'OAP'` | On — aggregate points across outings |
| `O10` | `'O10'` | On — 1st–10th position points per outing |

### 2.2 Visitor policy for Overall (append `V`)

| Stored value | Visitors in **Overall** section |
|----------------|----------------------------------|
| `OAP` or `O10` only | **Excluded** (default when Overall is enabled) |
| `OAPV` or `O10V` | **Included** |
| `OAP` / `O10` plus a separate token `V` (e.g. comma- or space-separated) | **Included** (same as `OAPV` / `O10V`) |

- **`V`** is either appended **directly** to the mode token (`OAP` → `OAPV`) or supplied as its **own** token after `OAP` / `O10`.
- Parser returns:
  - **`overallMode`**: `'OAP'`, `'O10'`, or `''`.
  - **`excludeVisitorsOverall`**: boolean.
    - If **`overallMode`** is empty: **`excludeVisitorsOverall` is always `false`** (no Overall section — do not treat society as “excluding visitors globally”).
    - If **`overallMode`** is `OAP` or `O10`: `true` means exclude visitors from Overall calculations; `false` means include them (`OAPV` / `O10V`).

**Reference implementation:** `LeaderboardShared.parseSocietyOverallStatus(statusStr)` in `assets/js/utils/leaderboard-shared.js`.

---

## 3. Outing `comps` — per-competition visitors

Stored on **`thegolfapp.outings.comps`**: comma- and/or whitespace-separated tokens, compared **case-insensitively** in the reference parser (tokens are lower-cased before matching).

### 3.1 Default: visitors **excluded** from that comp

If a competition is present **without** an include marker, visitor-flagged players are **omitted** from that comp’s rankings only.

The reference parser initialises all of these to **`true`** (exclude visitors):

- `excludeVisitors18`, `excludeVisitorsF9`, `excludeVisitorsB9`, `excludeVisitorsP3`, `excludeVisitorsNH`, `excludeVisitors2s`, `excludeVisitors66`

### 3.2 Include marker: suffix **`v`** (lowercase in stored string)

Append **`v`** to the **same token** that enables the comp (after any numeric part).

| Competition | Exclude visitors (default) | Include visitors |
|-------------|---------------------------|------------------|
| 18-hole top N | `18:<n>` | `18:<n>v` |
| Front 9 (no exclude list) | `f9` | `f9v` |
| Front 9 (exclude top N of 18) | `f9:<n>` | `f9:<n>v` |
| Back 9 | `b9` / `b9:<n>` | `b9v` / `b9:<n>v` |
| Par 3 strokes | `p3s` / `p3s:<n>` | `p3sv` / `p3s:<n>v` |
| Par 3 points | `p3p` / `p3p:<n>` | `p3pv` / `p3p:<n>v` |
| N-holes strokes | `nh:<holes>s` / `nh:<holes>s:<n>` | `nh:<holes>sv` / `nh:<holes>s:<n>v` |
| N-holes points | `nh:<holes>p` / `nh:<holes>p:<n>` | `nh:<holes>pv` / `nh:<holes>p:<n>v` |
| Two’s | `2s` | `2sv` |
| 66 | `66` / `66:<n>` | `66v` / `66:<n>v` |

**N-holes** `<holes>` is a hyphen-separated list of unique hole numbers 1–18 (sorted), e.g. `nh:1-2-12-14s`. Hyphens are required because `comps` tokens are split on commas and whitespace. Strokes mode ranks the lowest total; points mode ranks the highest total. Handicap is the tie-breaker, matching Par 3 competitions. Missing selected holes count as **0 strokes / 0 points**; they do **not** make the card ineligible.

**Exclude places** (`:<n>` on F9/B9/Par 3/N-holes/66): omit players who finished in the top `<n>` places of the 18-hole competition from that side competition’s **winners** (same meaning as Front 9 / Back 9). Order-of-merit lists still include those players (visitor policy only).

### 3.2a Hole-completeness eligibility

A **positive gross score on every counted hole** is required **only** for **Par 3 strokes** (`p3s` / `p3s:<n>` / `p3sv` / `p3s:<n>v`).

| Competition | Missing / zero-gross hole |
|-------------|---------------------------|
| **Par 3 strokes** (`p3s…`) | Card is **ineligible**. Omit from winner row **and** Order of Merit. |
| **Par 3 points** (`p3p…`) | Eligible. Missing hole counts as **0 points**. |
| **N-holes** strokes or points (`nh:…s` / `nh:…p`) | Eligible. Missing hole counts as **0 strokes** or **0 points**. |
| 18-hole, F9, B9, 66, Two’s, Team | No all-holes completeness gate. Missing holes contribute **0** to the relevant total (Two’s simply does not fire on a blank hole). |

**Implementation:**

1. **`collectSelectedHolesCandidates`** (shared leaderboard util) — do **not** skip a player when a selected hole has no positive gross. Sum whatever strokes/points exist; treat blanks as 0. Keep the Par-3-shaped candidate `{ score, par3Strokes, par3Points }`.
2. **Par 3 candidate loop** (`leaderboard.html`, `all-results.js`) — keep `hasAllPar3Scores`, but **only omit** the player when **`!p3UsePoints && !hasAllPar3Scores`**. When `p3UsePoints` is true, always include the player.
3. Do **not** apply the completeness gate to F9, B9, 66, Two’s, or team comps.

**Why strokes Par 3 is different:** a blank par 3 would otherwise produce an artificially low stroke total and could win. Points competitions already penalise a blank hole with 0 points, so incompleteness is not an advantage.

**Team** tokens (`th:`, `tt:`, `tw`, `td`, `team`, `team:`) do not define visitor include/exclude in the current admin UI. The parser strips a trailing **`v`** from `th:` / `tt:` numeric tails only so a hand-edited `th:3v` does not break team N parsing; there is no separate “visitors in team comp” flag in comps today.

**Reference implementation:** `LeaderboardShared.parseComps(compsStr)` in `assets/js/utils/leaderboard-shared.js`.

### 3.3 Resolving comps for a score block

**Reference:** `LeaderboardShared.getCompsForScores(outings, courseName, dateStr, scoreDates)` matches an outing by course + date, with fallback when multiple outings share a course.

---

## 4. Leaderboard logic (this repo)

File: **`leaderboard.html`** (inline script using `LeaderboardShared` as `LS`).

### 4.1 Data dependencies

1. **`AppConfig.currentSociety.status`** — society Overall mode + visitor policy (`parseSocietyOverallStatus`).
2. **`outings`** — each row’s **`comps`** string for per-outing comps (`getCompsForScores` + `parseComps`).
3. **`players`** — list with **`visitor`** boolean (`getPlayers`); passed into `buildIsVisitorFromPlayers` to classify each score row.

If players are not yet loaded, visitor classification may be wrong until a re-render (first paint may use an empty list).

### 4.2 Overall section

Compute:

```text
overallStatus = parseSocietyOverallStatus(...).overallMode   // '', 'OAP', or 'O10'
overallExcludeVisitors = (overallStatus is OAP or O10) AND parseSocietyOverallStatus(...).excludeVisitorsOverall
```

**Important:** `excludeVisitorsOverall` from the parser is **`false` when Overall is off** (`overallMode` empty). The UI must **AND** with “Overall is on” so visitor filtering is **not** applied when there is no Overall competition.

**Where filtering applies:**

- Building **`playerTotals`** (stableford totals by player across outings): skip scores when `overallExcludeVisitors && isVisitorScore(score)`.
- **`outingPositions`** (per-outing position for OAP detail): optionally filter raw scores when `overallExcludeVisitors`.
- **O10** path: per-outing ranking inputs filter visitors when `overallExcludeVisitors`.
- **`overallList` filter** before ranking: drop entries when `overallExcludeVisitors && isVisitorScore({ playerName })`.

When **`OAPV` / `O10V`** is stored, `excludeVisitorsOverall` is **`false`** → none of the above visitor skips run for Overall.

### 4.3 Per-outing sections (18, F9, B9, 66, Par 3, N-holes, Two’s)

For each outing block:

1. `comps = LS.parseComps(compsStr)`.
2. For each sub-competition, if `comps.excludeVisitorsX` is **`true`**, remove visitor scores from the **input list** for that comp only (e.g. `outingScores18` filters `outingScores` for 18-hole top-N).

Examples:

- **`excludeVisitors18`**: filtered list passed to `rankWithCountback` for 18-hole positions.
- **F9 / B9**: candidates only added if not `(excludeVisitorsF9 && isVisitorScore)` (same pattern for B9).
- **66 / Par 3 / N-holes / Two’s**: same idea — skip or filter when the corresponding `excludeVisitors*` flag is true.

Team stableford aggregation uses member names against `outingScores` without an extra visitor strip in the current file; team comps do not read a visitor flag from `comps`.

---

## 5. Society admin (encoding writers)

**Profile → Overall:** `getOverallStatus()` saves `OAP` / `O10` (exclude) or `OAPV` / `O10V` (include).

**Outings → comps:** `getCompsFromToggles()` emits tokens with or without **`v`** per tall comp button `data-visitor-comp` (`include` → suffix `v`, `exclude` → no suffix).

---

## 6. Semantic migration (for old data)

Older deployments may have used different defaults. The current encoding uses:

- Plain **`OAP` / `O10`** and plain **`18:n`** now mean **exclude** visitors unless **`V` / `v`** suffixes are present.

Re-save society **status** and outing **comps** from admin, or migrate strings in bulk, where the old behaviour must be preserved.

---

## 7. Checklist for another project (same schema)

1. Read **`players[].visitor`** and map scores → players by id/name.
2. Implement **`parseSocietyOverallStatus`** (or equivalent): `OAPV`/`O10V`, optional separate `V` token with `OAP`/`O10`, plain `OAP`/`O10`; return **`excludeVisitorsOverall === false` when `overallMode` is empty**.
3. Implement **`parseComps`** (or equivalent): default **`excludeVisitors* === true`**; `*v` / `18:nv` sets the relevant flag to **`false`**.
4. In leaderboard (or any aggregate):
   - Apply Overall visitor filter **only if** Overall mode is on **and** `excludeVisitorsOverall` is true.
   - Apply per-comp filters using each `excludeVisitors*` flag from `parseComps`.
5. Ensure **getSociety** (or your API) returns **`status`** and **getOutings** returns **`comps`** so clients stay in sync with admin.
6. Hole completeness: require a positive gross on every counted hole **only** for Par 3 **strokes**. Par 3 **points**, N-holes (both modes), and all other comps treat a missing hole as 0 and still include the player (see **§3.2a**).

---

## 8. Related files in this repository

| Area | Path |
|------|------|
| Parser + visitor classifier + N-hole eligibility | `assets/js/utils/leaderboard-shared.js` (`parseSocietyOverallStatus`, `parseComps`, `buildIsVisitorFromPlayers`, `getCompsForScores`, `collectSelectedHolesCandidates`) |
| Leaderboard UI | `leaderboard.html` |
| All-results (passes `overallStatus`; per-player rendering uses comps elsewhere) | `all-results.html`, `assets/js/pages/all-results.js` |
| Admin writers | `admin/society-admin.html` (`getOverallStatus`, `setOverallFromStatus`, `getCompsFromToggles`, `setCompsToToggles`) |
| Player column DDL / API note | `docs/SCHEMA_PLAYERS_VISITOR.md` |
