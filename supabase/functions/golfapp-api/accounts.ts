// Connect-style user accounts for theGolfApp (see docs/SCHEMA_ACCOUNTS.md).
// One account (nickname + password) links to one player in each of any number of societies.
// Roles: accounts.is_admin (global); account_societies.role = 'player' | 'captain' (per society).
// Passwords: bcrypt (bcryptjs, cost 10). Invite/reset codes and session tokens: SHA-256 hex.
// The DB column and API field are `handle`; the UI calls it "Nickname".

import bcrypt from "https://esm.sh/bcryptjs@2.4.3";

const BCRYPT_COST = 10;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const HANDLE_RE = /^[a-z0-9]{3,20}$/;
const SESSION_DAYS = 90;
const INVITE_DAYS = 30;
const RESET_HOURS = 24;

// deno-lint-ignore no-explicit-any
type Sb = any;
type Data = Record<string, unknown>;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type Membership = { societyId: string; playerId: string; role: "player" | "captain" };

export type Actor = {
  accountId: string;
  handle: string;
  isAdmin: boolean;
  societies: Membership[];
};

/* ---------- helpers ---------- */

type RateBucket = { n: number; reset: number };
const rateBuckets = new Map<string, RateBucket>();

function rateOk(key: string, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.reset) {
    rateBuckets.set(key, { n: 1, reset: now + windowMs });
    return true;
  }
  if (bucket.n >= max) return false;
  bucket.n += 1;
  return true;
}

function limit(key: string) {
  if (!rateOk(key)) throw new ApiError("Too many attempts. Try again later.", 429);
}

function clientIp(req: Request) {
  const fwd = req.headers.get("x-forwarded-for") || "";
  return fwd.split(",")[0]!.trim() || req.headers.get("cf-connecting-ip") || "unknown";
}

function randomCode(len = 8) {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  return s;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function normCode(v: unknown) {
  return String(v ?? "").trim().toUpperCase().replace(/[\s-]+/g, "");
}

function normHandle(v: unknown) {
  return String(v ?? "").trim().toLowerCase();
}

function str(v: unknown) {
  return String(v ?? "").trim();
}

async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function validateHandle(handle: string) {
  if (!HANDLE_RE.test(handle)) throw new ApiError("Nickname must be 3 to 20 letters or digits, with no spaces.");
}

function validatePassword(password: string) {
  if (password.length < 8) throw new ApiError("Password must be at least 8 characters.");
  if (password.length > 72) throw new ApiError("Password must be at most 72 characters.");
}

function check(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/* ---------- sessions & actor ---------- */

async function loadMemberships(sb: Sb, accountId: string): Promise<Membership[]> {
  const { data, error } = await sb
    .from("account_societies")
    .select("society_id, player_id, role")
    .eq("account_id", accountId);
  check(error);
  return (data || []).map((r: Data) => ({
    societyId: String(r.society_id),
    playerId: String(r.player_id),
    role: r.role === "captain" ? "captain" : "player",
  }));
}

async function issueSession(sb: Sb, accountId: string) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  const { error } = await sb.from("sessions").insert({
    account_id: accountId,
    token_hash: await sha256Hex(token),
    expires_at: expires,
  });
  check(error);
  await sb.from("accounts").update({ last_seen_at: new Date().toISOString() }).eq("id", accountId);
  return token;
}

/** Returns the signed-in actor for a session token, or null (no token, expired, revoked, disabled). */
export async function readActor(sb: Sb, token: unknown): Promise<Actor | null> {
  const raw = typeof token === "string" ? token.trim() : "";
  if (!raw) return null;
  const { data: sessions, error } = await sb
    .from("sessions")
    .select("id, account_id, last_seen_at")
    .eq("token_hash", await sha256Hex(raw))
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1);
  check(error);
  const session = sessions?.[0];
  if (!session) return null;
  const { data: accounts, error: aErr } = await sb
    .from("accounts")
    .select("id, handle, is_admin, disabled_at")
    .eq("id", session.account_id)
    .limit(1);
  check(aErr);
  const account = accounts?.[0];
  if (!account || account.disabled_at) return null;
  return {
    accountId: String(account.id),
    handle: String(account.handle),
    isAdmin: account.is_admin === true,
    societies: await loadMemberships(sb, String(account.id)),
  };
}

