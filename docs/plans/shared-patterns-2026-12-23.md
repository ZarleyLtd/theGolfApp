# Shared patterns: review and plan

Status: **plan only** (review 2026-12-23). Nothing built.

This plan checks theGolfApp against every `jp-*` shared pattern in `cursor-sites-shared`, using the specs in `ui/`, `installable-app/`, `account/`, `supabase/`, `jp-logo/` and `feedback/`. `golfScoreCheck.html`, a legacy standalone tool that nothing links to, was left out.

BGS uses this app's accounts, so items 1, 2 and 5 also unblock BGS's plan (`../BGS/docs/plans/shared-patterns-2026-12-23.md`).

## Where the app stands

| Pattern | State | Notes |
|---|---|---|
| Brief message | Done, some leftovers | Synced and loaded. The scorecard still has its own `showMessage` overlay (13 calls), some of them for no-op feedback |
| Confirm dialog | **Missing** | Not synced. 3 `confirm()` calls in `admin/courses.html` and `admin/societies.html`, plus two home-made confirm overlays: `showConfirmModal` in `scorecard.js:1215` and in `admin/society-admin.html:4525` (also used by `society-admin-accounts.js`) |
| Working indicator | **Missing** | Saves and deletes show only button text: about 10 places in `admin/society-admin.html`, plus `admin-settings.js`, the course and society saves, and scorecard save, delete and photo upload |
| Contextual help | Not added | See decision 2 |
| Installable app | Done, one gap | `sw.js` doesn't precache `assets/icons/jpLogo-animated.svg` (item 6) |
| User account | Partly | Connect, Register, Reset, invite preview and `?invite=` links work. Missing: Change password; the code dialog (`society-admin-accounts.js` shows an inline box with **Copy message** only); `?reset=` links (item 5) |
| Shared Supabase | Mostly | `docs/SUPABASE_CUTOVER_RUNBOOK.md:5` says the migrations were applied with `supabase db push`; `supabase/.temp/` is committed (item 7) |
| JP logo | Done | On the public pages. `admin/` pages use the footer for page titles and get no credit, as the JP logo spec says |
| Feedback reports | Done | `admin/feedback.html`, server, config, `CLAUDE.md` section, `.feedback/` ignored |

## Decisions for you

1. **Change password for captains and players alike?** The proposal is yes: any connected account, from the account menu, signing out its other devices. That is what the spec and the other apps do.
2. **Contextual help: add it or not?** It fits the spec's "when to use" list (phone-first, scorecard and leaderboard controls that aren't obvious). It is the largest item and is best done together with BGS so the two catalogs share wording. Suggestion: do it after items 1 to 5.

## Plan

### 1. Confirm dialog (medium)

1. Add `theGolfApp` to `$confirmTargets` in `cursor-sites-shared/scripts/sync-ui.ps1`, run it and commit that change in `cursor-sites-shared`.
2. Load `confirm-dialog.css` and `confirm-dialog.js` on the scorecard pages and the `admin/` pages that confirm (use `../assets/...` paths there).
3. Replace each of these with `await ConfirmDialog.show({ title, message, confirmLabel, danger: true })`:
   - `admin/courses.html:1132` (delete course)
   - `admin/societies.html:900` and `:983` (delete society)
   - `scorecard.js`'s `showConfirmModal`, used for delete score at 1494 and replace score at 1593
   - `admin/society-admin.html`'s `showConfirmModal`; make `society-admin-accounts.js:180` call `ConfirmDialog.show` directly
4. Delete both home-made overlays and their CSS. Delete `admin/fix-course-line.js`, a one-off Node script that rewrote the courses confirm line and holds a drive-letter path.
5. Theme `.confirm-dialog` in `style.css`, then update the `sw.js` shell and bump `CACHE`.

### 2. Scorecard `showMessage` → brief message where it fits (small)

Go through the 13 `this.showMessage(...)` calls in `scorecard.js`:

- No-op feedback ("No score loaded to delete.", "Please enter your name", …) becomes `BriefMessage.show(text, control)`.
- Messages that need the player to act stay in the overlay.

BGS's scorecard has the same code; make the same change there (BGS plan, item 2).

### 3. Working indicator (medium)

