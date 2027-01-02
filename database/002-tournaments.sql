-- Tournament lists from Listhammer, for statistics. Run it in the SQL editor after names.sql.
-- Running it again is safe. scripts/tournaments.mjs fills these tables.
--
-- They're apart from saved lists, so none of this is in the public search. They hold no
-- player names, and not the text a player submitted, which can have personal details in it.

create table if not exists public.tournaments (
  id text primary key,
  name text not null,
  starts_on date not null,
  players int,
  rounds int
);
create table if not exists public.tournament_lists (
  id text primary key,                 -- a hash of Listhammer's id for the list
  tournament_id text not null references public.tournaments on delete cascade,
  faction text not null,               -- as Listhammer has it
  army_id text,                        -- null if the list couldn't be read
  season text,
  points_limit int,
  points int,                          -- the total written on the list
  points_from date,                    -- the points update it was written for. Null if it can't be told
  wins int not null,
  draws int not null,
  losses int not null,
  missed_units int not null,           -- lines that should be a unit, but aren't one in our data
  missed_options int not null,         -- the same for anything else
  imported_at timestamptz not null default now()
);
create index if not exists tournament_lists_tournament on public.tournament_lists (tournament_id);

-- The same as list_units and list_options, for these lists.
create table if not exists public.tournament_units (
  list_id text not null references public.tournament_lists on delete cascade,
  position int not null,
  unit_id text not null,
  section text not null,               -- 'regiment', 'auxiliary' or 'renown'
  regiment int,
  is_leader boolean not null,
  is_general boolean not null,
  is_reinforced boolean not null,
  points int,                          -- our price when it was imported, whatever the list says. Null in a Regiment of Renown
  primary key (list_id, position)
);
create index if not exists tournament_units_unit on public.tournament_units (unit_id);
create table if not exists public.tournament_options (
  list_id text not null references public.tournament_lists on delete cascade,
  option_id text not null,
  unit_position int
);
create index if not exists tournament_options_list on public.tournament_options (list_id);
create index if not exists tournament_options_option on public.tournament_options (option_id);

-- No policies, so the web page can't read or change any of it.
alter table public.tournaments enable row level security;
alter table public.tournament_lists enable row level security;
alter table public.tournament_units enable row level security;
alter table public.tournament_options enable row level security;
revoke all on public.tournaments, public.tournament_lists, public.tournament_units, public.tournament_options from anon, authenticated;

-- ---------- For your own queries ----------

create or replace view stats.tournament_lists as
  select l.id, t.name as tournament, t.starts_on, t.players, t.rounds, l.faction, a.name as army, a.alliance, l.season, l.points_limit, l.points,
    l.wins, l.draws, l.losses, l.missed_units, l.missed_options, l.points_from,
    -- Null when the event was too soon after the newest update to tell.
    case when t.starts_on < stats.latest_points(l.army_id) then false else l.points_from >= stats.latest_points(l.army_id) end as on_current_points
  from public.tournament_lists l join public.tournaments t on t.id = l.tournament_id left join public.armies a on a.id = l.army_id;
create or replace view stats.tournament_units as
  select l.id as list_id, l.tournament, l.starts_on, l.players, l.army, l.alliance, l.season, l.wins, l.draws, l.losses,
    d.name as unit, d.family, u.section, u.regiment, u.is_leader, u.is_general, u.is_reinforced, u.points, l.on_current_points
  from stats.tournament_lists l join public.tournament_units u on u.list_id = l.id left join public.units d on d.id = u.unit_id;
create or replace view stats.tournament_options as
  select l.id as list_id, l.tournament, l.starts_on, l.players, l.army, l.alliance, l.season, l.wins, l.draws, l.losses,
    o.kind, o.name as option, o.points, d.name as unit, l.on_current_points
  from stats.tournament_lists l join public.tournament_options x on x.list_id = l.id left join public.options o on o.id = x.option_id
    left join public.tournament_units u on u.list_id = l.id and u.position = x.unit_position left join public.units d on d.id = u.unit_id;