export function isCaptainOf(actor: Actor | null, societyId: string) {
  if (!actor) return false;
  if (actor.isAdmin) return true;
  return actor.societies.some((m) => m.societyId === societyId && m.role === "captain");
}

export function requireCaptain(actor: Actor | null, societyId: string) {
  if (!actor) throw new ApiError("Connect as a captain or admin to do this.", 401);
  if (!societyId || !isCaptainOf(actor, societyId)) {
    throw new ApiError("Only a captain of this society or an admin can do this.", 403);
  }
}

export function requireAdmin(actor: Actor | null) {
  if (!actor) throw new ApiError("Connect as an admin to do this.", 401);
  if (!actor.isAdmin) throw new ApiError("Only an admin can do this.", 403);
}

function requireActor(actor: Actor | null): Actor {
  if (!actor) throw new ApiError("Session expired. Connect again.", 401);
  return actor;
}

/** Account summary returned to the client: memberships enriched with society and player names. */
async function accountSummary(sb: Sb, accountId: string) {
  const { data: rows, error } = await sb
    .from("accounts")
    .select("id, handle, is_admin")
    .eq("id", accountId)
    .limit(1);
  check(error);
  const account = rows?.[0];
  if (!account) throw new ApiError("Account not found", 404);
  const memberships = await loadMemberships(sb, accountId);
  const societyIds = [...new Set(memberships.map((m) => m.societyId))];
  const names = new Map<string, string>();
  const playerNames = new Map<string, string>();
  if (societyIds.length) {
    const { data: socs } = await sb.from("societies").select("society_id, society_name").in("society_id", societyIds);
    for (const s of socs || []) names.set(String(s.society_id), String(s.society_name || s.society_id));
    const { data: players } = await sb
      .from("players")
      .select("society_id, player_id, player_name")
      .in("society_id", societyIds);
    for (const p of players || []) playerNames.set(`${p.society_id}|${p.player_id}`, String(p.player_name || ""));
  }
  return {
    id: String(account.id),
    handle: String(account.handle),
    isAdmin: account.is_admin === true,
    societies: memberships
      .map((m) => ({
        societyId: m.societyId,
        societyName: names.get(m.societyId) || m.societyId,
        playerId: m.playerId,
        playerName: playerNames.get(`${m.societyId}|${m.playerId}`) || "",
        role: m.role,
      }))
      .sort((a, b) => a.societyName.localeCompare(b.societyName)),
  };
}

/* ---------- society websites ---------- */

/**
 * Cleans a society website URL for storage: "" (none) or an https URL ending in "/" when it names a folder,
 * so `new URL("?invite=...", url)` lands on the site's home page.
 */
export function normalizeWebsiteUrl(value: unknown): string {
  const raw = str(value);
  if (!raw) return "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch (_e) {
    throw new ApiError("Website must be a full address, such as https://example.com/");
  }
  if (url.protocol !== "https:") throw new ApiError("Website must start with https://");
  url.search = "";
  url.hash = "";
  const last = url.pathname.split("/").pop() || "";
  if (last && !last.includes(".")) url.pathname += "/";
  return url.href;
}

/** Website URLs by society id, for the societies that have one. */
async function societyWebsites(sb: Sb, societyIds: string[]) {
  const sites = new Map<string, string>();
  if (!societyIds.length) return sites;
  const { data, error } = await sb.from("societies").select("society_id, website_url").in("society_id", societyIds);
  check(error);
  for (const s of data || []) {
    const url = String(s.website_url || "").trim();
    if (url) sites.set(String(s.society_id), url);
  }
  return sites;
}

/**
 * Where a reset-code message should send this account: its societies' website when it is a player (not a
 * captain or admin) and every linked society has the same one (for example a Botanic-only player goes to BGS);
 * otherwise "" (theGolfApp).
 */