1. Add `theGolfApp` to `$workingTargets` in `sync-ui.ps1`, run it and commit in `cursor-sites-shared`.
2. Load the two files on every production page, public and `admin/`. For the public pages, edit `components/scripts.html` and the head first, then paste into the pages.
3. Wrap network writes after a tap in `WorkingIndicator.withWorking(...)`:
   - `admin/society-admin.html` saves and deletes (lines 2531, 2560, 4075, 4173, 4240, 4442, 4554)
   - `admin/courses.html:1112` and `admin/societies.html:957`
   - `admin-settings.js:357`
   - `scorecard.js` save (1653) and delete (1504)
   - `group-score.js` (541, 599)
   - `scorecard-photo-upload.js`; its per-photo thumbnail spinner can stay
4. Update `SHELL` in `sw.js` and bump `CACHE`.

### 4. Contextual help (large, only if decision 2 is yes)

Follow `CONTEXTUAL_HELP.md`, "Copying into another app". Copy the engine from ierne-snooker or CrossGunsSnooker. Write a catalog with a page entry for each `body[data-page]`, the feedback keys from `FEEDBACK_REPORT.md`, and the Connect, Register and Reset keys. Add the **?** to `components/header.html`, `components/admin-header.html` and every page. Add `docs/UI_CONTEXTUAL_HELP.md`, and update the `sw.js` shell and cache.

### 5. Accounts up to the spec (medium)

Use Alex as the reference: `assets/js/components/code-dialog.js`, `openChangePassword` in `account-session.js`, and `changePassword` in `supabase/functions/alex-api/accounts.ts`.

- **Server, `golfapp-api/accounts.ts`:** add `changePassword`. It needs a session, is rate-limited per account and per IP, checks the current password with the same hash as Connect and the new one with the Register rules, and revokes the account's other sessions but not the calling one. Route it in `index.ts`, document it in `docs/SUPABASE_API_CONTRACT.md`, and deploy `golfapp-api`.
- **Account menu, `account-session.js:676`:** add **Change password** (current password, new password twice) next to Sign out.
- **Code dialog:** replace `codeHtml()` and `copyFrom()` in `society-admin-accounts.js` with a `CodeDialog` copied from Alex. It shows the code large, **Share invite** / **Share code** for the whole message (**Copy message** where there is no share sheet), **Copy code**, the link with **Copy link**, the expiry with "shown only now: if it is lost, make a new one", and **Done**. Use the spec's invite and reset message templates. Keep the `website_url` rule from `inviteLink()`: Botanic's links go to the BGS site.
- **Reset links:** reset messages link to `?reset=<code>&handle=<nickname>`, at the society's `website_url` when it has one, otherwise `index.html?societyId=…`. `account-session.js` reads them the same way it reads `invite`: it removes them with `history.replaceState`, opens Reset password filled in, and says so on the form if someone else is connected.
- **Help catalog:** add keys for these only if item 4 is built.
- Update `docs/SCHEMA_ACCOUNTS.md`, `CLAUDE.md` and the `sw.js` shell and cache. Then do BGS items 6 and 7.

### 6. Precache the animated JP logo (small)

Add `assets/icons/jpLogo-animated.svg` to `SHELL` in `sw.js` and bump `CACHE` (currently `thegolfapp-shell-v14`). `jp-logo.js` fetches it when the logo is tapped.

### 7. Supabase docs and temp files (small)

- `docs/SUPABASE_CUTOVER_RUNBOOK.md:5` says the migrations are applied with `supabase db push`. Change it to the `jp-shared-supabase` steps, or mark the runbook as historical.
- `supabase/.temp/` is committed (9 files). Add it to `.gitignore` and run `git rm -r --cached supabase/.temp`.

### 8. Housekeeping (small)

`git status` shows `assets/icons/jpLogo-animated.svg` and `assets/js/components/feedback-report.js` as modified. Only their line endings differ from the shared copies. Commit them with the next sync, or restore them.

## Checked and fine

- Feedback reports match the spec, including edit, marks and attach on the Reports page.
- No service key in the browser. `CLAUDE.md` says never `db push`.

## Test

On a phone:

- Delete a score and a course: the shared confirm appears.
- Save on the society admin page: the working indicator shows only for slow saves.
- Make an invite and a reset code: Share sends the whole message, and the reset link opens Reset password filled in, both here and on the BGS site for Botanic.
- Change your password, then check that your other device is signed out.
