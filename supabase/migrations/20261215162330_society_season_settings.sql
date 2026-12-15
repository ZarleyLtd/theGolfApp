-- Per-season Overall competition settings. `societies.status` holds the current settings; when they change,
-- golfapp-api first freezes the old value here for every earlier season that has outings (season.ts,
-- freezeSeasonStatus), so earlier seasons' leaderboards don't change. A season with no row uses societies.status.
create table if not exists thegolfapp.society_season_settings (
  society_id text not null references thegolfapp.societies (society_id) on delete cascade,
  season_year integer not null check (season_year between 1900 and 2999),
  status text not null default '',
  updated_at timestamptz not null default now(),
  primary key (society_id, season_year)
);

comment on table thegolfapp.society_season_settings is
  'Overall competition settings (societies.status format) frozen per season when the society''s settings changed.';

alter table thegolfapp.society_season_settings enable row level security;

grant select, insert, update, delete on thegolfapp.society_season_settings to service_role;