async function websiteForAccount(sb: Sb, account: { id: unknown; is_admin?: unknown }) {
  if (account.is_admin === true) return "";
  const memberships = await loadMemberships(sb, String(account.id));
  if (!memberships.length || memberships.some((m) => m.role === "captain")) return "";
  const sites = await societyWebsites(sb, memberships.map((m) => m.societyId));
  const urls = new Set(memberships.map((m) => sites.get(m.societyId) || ""));
  return urls.size === 1 ? [...urls][0]! : "";
}

/* ---------- invites ---------- */

async function findPendingInvite(sb: Sb, code: string, purpose: "invite" | "reset") {
  const { data, error } = await sb
    .from("invites")
    .select("*")
    .eq("code_hash", await sha256Hex(code))
    .eq("purpose", purpose)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1);
  check(error);
  return data?.[0] || null;
}

/** Atomically marks the invite used; returns false if someone else used it first. */
async function claimInvite(sb: Sb, inviteId: string) {
  const { data, error } = await sb
    .from("invites")
    .update({ used_at: new Date().toISOString() })
    .eq("id", inviteId)
    .is("used_at", null)
    .select("id");
  check(error);
  return !!(data && data.length);
}

async function unclaimInvite(sb: Sb, inviteId: string) {
  await sb.from("invites").update({ used_at: null, used_by: null }).eq("id", inviteId);
}

async function playerIsLinked(sb: Sb, societyId: string, playerId: string) {
  const { data, error } = await sb
    .from("account_societies")
    .select("account_id")
    .eq("society_id", societyId)
    .eq("player_id", playerId)
    .limit(1);
  check(error);
  return !!(data && data.length);
}

async function describeInvite(sb: Sb, invite: Data) {
  let societyName = "";
  let playerName = "";
  if (invite.society_id) {
    const { data: s } = await sb.from("societies").select("society_name").eq("society_id", invite.society_id).limit(1);
    societyName = String(s?.[0]?.society_name || invite.society_id);
  }
  if (invite.society_id && invite.player_id) {
    const { data: p } = await sb
      .from("players")
      .select("player_name")
      .eq("society_id", invite.society_id)
      .eq("player_id", invite.player_id)
      .limit(1);
    playerName = String(p?.[0]?.player_name || "");
  }
  return {
    societyId: invite.society_id ? String(invite.society_id) : "",
    societyName,
    playerId: invite.player_id ? String(invite.player_id) : "",
    playerName,
    role: invite.role ? String(invite.role) : "",
    makeAdmin: invite.make_admin === true,
  };
}

/* ---------- public account actions ---------- */

export async function previewInvite(sb: Sb, req: Request, data: Data) {
  limit("preview:" + clientIp(req));
  const code = normCode(data.inviteCode);
  if (!code) throw new ApiError("Invite code is required");
  const invite = await findPendingInvite(sb, code, "invite");
  if (!invite) throw new ApiError("Invite code is invalid, used, or expired", 403);
  return { success: true, invite: await describeInvite(sb, invite) };
}

export async function registerAccount(sb: Sb, req: Request, data: Data) {
  limit("register:" + clientIp(req));
  const code = normCode(data.inviteCode);
  const handle = normHandle(data.handle);
  const password = String(data.password ?? "");
  if (!code) throw new ApiError("Invite code is required");
  validateHandle(handle);
  validatePassword(password);

  const invite = await findPendingInvite(sb, code, "invite");
  if (!invite) throw new ApiError("Invite code is invalid, used, or expired", 403);

  const { data: taken } = await sb.from("accounts").select("id").eq("handle", handle).limit(1);
  if (taken && taken.length) throw new ApiError("That nickname is already taken");
  if (invite.society_id && (await playerIsLinked(sb, invite.society_id, invite.player_id))) {
    throw new ApiError("That player already has an account. Ask your captain for help.");
  }
  if (!(await claimInvite(sb, invite.id))) throw new ApiError("Invite code is invalid, used, or expired", 403);

  const { data: created, error: insErr } = await sb
    .from("accounts")
    .insert({ handle, password_hash: bcrypt.hashSync(password, BCRYPT_COST), is_admin: invite.make_admin === true })
    .select("id")
    .single();
  if (insErr || !created) {
    await unclaimInvite(sb, invite.id);
    if (insErr?.code === "23505") throw new ApiError("That nickname is already taken");
    throw new Error(insErr?.message || "Could not create account");
  }
  const accountId = String(created.id);

  if (invite.society_id) {
    const { error: linkErr } = await sb.from("account_societies").insert({
      account_id: accountId,
      society_id: invite.society_id,
      player_id: invite.player_id,
      role: invite.role === "captain" ? "captain" : "player",
    });
    if (linkErr) {
      await sb.from("accounts").delete().eq("id", accountId);
      await unclaimInvite(sb, invite.id);
      if (linkErr.code === "23505") throw new ApiError("That player already has an account.");
      throw new Error(linkErr.message);
    }
  }
  await sb.from("invites").update({ used_by: accountId }).eq("id", invite.id);

  const sessionToken = await issueSession(sb, accountId);
  return { success: true, sessionToken, account: await accountSummary(sb, accountId) };
}

