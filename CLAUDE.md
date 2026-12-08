# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

theGolfApp is a multi-tenant golf society app. Each society has its own outings, players, scores, a leaderboard and handicap history. The frontend is static HTML and vanilla JS with no build step; its structure was copied from BGS. The backend is the Supabase Edge Function `golfapp-api`, which uses Postgres schema **`thegolfapp`** on the shared CursorSites Supabase project "Apps" (`yzyipxvlsoxfphwobfkb`). BGS (`../BGS`) reads and writes the same tables for society `botanic`, so check BGS before changing anything in the schema or API.

`SETUP.md` and `PROGRESS.md` describe the original Google Apps Script + Sheets backend (`backend/code.gs`). That backend is legacy now. The current API contract is `docs/SUPABASE_API_CONTRACT.md`, and the cutover is described in `docs/SUPABASE_CUTOVER_RUNBOOK.md`. Schema notes are in `docs/SCHEMA_*.md`.

## Dev server / port

There's no dev server script. Serve the folder statically from the project root:

```powershell
npx serve .        # http://localhost:3000
```

Then open `http://localhost:3000/index.html?societyId=<id>`. Every page except `admin/societies.html` needs a society ID. Local pages call the deployed `golfapp-api` (`AppConfig.apiUrl` in `assets/js/config/app-config.js`), so they show live data.

## Commands

```powershell
supabase functions deploy golfapp-api --no-verify-jwt
node scripts/<name>.mjs        # data migration / reconcile / handicap report scripts — see scripts/README.md
```

There are no automated tests.

## Architecture

- **Society resolution:** `AppConfig` reads the society from `?societyId=` or from the URL path (`/theGolfApp/<society-id>/`). It never treats the reserved folders `admin`, `assets`, `docs` or `backend` as a society. It caches the society row in `sessionStorage` (`thegolfapp_society_<id>`). `utils/require-society.js` and `utils/preserve-society-param.js` enforce the society and carry it from page to page.
- **Accounts:** Connect-style accounts (the UI says "Nickname", not "Handle"). Roles are admin (global), and captain or player per society. One account links to one player in each of any number of societies. `utils/account-session.js` holds the session, the nav chip (`.js-account-chip`), the dialogs, the society switcher, and `AccountSession.gatePage()` for captain-only and admin-only pages. The server checks roles on management POSTs when `GOLFAPP_ENFORCE_ROLES=1`. See `docs/SCHEMA_ACCOUNTS.md`.
- **API:** `utils/api-client.js` adds `societyId` to every request. GET requests use `?action=`. POST requests send `{ action, societyId, data }`. Responses have the shape `{ success, ... }` or `{ success: false, error }`. Master/global actions don't need a `societyId`: the society CRUD actions, course CRUD, and `lookupCourseWithAi`.
- **JS layout:** `assets/js/config/` → `utils/` (`api-client`, `handicap-rules`, `leaderboard-shared`, `account-session`, `ai-models`, `image-compress`, `brief-message`, ...) → `components/` (`editor-notes`, `next-outing`, `league-standings`, `scorecard-photo-upload`, ...) → `pages/` → `main.js` (router). Pages must load scripts in that order.
- **Pages:** the public pages are in the root (`index`, `outings`, `scorecard`, `leaderboard`, `all-results`, `handicap-history`, ...). Admin pages are in `admin/` (`societies.html` is the master admin page; `society-admin.html`, `courses.html` and `settings.html` are the others).
- **HTML components:** the header and footer live in `components/` and are pasted into every page. When asked to change the header or footer, update `components/` first, then copy the change into every `.html` file.

## Rules

1. **Society validation on every page**, now and in future. The only exception is `admin/societies.html`. If the society ID is missing, or the API returns no society for it, the page must:
   - show an error message and hide the main content;
   - add the class `society-invalid` to `body`;
   - disable the header, logo, nav and footer links (`pointer-events: none`, opacity 0.6);
   - return early from init without loading data or wiring up forms.

   Follow the pattern in `outings.html` and in `ScorecardPage.init` in `scorecard.js`.
