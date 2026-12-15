# theGolfApp API Compatibility Contract

This document freezes the backend contract expected by the current frontend so the Supabase migration can preserve behavior.

## Response envelope

- Every endpoint returns JSON with `success: boolean`.
- On success, action-specific fields are included (`societies`, `players`, `scores`, etc.).
- On error, return `success: false` and `error: string`.

## Required query/body conventions

- `societyId` is required for society-scoped actions.
- Master/global actions do not require `societyId`:
  - `getAllSocieties`
  - `createSociety`
  - `updateSociety`
  - `deleteSociety`
  - `getCourses`
  - `saveCourse`
  - `updateCourse`
  - `deleteCourse`
  - `lookupCourseWithAi`
- GET actions currently use `action` query param.
- POST actions currently send `{ action, societyId, data }` from `ApiClient.post()`.
- When a user is connected, POST bodies also carry `sessionToken` (top level, next to `action`).
  The server reads the signed-in account from it. See [Accounts and roles](#accounts-and-roles).

## GET actions and expected payload shape

- `getAllSocieties` -> `{ success, societies: Society[] }`
- `getSociety` -> `{ success, society: Society }`. Optional `season` (see *Seasons*): then `society.status` is that season's Overall settings and the response adds `seasonYear`, `seasonLabel`
- `getSeasons` -> `{ success, seasonEnd, seasons: { seasonYear, seasonLabel }[], current, results }`: seasons with outings, newest first; `current` (the schedule) and `results` (latest season with scores) are `{ seasonYear, seasonLabel }`
- `getPlayers` -> `{ success, players: Player[] }`
- `getOutings` -> `{ success, outings: Outing[] }`. Without `season`: every outing. With `season`: that season's, plus `seasonYear`, `seasonLabel`
- `getCourses` -> `{ success, courses: Course[] }`
- `getSocietyAdminData` -> `{ success, society, players, outings }`
- `getScorecardData` -> `{ success, outings, courses, players }`
- `getOutingTeams` -> `{ success, teams: Team[] }` or `{ success, teamsByOuting: Record<string, Team[]> }`
- `loadScores` -> `{ success, scores: Score[], meta? }`. With `season` (and no `outingId`): only that season's scores, up to 5000, plus `seasonYear`, `seasonLabel`
- `checkExistingScore` -> `{ success, exists: boolean, score?: Score }`
- `backfillPlayerAndOutingIds` (maintenance) -> `{ success, ... }`

## POST actions and expected payload shape

- `createSociety`, `updateSociety`, `deleteSociety`
- `savePlayer`, `updatePlayer`, `deletePlayer` (`savePlayer` / `updatePlayer` accept optional `visitor` boolean; omit or non-`true` means `false`)
- `saveCourse`, `updateCourse`, `deleteCourse`
- `saveOuting`, `updateOuting`, `deleteOuting`
- `saveOutingTeam`
- `saveScore`, `deleteScore`, `checkExistingScore`, `loadScores`
- `uploadScoreImage` — `{ outingId, playerId, base64, mimeType }`. Requires an existing score row. Stores a JPEG in the private `golf-scorecards` bucket (legacy BGS botanic paths `scores/...` stay in `bgs-scorecards`) and sets `scores.image_path` / `image_mime`. Returns `{ success, imagePath, imageUrl }` (`imageUrl` is a signed URL, 6 hours).
- `removeScoreImage` — `{ outingId, playerId }`. Clears image columns and deletes the Storage object. Returns `{ success, message }`.
- `mergeScores` — `{ fromPlayer, toPlayer }` (or `fromPlayerName` / `toPlayerName`). Reassigns all scores from the from-player to the to-player by display name. If both have a score for the same outing, no rows are updated and the response is `{ success: false, error, conflicts: [{ outingId, outingDate, courseName, fromTotalPoints, toTotalPoints }] }`. On success: `{ success: true, message, scoresMoved, fromPlayerId, toPlayerId }`. Also callable in SQL: `select thegolfapp.merge_scores('botanic', 'From Name', 'To Name');`. Leaves `image_path` unchanged (the stored path remains valid).
- `analyzeScorecardImage`
- `lookupCourseWithAi`

Minimum return expectations used by UI:

- `saveScore` returns `{ success: true, timestamp }` (timestamp read by scorecard UI). Optional `imageBase64` / `imageMimeType` attaches a photo on that save and then also returns `imagePath` and `imageUrl`. A normal resubmit without those fields does not clear an existing photo.
- `deleteScore` deletes the Storage object when `image_path` is set, then deletes the score row.
- `checkExistingScore` returns `exists` and optional `score` object.
- `saveOutingTeam` returns created/updated `teamId`.

## Canonical objects

- `Society`: `societyId`, `societyName`, `contactPerson`, `numberOfPlayers`, `numberOfOutings`, `status`, `createdDate`, `captainsNotes`, `websiteUrl` (optional https URL of the society's own site, `""` when none; see *Society websites* below), `seasonEnd` (`MM-DD`, default `12-31`: the day the society's season ends. A season is keyed by the calendar year it ends in; rule in `supabase/functions/golfapp-api/season.ts`. `updateSociety` accepts it and rejects impossible dates and `02-29`)
- `Player`: `playerId`, `playerName`, `handicap`, `visitor` (boolean; `true` = visitor/guest, default `false`)
- `Outing`: `outingId`, `date`, `time`, `courseName`, `comps` (see [VISITOR_LEADERBOARD_ENCODING.md](./VISITOR_LEADERBOARD_ENCODING.md) for `comps` and society `status` visitor encoding used by leaderboard clients)
- `Course`: `courseName`, `parIndx`, `courseURL`, `courseMaploc`, `clubName`, `courseImage`
- `Team`: `teamId`, `teamName`, `playerIds[]`, `playerNames[]`
- `Score`: `outingId`, `playerId`, `playerName`, `course`, `date`, `handicap`, `holes[18]`, `holePoints[18]`, totals, `timestamp`, `imagePath` (nullable Storage path), `imageMime` (nullable), `imageUrl` (nullable signed URL, present on `loadScores` / `checkExistingScore` when a photo is attached)

## Accounts and roles

Connect-style accounts (see `docs/SCHEMA_ACCOUNTS.md`). The UI calls the username **Nickname**; the API field is `handle`.
All account actions are POST. Errors use the normal envelope plus HTTP 401 with `errorCode: "AUTH_REQUIRED"`
(not connected or session gone) or 403 with `errorCode: "FORBIDDEN"` (connected but not allowed).

Account summary (`account`): `{ id, handle, isAdmin, societies: [{ societyId, societyName, playerId, playerName, role: "player"|"captain" }] }`.

| Action | Who | data | Returns |
|---|---|---|---|
| `previewInvite` | anyone | `{ inviteCode }` | `{ invite: { societyId, societyName, playerId, playerName, role, makeAdmin } }` |
| `registerAccount` | anyone | `{ inviteCode, handle, password }` | `{ sessionToken, account }` |
| `connectAccount` | anyone | `{ handle, password }` | `{ sessionToken, account }` |
| `whoAmI` | connected | — | `{ account }` (also extends the session) |
| `signOut` | connected | — | `{}` |
| `resetPassword` | anyone | `{ handle, resetCode, newPassword }` | `{}` (revokes all sessions) |
| `redeemInvite` | connected | `{ inviteCode }` | `{ account }` (adds the invite's society link and/or admin rights) |
| `issueInvite` | captain / admin | invite: `{ purpose: "invite", playerId, role }` (role `captain` needs admin); admin invite: `{ purpose: "invite", makeAdmin: true }` (admin); reset: `{ purpose: "reset", accountId }` (captain for non-admin accounts in their society, or admin) | `{ code, purpose, expiresAt, websiteUrl, ... }`. The code is only returned here. `websiteUrl` is where the message should send the person (`""` = theGolfApp). |
| `revokeInvite` | captain / admin | `{ inviteId }` | `{}` |
| `listSocietyAccounts` | captain / admin | — (uses `societyId`) | `{ players: [{ playerId, playerName, account }], invites: [...] }` |
| `unlinkAccount` | captain / admin | `{ accountId }` (unlinking a captain needs admin) | `{}` |
| `setSocietyRole` | admin | `{ accountId, role }` | `{ role }` |
| `linkAccount` | admin | `{ accountId, playerId, role? }` (society = `societyId`) | `{ handle, playerName, role }`. Links any existing account (including the admin's own) to an unlinked player; retires that player's pending invite. |
| `listAccounts` | admin | — | `{ accounts: [...], adminInvites: [...] }` |
| `setAccountAdmin` | admin | `{ accountId, isAdmin }` | `{ isAdmin }` |
| `setAccountDisabled` | admin | `{ accountId, disabled }` | `{ disabled }` (disabling revokes sessions) |

In the UI, invites are only issued from **Edit Player** in `admin/society-admin.html` (player role). Captains are made with
*Make captain* and admins with *Make admin*, both in the account dialog on `admin/accounts.html`. The API still accepts captain and admin invites (used for bootstrapping).
Invite codes last 30 days; reset codes last 24 hours. Issuing a new invite for a player retires that player's older pending invite.

### Society websites

A society can have its own website (`societies.website_url`, edited by an admin on `admin/societies.html`; BGS is the
site for `botanic`). That site calls this API directly with `societyId` fixed, so its players' accounts are ordinary
theGolfApp accounts. When it is set:

- `issueInvite` for a **player** invite returns `websiteUrl`, and the invite link becomes `<websiteUrl>?invite=<code>`
  instead of theGolfApp's. Captain and admin invites still use theGolfApp.
- `issueInvite` for a **reset** returns `websiteUrl` when the account is a player (not an admin, no captain role) and all
  its societies share that one website, so the message sends them there.
- The site must handle `?invite=<code>` and offer Connect → Forgot password.
- Players can still connect on theGolfApp; nothing sends them there.

### Role checks on existing POST actions

These are enforced only when the function secret `GOLFAPP_ENFORCE_ROLES=1` is set.

- **Captain of the target society, or admin:** `updateSociety` (target = `data.societyId`; changing `websiteUrl` needs admin), `savePlayer`, `updatePlayer`,
  `deletePlayer`, `saveOuting`, `updateOuting`, `deleteOuting`, `saveOutingTeam`, `saveHandicapRules`,
  `saveHandicapAdjustment`, `applyOutingAdjustments`, `mergeScores`, `importHistoricalAdjustments`, `generateOutingReport`.
- **Admin:** `createSociety`, `deleteSociety`, `saveCourse`, `updateCourse`, `deleteCourse`, `lookupCourseWithAi`, `saveAppSettings`.
- **Open to everyone (unchanged):** all GET actions, and score entry (`saveScore`, `deleteScore`, `uploadScoreImage`,
  `removeScoreImage`, `analyzeScorecardImage`, `checkExistingScore`, `loadScores`). BGS depends on these.

## Feedback reports

Bug and idea reports from the report button (spec: `cursor-sites-shared/feedback/FEEDBACK_REPORT.md`; server:
`supabase/functions/golfapp-api/feedback.ts`). All POST, checked always (not only with `GOLFAPP_ENFORCE_ROLES`).
`societyId` is optional: when given, the report is tied to that society. Table `thegolfapp.feedback_reports`,
pictures in the private bucket `thegolfapp-feedback`.

| Action | Who | data | Returns |
|---|---|---|---|
| `submitFeedback` | admin (`mayReport`) | `{ kind: "bug"\|"idea", description, page, url, appVersion, context, pageText, images: [{ base64, mimeType }] }` | `{ id }`. Description ≤ 5,000 chars, context ≤ 30 KB as JSON, pageText ≤ 60 KB, ≤ 3 images of ≤ 1 MB, 30 reports an hour per account (429, `errorCode: "RATE_LIMITED"`). Secret URL parameters are removed. |
| `listFeedback` | connected: own reports; admin: all (`mine: true` for own) | `{ status?: "all"\|"new"\|..., before?, limit? }` | `{ reports: [...], counts: { new, planned, done, declined, duplicate }, nextBefore, canReport, canReview }` |
| `getFeedback` | the reporter, admin | `{ id }` | `{ report }` with `context`, `pageText` and `images: [{ url }]` (signed, 1 hour) |
| `setFeedbackStatus` | admin | `{ id, status, reviewNote?, planRef?, duplicateOf? }` (`duplicateOf` required for `duplicate`) | `{ report }` |
| `editFeedback` | admin; the reporter while `new` (otherwise 409) | `{ id, kind?, description?, images?: [{ index, base64, mimeType }], addImages?: [{ base64, mimeType }] }` (a key left out keeps its value; each of `images` replaces the stored picture at that 0-based position with a marked copy, ≤ 1 MB; `addImages` adds pictures after the stored ones, 3 in all) | `{ report }` as `getFeedback` returns it |
| `deleteFeedback` | admin; the reporter while `new` | `{ id }` | `{}` (deletes the pictures too) |

## Seasons

A society's season ends on `societies.season_end` (`MM-DD`, default `12-31`) and is keyed by the calendar year it ends in. All season rules are in `supabase/functions/golfapp-api/season.ts`; BGS's `bgs-api/season.ts` is a byte-identical copy (change both, deploy both).

- `season` parameter: a year (`2026`), `current` (the season of the next outing, else of the latest one) or `results` (the latest season, up to the current one, with a score).
- `seasonLabel`: `"2026/27"` when the season's outings fall in two calendar years, otherwise the one year.
- **Per-season Overall settings:** `thegolfapp.society_season_settings (society_id, season_year, status)`. When `updateSociety` changes `status`, the old value is first frozen for every season before the current one that has outings and no row yet. `getSociety` with `season` returns the frozen value, else `societies.status`. So set a new season's outings up **before** changing its settings; otherwise the season just ended is still current and takes the new settings.
- Pages: `outings.html` opens on `current`; `leaderboard.html` and `all-results.html` on `results`. `assets/js/components/season-picker.js` shows a picker when there are two or more seasons and puts `?season=YYYY` in the URL.