/** A signed-in account redeems an invite to add a society link (or admin rights). */
export async function redeemInvite(sb: Sb, actorIn: Actor | null, req: Request, data: Data) {
  const actor = requireActor(actorIn);
  limit("redeem:" + clientIp(req));
  const code = normCode(data.inviteCode);
  if (!code) throw new ApiError("Invite code is required");
  const invite = await findPendingInvite(sb, code, "invite");
  if (!invite) throw new ApiError("Invite code is invalid, used, or expired", 403);
  if (invite.society_id) {
    if (actor.societies.some((m) => m.societyId === invite.society_id)) {
      throw new ApiError("Your account is already linked to a player in that society.");
    }
    if (await playerIsLinked(sb, invite.society_id, invite.player_id)) {
      throw new ApiError("That player already has an account. Ask your captain for help.");
    }
  }
  if (!(await claimInvite(sb, invite.id))) throw new ApiError("Invite code is invalid, used, or expired", 403);
  if (invite.society_id) {
    const { error } = await sb.from("account_societies").insert({
      account_id: actor.accountId,
      society_id: invite.society_id,
      player_id: invite.player_id,
      role: invite.role === "captain" ? "captain" : "player",
    });
    if (error) {
      await unclaimInvite(sb, invite.id);
      if (error.code === "23505") throw new ApiError("That player already has an account.");
      throw new Error(error.message);
    }
  }
  if (invite.make_admin) {
    await sb.from("accounts").update({ is_admin: true, updated_at: new Date().toISOString() }).eq("id", actor.accountId);
  }
  await sb.from("invites").update({ used_by: actor.accountId }).eq("id", invite.id);
  return { success: true, account: await accountSummary(sb, actor.accountId) };
}

export async function connectAccount(sb: Sb, req: Request, data: Data) {
  limit("connect:" + clientIp(req));
  const handle = normHandle(data.handle);
  const password = String(data.password ?? "");
  if (!handle || !password) throw new ApiError("Nickname and password are required");
  limit("connect-h:" + handle);
  const { data: rows, error } = await sb
    .from("accounts")
    .select("id, password_hash, disabled_at")
    .eq("handle", handle)
    .limit(1);
  check(error);
  const account = rows?.[0];
  if (!account || !bcrypt.compareSync(password, String(account.password_hash))) {
    throw new ApiError("Nickname or password is wrong", 403);
  }
  if (account.disabled_at) throw new ApiError("This account has been disabled.", 403);
  const sessionToken = await issueSession(sb, String(account.id));
  return { success: true, sessionToken, account: await accountSummary(sb, String(account.id)) };
}

export async function whoAmI(sb: Sb, actor: Actor | null, token: unknown) {
  if (!actor) throw new ApiError("Session expired. Connect again.", 401);
  const now = new Date().toISOString();
  await sb
    .from("sessions")
    .update({ last_seen_at: now, expires_at: new Date(Date.now() + SESSION_DAYS * 86400000).toISOString() })
    .eq("token_hash", await sha256Hex(String(token).trim()));
  await sb.from("accounts").update({ last_seen_at: now }).eq("id", actor.accountId);
  return { success: true, account: await accountSummary(sb, actor.accountId) };
}

