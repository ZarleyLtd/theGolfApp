-- A society's own website (for example BGS for 'botanic'). When set, invite links and reset-code messages for that
-- society's players send them to this site instead of theGolfApp. The site must handle ?invite=<code>.
alter table thegolfapp.societies add column if not exists website_url text null;

comment on column thegolfapp.societies.website_url is
  'Optional https URL of the society''s own site. Invite and reset messages for its players link here instead of theGolfApp.';