2. **JavaScript changes:** update the shared utils first, then the components, then the page modules. Never duplicate code.
3. **Paths:** use relative paths only (`assets/css/style.css`). Never write `http://localhost` or drive letters.
4. **CORS:** use GET requests without custom headers. Don't send `Content-Type: application/json` on a GET, because it triggers a preflight request that fails. For POST, use `application/x-www-form-urlencoded`, for example `data=JSON.stringify(payload)`, so the request stays "simple".
5. **Brief message:** this is a shared CursorSites pattern, specified in `../cursor-sites-shared/ui/BRIEF_MESSAGE.md` and synced with `../cursor-sites-shared/scripts/sync-ui.ps1`. Call `BriefMessage.show(text, anchorEl, options)` from `assets/js/utils/brief-message.js` for short feedback that appears next to a control and disappears after about 1 second. Load that script before any page script that uses it.
6. **Do not change `rnrREADME.md`.** It belongs to another project and is only kept for reference.
7. **Schema changes:** the Supabase project is shared with other apps, so don't run `supabase db push`. Follow `../cursor-sites-shared/supabase/SHARED_DATABASE.md` instead.

## Edison tickets

GitHub issues labelled `edison` were filed in Edison, the ticket tracker. When asked to implement one:

1. Read the issue body, its comments and any linked screenshots.
2. If a PR for this issue is already open, continue on that branch and don't open another PR. Act on every note left since the last round, oldest first.
3. Otherwise, make the change on a new branch and open a PR that references the issue. Don't merge it.
4. Comment a short summary of what changed and how to review it.
5. When the round is on the PR, replace the `stage:working` label with `stage:review`, even if no code change was needed.
6. If you're blocked, comment your question and replace `stage:working` with `stage:needs-input`.

## Feedback reports

The shared CursorSites report button (spec `../cursor-sites-shared/feedback/FEEDBACK_REPORT.md`; the `feedback-review` skill reviews the reports).

- **Table:** `thegolfapp.feedback_reports` on Supabase project `yzyipxvlsoxfphwobfkb` (migration `20261208231600_thegolfapp_feedback_reports.sql`).
- **Bucket:** `thegolfapp-feedback` (private; `<reportId>/<n>.jpg`).
- **Tenant:** the society. `left join thegolfapp.societies s on s.society_id = r.society_id`, name `s.society_name`. A report from a page with an unknown society has `society_id` null and `context.requestedSocietyId`.
- **Who may report:** admins only. `mayReport()` in `supabase/functions/golfapp-api/feedback.ts` and `canReport()` in `assets/js/config/feedback-config.js` must agree.
- **Reports page:** `admin/feedback.html` + `assets/js/pages/feedback.js`, linked as **Reports** in the header menu for admins (`li.nav-admin-only`, hidden unless `body.account-admin`; in `components/header.html` and `components/admin-header.html`), and from the account menu (Admin → Feedback reports). Gated to connected accounts: reporters see their own, admins see all.
- **Client files:** `assets/js/components/feedback-report.js`, `assets/css/feedback-report.css` and `assets/js/vendor/modern-screenshot.js` are synced by `../cursor-sites-shared/scripts/sync-ui.ps1`; never edit them here. The app's theme and Reports page styles are in `assets/css/feedback.css` (imported by `style.css`).
- **Page → files** (`page` is `body[data-page]`): a root page `<name>` is `<name>.html` + `assets/js/pages/<name>.js` where that exists (`index`, `outings`, `leaderboard` keep their script inline); `admin-<name>` is `admin/<name>.html` (scripts: `admin-accounts`, `admin-settings`, `society-admin-*`, `feedback` in `assets/js/pages/`). Shared code is in `assets/js/utils/` and `assets/js/components/`.
- **Local review files** go in `.feedback/` (git-ignored).