export async function signOut(sb: Sb, token: unknown) {
  const raw = typeof token === "string" ? token.trim() : "";
  if (raw) {
    await sb
      .from("sessions")
      .update({ revoked_at: new Date().toISOString() })
      .eq("token_hash", await sha256Hex(raw))
      .is("revoked_at", null);
  }
  return { success: true };
}

export async function resetPassword(sb: Sb, req: Request, data: Data) {
  limit("reset:" + clientIp(req));
  const handle = normHandle(data.handle);
  const code = normCode(data.resetCode);
  const newPassword = String(data.newPassword ?? "");
  if (!handle || !code) throw new ApiError("Nickname and reset code are required");
  validatePassword(newPassword);
  const { data: rows } = await sb.from("accounts").select("id, disabled_at").eq("handle", handle).limit(1);
  const account = rows?.[0];
  if (!account) throw new ApiError("Nickname or reset code is wrong", 403);
  if (account.disabled_at) throw new ApiError("This account has been disabled.", 403);
  const invite = await findPendingInvite(sb, code, "reset");
  if (!invite || String(invite.account_id) !== String(account.id)) {
    throw new ApiError("Nickname or reset code is wrong", 403);
  }
  if (!(await claimInvite(sb, invite.id))) throw new ApiError("Nickname or reset code is wrong", 403);
  const now = new Date().toISOString();
  const { error } = await sb
    .from("accounts")
    .update({ password_hash: bcrypt.hashSync(newPassword, BCRYPT_COST), updated_at: now })
    .eq("id", account.id);
  check(error);
  await sb.from("invites").update({ used_by: account.id }).eq("id", invite.id);
  await sb.from("sessions").update({ revoked_at: now }).eq("account_id", account.id).is("revoked_at", null);
  return { success: true };
}

/* ---------- captain / admin management ---------- */

async function getAccount(sb: Sb, accountId: string) {
  if (!accountId) throw new ApiError("accountId is required");
  const { data, error } = await sb.from("accounts").select("id, handle, is_admin").eq("id", accountId).limit(1);
  check(error);
  if (!data?.[0]) throw new ApiError("Account not found", 404);
  return data[0];
}

async function getMembership(sb: Sb, accountId: string, societyId: string) {
  const { data, error } = await sb
    .from("account_societies")
    .select("player_id, role")
    .eq("account_id", accountId)
    .eq("society_id", societyId)
    .limit(1);
  check(error);
  return data?.[0] || null;
}

/**
 * Issue a one-time code.
 * purpose 'invite': { societyId, playerId, role: 'player'|'captain' } — captains may issue player invites
 *   for their society; captain invites need an admin. { makeAdmin: true } with no society = admin invite (admin only).
 * purpose 'reset': { accountId, societyId? } — admin for anyone; a captain for non-admin accounts in their society.
 */
