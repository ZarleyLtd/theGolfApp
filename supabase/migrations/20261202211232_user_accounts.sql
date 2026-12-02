-- Connect-style user accounts for theGolfApp.
-- One account (nickname + password) can be linked to one player in each of any number of societies.
-- Roles: is_admin (global) on accounts; 'player' or 'captain' per society on account_societies.
-- Invites are one-time codes (stored as SHA-256 hashes). purpose 'invite' registers a new account or,
-- when redeemed by a signed-in account, adds a society link; purpose 'reset' sets a new password.

create table if not exists thegolfapp.accounts (
  id uuid primary key default gen_random_uuid(),
  handle text not null,
  password_hash text not null,
  is_admin boolean not null default false,
  disabled_at timestamptz null,
  last_seen_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounts_handle_unique unique (handle),
  constraint accounts_handle_format check (handle ~ '^[a-z0-9]{3,20}$')
);

comment on column thegolfapp.accounts.handle is
  'Public username, shown in the UI as "Nickname". Lowercase letters/digits, 3-20 chars.';

create table if not exists thegolfapp.account_societies (
  account_id uuid not null,
  society_id text not null,
  player_id text not null,
  role text not null default 'player',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (account_id, society_id),
  constraint account_societies_role_check check (role in ('player', 'captain')),
  constraint account_societies_player_unique unique (society_id, player_id),
  constraint account_societies_account_fk foreign key (account_id)
    references thegolfapp.accounts (id) on delete cascade,
  constraint account_societies_player_fk foreign key (society_id, player_id)
    references thegolfapp.players (society_id, player_id) on update cascade on delete cascade
);

create table if not exists thegolfapp.invites (
  id uuid primary key default gen_random_uuid(),
  purpose text not null,
  code_hash text not null,
  society_id text null,
  player_id text null,
  role text null,
  make_admin boolean not null default false,
  account_id uuid null,
  issued_by uuid null,
  used_by uuid null,
  label text null,
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_at timestamptz not null default now(),
  constraint invites_code_hash_unique unique (code_hash),
  constraint invites_purpose_check check (purpose in ('invite', 'reset')),
  constraint invites_role_check check (role is null or role in ('player', 'captain')),
  constraint invites_account_fk foreign key (account_id)
    references thegolfapp.accounts (id) on delete cascade,
  constraint invites_issued_by_fk foreign key (issued_by)
    references thegolfapp.accounts (id) on delete set null,
  constraint invites_used_by_fk foreign key (used_by)
    references thegolfapp.accounts (id) on delete set null,
  constraint invites_player_fk foreign key (society_id, player_id)
    references thegolfapp.players (society_id, player_id) on update cascade on delete cascade
);

create table if not exists thegolfapp.sessions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  token_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz null,
  constraint sessions_token_hash_unique unique (token_hash),
  constraint sessions_account_fk foreign key (account_id)
    references thegolfapp.accounts (id) on delete cascade
);

create index if not exists idx_account_societies_society on thegolfapp.account_societies (society_id);
create index if not exists idx_invites_society_pending on thegolfapp.invites (society_id) where used_at is null;
create index if not exists idx_sessions_account on thegolfapp.sessions (account_id);

alter table thegolfapp.accounts enable row level security;
alter table thegolfapp.account_societies enable row level security;
alter table thegolfapp.invites enable row level security;
alter table thegolfapp.sessions enable row level security;
