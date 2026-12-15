-- A society's season end (day and month, 'MM-DD'). A season ends on this date and starts the day after the previous
-- one; it is keyed by the calendar year it ends in. Default 31 December (calendar-year seasons). 29 February is not
-- allowed. Rule: supabase/functions/golfapp-api/season.ts (and BGS's identical copy).
alter table thegolfapp.societies add column if not exists season_end text not null default '12-31';

alter table thegolfapp.societies drop constraint if exists societies_season_end_check;
alter table thegolfapp.societies add constraint societies_season_end_check check (
  season_end ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
  and substr(season_end, 4, 2)::int <= case substr(season_end, 1, 2)
    when '02' then 28
    when '04' then 30 when '06' then 30 when '09' then 30 when '11' then 30
    else 31 end
);

comment on column thegolfapp.societies.season_end is
  'Season end as MM-DD (default 12-31). Seasons are keyed by the calendar year they end in.';