export async function issueInvite(sb: Sb, actor: Actor | null, societyIdCtx: string, data: Data) {
  const purpose = str(data.purpose) || "invite";
  const societyId = (str(data.societyId) || societyIdCtx).toLowerCase();
  const label = str(data.label).slice(0, 80) || null;
  const code = randomCode(8);
  const base = { code_hash: await sha256Hex(code), label, issued_by: actor?.accountId ?? null };

  if (purpose === "reset") {
    const accountId = str(data.accountId);
    const target = await getAccount(sb, accountId);
    if (!actor?.isAdmin) {
      requireCaptain(actor, societyId);
      if (!(await getMembership(sb, accountId, societyId))) {
        throw new ApiError("That account is not linked to this society.", 403);
      }
      if (target.is_admin) throw new ApiError("Only an admin can reset an admin's password.", 403);
    }
    const expiresAt = new Date(Date.now() + RESET_HOURS * 3600000);
    const { error } = await sb.from("invites").insert({
      ...base,
      purpose: "reset",
      account_id: accountId,
      society_id: societyId || null,
      expires_at: expiresAt.toISOString(),
    });
    check(error);
    return {
      success: true,
      code,
      purpose: "reset",
      handle: target.handle,
      expiresAt: expiresAt.toISOString(),
      websiteUrl: await websiteForAccount(sb, target),
    };
  }

  if (purpose !== "invite") throw new ApiError("purpose must be invite or reset");
  const makeAdmin = data.makeAdmin === true || data.makeAdmin === "true";
  const role = str(data.role) === "captain" ? "captain" : "player";
  const playerId = str(data.playerId);
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86400000);

  if (makeAdmin || role === "captain") requireAdmin(actor);
  else requireCaptain(actor, societyId);

  if (!societyId || !playerId) {
    if (!makeAdmin) throw new ApiError("Choose the player this invite is for.");
    const { error } = await sb.from("invites").insert({
      ...base,
      purpose: "invite",
      make_admin: true,
      expires_at: expiresAt.toISOString(),
    });
    check(error);
    return { success: true, code, purpose: "invite", makeAdmin: true, expiresAt: expiresAt.toISOString() };
  }

  const { data: players, error: pErr } = await sb
    .from("players")
    .select("player_name")
    .eq("society_id", societyId)
    .eq("player_id", playerId)
    .limit(1);
  check(pErr);
  if (!players?.[0]) throw new ApiError("Player not found in this society", 404);
  if (await playerIsLinked(sb, societyId, playerId)) throw new ApiError("That player already has an account.");

  // One live invite per player: retire any older pending ones.
  await sb
    .from("invites")
    .update({ used_at: new Date().toISOString() })
    .eq("purpose", "invite")
    .eq("society_id", societyId)
    .eq("player_id", playerId)
    .is("used_at", null);

  const { error } = await sb.from("invites").insert({
    ...base,
    purpose: "invite",
    society_id: societyId,
    player_id: playerId,
    role,
    make_admin: makeAdmin,
    expires_at: expiresAt.toISOString(),
  });
  check(error);
  return {
    success: true,
    code,
    purpose: "invite",
    playerName: String(players[0].player_name || ""),
    role,
    makeAdmin,
    expiresAt: expiresAt.toISOString(),
    // Players go to the society's own site; captains and admins manage the society here.
    websiteUrl: role === "player" && !makeAdmin ? (await societyWebsites(sb, [societyId])).get(societyId) || "" : "",
  };
}

export async function revokeInvite(sb: Sb, actor: Actor | null, data: Data) {
  const inviteId = str(data.inviteId);
  if (!inviteId) throw new ApiError("inviteId is required");
  const { data: rows, error } = await sb.from("invites").select("id, society_id, role, make_admin").eq("id", inviteId).limit(1);
  check(error);
  const invite = rows?.[0];
  if (!invite) throw new ApiError("Invite not found", 404);
  if (invite.society_id && invite.role !== "captain" && !invite.make_admin) requireCaptain(actor, String(invite.society_id));
  else requireAdmin(actor);
  await sb.from("invites").update({ used_at: new Date().toISOString() }).eq("id", inviteId).is("used_at", null);
  return { success: true };
}

