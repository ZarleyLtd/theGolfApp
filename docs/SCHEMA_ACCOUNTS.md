# Schema: user accounts

Migration: `supabase/migrations/20261202211232_user_accounts.sql`. API: `supabase/functions/golfapp-api/accounts.ts`,
documented in `SUPABASE_API_CONTRACT.md` → *Accounts and roles*. Client: `assets/js/utils/account-session.js`.

This follows the shared Connect-style account pattern (`cursor-sites-shared/account/USER_ACCOUNT.md`). In the UI the
username is called **Nickname**; the column is `handle`.

## Tables (schema `thegolfapp`)

| Table | Purpose |
|---|---|
| `accounts` | One row per person: `handle` (unique, `^[a-z0-9]{3,20}$`), bcrypt `password_hash`, `is_admin`, `disabled_at`, `last_seen_at`. |
| `account_societies` | Links an account to **one player per society**. PK `(account_id, society_id)`; unique `(society_id, player_id)` so a player belongs to at most one account. `role` is `player` or `captain`. Cascades when the account or player is deleted. |
| `invites` | One-time codes, stored as SHA-256 `code_hash`. `purpose = 'invite'` (with `society_id` + `player_id` + `role`, and/or `make_admin`) registers a new account or, redeemed while connected, adds a society link. `purpose = 'reset'` (with `account_id`) sets a new password. `used_at` marks used or revoked; `issued_by` / `used_by` record who. |
| `sessions` | SHA-256 `token_hash` of the browser's session token; 90-day sliding expiry; `revoked_at` on sign-out, password reset or disable. |

RLS is enabled with no policies, so only the Edge Function (service role) can read these tables.

## Roles

- **Admin** (`accounts.is_admin`): every society, plus Societies, Courses, Settings and Accounts pages.
- **Captain** (`account_societies.role = 'captain'`): `admin/society-admin.html` for that society, where they issue
  player invites and unlink players from Edit Player. Reset codes and roles are managed by admins on the Accounts page.
- **Player**: identity only; the scorecard defaults to their player. Guests can still view everything and enter scores.

## Rollout

1. The API ships with role checks **off**. They switch on with the function secret `GOLFAPP_ENFORCE_ROLES=1`
   (`supabase secrets set GOLFAPP_ENFORCE_ROLES=1`; no redeploy needed for new instances, but redeploying forces it).
2. The first admin registers with an admin invite inserted by SQL:
   `insert into thegolfapp.invites (purpose, code_hash, make_admin, expires_at, label)
    values ('invite', encode(sha256(convert_to('<CODE>', 'UTF8')), 'hex'), true, now() + interval '7 days', 'bootstrap');`
   (codes are upper-case, no spaces).
3. Invites are issued from **Edit Player** (Link / Unlink / Invite beside the Player Name label). The message to
   copy carries an invite link (`index.html?societyId=<id>&invite=<code>`), handled by `openInviteFromLink()` in
   `account-session.js`. A guest gets Connect (connecting links that account; *Register new user* opens Register
   with the code filled in). Someone already connected gets a one-tap confirmation, with *Not me* to sign out and
   connect as someone else. Then a
   welcome message and that society's Home page. Admins can also
   **Link** any existing account, including their own, to a player there or from `admin/accounts.html` → *Link to player*.
   The players list marks linked players with a link icon. On `admin/accounts.html` (admins), tap an account to see
   its societies and players and to Link / Unlink, *Make captain* / *Make player* per society, issue a reset code,
   *Make admin*, or disable it.
4. When captains are set up, turn the role checks on.

## Society websites

`societies.website_url` (migration `20261209200350_society_website_url.sql`) names a society's own site, such as BGS
for `botanic`. When it is set, player invite links and player reset-code messages send people there instead of
theGolfApp; captains and admins keep using theGolfApp. See *Society websites* in `SUPABASE_API_CONTRACT.md`.