/** Players of a society with their linked account (if any), plus pending codes for that society. */
export async function listSocietyAccounts(sb: Sb, actor: Actor | null, societyId: string) {
  requireCaptain(actor, societyId);
  const [{ data: players, error: pErr }, { data: links, error: lErr }, { data: invites, error: iErr }] = await Promise.all([
    sb.from("players").select("player_id, player_name").eq("society_id", societyId).order("player_name"),
    sb.from("account_societies").select("account_id, player_id, role").eq("society_id", societyId),
    sb
      .from("invites")
      .select("id, purpose, player_id, role, account_id, expires_at, created_at")
      .eq("society_id", societyId)
      .is("used_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false }),
  ]);
  check(pErr);
  check(lErr);
  check(iErr);
  const accountIds = [...new Set((links || []).map((l: Data) => String(l.account_id)))];
  for (const i of invites || []) if (i.account_id) accountIds.push(String(i.account_id));
  const accounts = new Map<string, Data>();
  if (accountIds.length) {
    const { data: accs } = await sb
      .from("accounts")
      .select("id, handle, is_admin, disabled_at, last_seen_at")
      .in("id", [...new Set(accountIds)]);
    for (const a of accs || []) accounts.set(String(a.id), a);
  }
  const linkByPlayer = new Map<string, Data>();
  for (const l of links || []) linkByPlayer.set(String(l.player_id), l);
  const playerNames = new Map<string, string>();
  for (const p of players || []) playerNames.set(String(p.player_id), String(p.player_name || ""));

  return {
    success: true,
    players: (players || []).map((p: Data) => {
      const link = linkByPlayer.get(String(p.player_id));
      const acc = link ? accounts.get(String(link.account_id)) : null;
      return {
        playerId: String(p.player_id),
        playerName: String(p.player_name || ""),
        account: acc
          ? {
              id: String(acc.id),
              handle: String(acc.handle),
              role: link!.role,
              isAdmin: acc.is_admin === true,
              disabled: !!acc.disabled_at,
              lastSeenAt: acc.last_seen_at,
            }
          : null,
      };
    }),
    invites: (invites || []).map((i: Data) => ({
      id: String(i.id),
      purpose: i.purpose,
      playerId: i.player_id ? String(i.player_id) : "",
      playerName: i.player_id ? playerNames.get(String(i.player_id)) || "" : "",
      role: i.role || "",
      handle: i.account_id ? String(accounts.get(String(i.account_id))?.handle || "") : "",
      expiresAt: i.expires_at,
    })),
  };
}

/** Remove an account's link to a society. Captains may unlink players; unlinking a captain needs an admin. */
export async function unlinkAccount(sb: Sb, actor: Actor | null, societyIdCtx: string, data: Data) {
  const accountId = str(data.accountId);
  const societyId = (str(data.societyId) || societyIdCtx).toLowerCase();
  requireCaptain(actor, societyId);
  const membership = await getMembership(sb, accountId, societyId);
  if (!membership) throw new ApiError("That account is not linked to this society.", 404);
  if (membership.role === "captain") requireAdmin(actor);
  const { error } = await sb.from("account_societies").delete().eq("account_id", accountId).eq("society_id", societyId);
  check(error);
  return { success: true };
}

/** Admin links an existing account (their own or anyone's) to a player in any society. */
export async function linkAccount(sb: Sb, actor: Actor | null, societyIdCtx: string, data: Data) {
  requireAdmin(actor);
  const accountId = str(data.accountId);
  const societyId = (str(data.societyId) || societyIdCtx).toLowerCase();
  const playerId = str(data.playerId);
  const role = str(data.role) === "captain" ? "captain" : "player";
  if (!societyId || !playerId) throw new ApiError("Choose the society and player to link.");
  const account = await getAccount(sb, accountId);
  const { data: players, error: pErr } = await sb
    .from("players")
    .select("player_name")
    .eq("society_id", societyId)
    .eq("player_id", playerId)
    .limit(1);
  check(pErr);
  if (!players?.[0]) throw new ApiError("Player not found in this society", 404);
  const existing = await getMembership(sb, accountId, societyId);
  if (existing) {
    if (existing.player_id === playerId) return { success: true, alreadyLinked: true };
    throw new ApiError(`${account.handle} is already linked to another player in this society. Unlink that first.`);
  }
  if (await playerIsLinked(sb, societyId, playerId)) {
    throw new ApiError("That player is already linked to another account. Unlink it first.");
  }
  const { error } = await sb.from("account_societies").insert({
    account_id: accountId,
    society_id: societyId,
    player_id: playerId,
    role,
  });
  if (error) {
    if (error.code === "23505") throw new ApiError("That player or account is already linked in this society.");
    throw new Error(error.message);
  }
  // Any pending invite for this player is no longer needed.
  await sb
    .from("invites")
    .update({ used_at: new Date().toISOString() })
    .eq("purpose", "invite")
    .eq("society_id", societyId)
    .eq("player_id", playerId)
    .is("used_at", null);
  return { success: true, handle: account.handle, playerName: String(players[0].player_name || ""), role };
}

export async function setSocietyRole(sb: Sb, actor: Actor | null, societyIdCtx: string, data: Data) {
  requireAdmin(actor);
  const accountId = str(data.accountId);
  const societyId = (str(data.societyId) || societyIdCtx).toLowerCase();
  const role = str(data.role);
  if (role !== "player" && role !== "captain") throw new ApiError("role must be player or captain");
  const { data: rows, error } = await sb
    .from("account_societies")
    .update({ role, updated_at: new Date().toISOString() })
    .eq("account_id", accountId)
    .eq("society_id", societyId)
    .select("account_id");
  check(error);
  if (!rows?.length) throw new ApiError("That account is not linked to this society.", 404);
  return { success: true, role };
}

export async function listAccounts(sb: Sb, actor: Actor | null) {
  requireAdmin(actor);
  const { data: accounts, error } = await sb
    .from("accounts")
    .select("id, handle, is_admin, disabled_at, last_seen_at, created_at")
    .order("handle");
  check(error);
  const { data: links } = await sb.from("account_societies").select("account_id, society_id, player_id, role");
  const { data: socs } = await sb.from("societies").select("society_id, society_name");
  const socNames = new Map<string, string>();
  for (const s of socs || []) socNames.set(String(s.society_id), String(s.society_name || s.society_id));
  const societyIds = [...new Set((links || []).map((l: Data) => String(l.society_id)))];
  const playerNames = new Map<string, string>();
  if (societyIds.length) {
    const { data: players } = await sb.from("players").select("society_id, player_id, player_name").in("society_id", societyIds);
    for (const p of players || []) playerNames.set(`${p.society_id}|${p.player_id}`, String(p.player_name || ""));
  }
  const { data: pending } = await sb
    .from("invites")
    .select("id, created_at, expires_at, label")
    .eq("purpose", "invite")
    .eq("make_admin", true)
    .is("society_id", null)
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString());
  return {
    success: true,
    accounts: (accounts || []).map((a: Data) => ({
      id: String(a.id),
      handle: String(a.handle),
      isAdmin: a.is_admin === true,
      disabled: !!a.disabled_at,
      lastSeenAt: a.last_seen_at,
      createdAt: a.created_at,
      societies: (links || [])
        .filter((l: Data) => String(l.account_id) === String(a.id))
        .map((l: Data) => ({
          societyId: String(l.society_id),
          societyName: socNames.get(String(l.society_id)) || String(l.society_id),
          playerId: String(l.player_id),
          playerName: playerNames.get(`${l.society_id}|${l.player_id}`) || "",
          role: l.role,
        })),
    })),
    adminInvites: (pending || []).map((i: Data) => ({
      id: String(i.id),
      label: i.label || "",
      createdAt: i.created_at,
      expiresAt: i.expires_at,
    })),
  };
}

export async function setAccountAdmin(sb: Sb, actor: Actor | null, data: Data) {
  requireAdmin(actor);
  const accountId = str(data.accountId);
  const isAdmin = data.isAdmin === true || data.isAdmin === "true";
  if (!isAdmin && accountId === actor!.accountId) throw new ApiError("You can't remove your own admin rights.");
  await getAccount(sb, accountId);
  const { error } = await sb.from("accounts").update({ is_admin: isAdmin, updated_at: new Date().toISOString() }).eq("id", accountId);
  check(error);
  return { success: true, isAdmin };
}

export async function setAccountDisabled(sb: Sb, actor: Actor | null, data: Data) {
  requireAdmin(actor);
  const accountId = str(data.accountId);
  const disabled = data.disabled === true || data.disabled === "true";
  if (disabled && accountId === actor!.accountId) throw new ApiError("You can't disable your own account.");
  await getAccount(sb, accountId);
  const now = new Date().toISOString();
  const { error } = await sb
    .from("accounts")
    .update({ disabled_at: disabled ? now : null, updated_at: now })
    .eq("id", accountId);
  check(error);
  if (disabled) {
    await sb.from("sessions").update({ revoked_at: now }).eq("account_id", accountId).is("revoked_at", null);
  }
  return { success: true, disabled };
}
