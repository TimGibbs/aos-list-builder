-- The database behind accounts and public lists, in standard Postgres. Paste the whole
-- file into the SQL editor in Supabase and run it, then do the same with names.sql.
-- Running it again is safe and keeps every saved list. Later changes to the tables go
-- in files of their own, 002 and so on, to run in order on a new database.
--
-- The web page can't touch the tables. It can only call the functions granted at the
-- end, which check who's asking. In the SQL editor you can query everything.

-- ---------- Who's asking ----------

-- This part is all that depends on Supabase. Elsewhere, point it at that service's users.
create schema if not exists private;
create table if not exists public.people (
  id uuid primary key references auth.users on delete cascade
);
create or replace function private.me() returns uuid language sql stable set search_path = '' as $$
  select auth.uid()
$$;
-- Anyone publishing without an account has an anonymous id, which isn't an account.
create or replace function private.has_account() returns boolean language sql stable set search_path = '' as $$
  select auth.uid() is not null and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;
-- Takes everything of theirs with it.
create or replace function private.remove(who uuid, only_anonymous boolean) returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = who and (is_anonymous or not only_anonymous)
$$;

-- ---------- What the ids in a list mean. Filled by names.sql ----------

create table if not exists public.armies (
  id text primary key,
  name text not null,
  alliance text not null,
  parents text[] not null default '{}' -- for an Army of Renown, the armies it's from
);
create table if not exists public.units (
  id text primary key,
  name text not null,
  family text not null,                -- the same for the printed and seasonal versions of a unit
  points int                           -- today's price. Null for one only found in a Regiment of Renown
);
create table if not exists public.options (
  id text primary key,
  kind text not null,                  -- such as 'Heroic trait', 'Spell lore' or 'Regiment of Renown'
  name text not null,
  points int
);

-- When points changed, with every update kept.
create table if not exists public.points_updates (
  date date primary key,
  name text not null,
  army_ids text[]                      -- the armies it changed. Null for all of them
);

-- ---------- Lists ----------

create table if not exists public.lists (
  id text primary key check (id ~ '^[a-z0-9-]{6,40}$'),
  owner uuid not null references public.people on delete cascade,
  name text not null default '',
  army_id text,
  season text,
  points_limit int,
  points int,                          -- what the page made it come to when it was saved
  tags text[] not null default '{}',
  is_public boolean not null,
  is_finished boolean not null,        -- broke no rules when it was saved
  is_copy boolean not null,            -- copied from another list and not changed since
  is_deleted boolean not null default false, -- kept, empty, so other devices know to remove it
  is_listed boolean generated always as (is_public and is_finished and not is_copy and not is_deleted) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,            -- when anyone could first find it
  edited_ms bigint not null,           -- the device's clock, to tell which of two versions is newer
  visibility_ms bigint not null,
  contains text[] not null default '{}', -- unit families and Regiment of Renown, for searching
  body jsonb                           -- the list just as the page uses it
);
alter table public.lists add column if not exists dated date;       -- the day its units or choices last changed
alter table public.lists add column if not exists points_from date; -- the points update it was made on
create index if not exists lists_owner on public.lists (owner, updated_at);
create index if not exists lists_newest on public.lists (published_at desc, id desc) where is_listed;
create index if not exists lists_contains on public.lists using gin (contains);

-- A row for each unit in a list, and for each other choice. Made from the body on saving.
create table if not exists public.list_units (
  list_id text not null references public.lists on delete cascade,
  position int not null,
  unit_id text not null,
  section text not null,               -- 'regiment', 'auxiliary' or 'renown'
  regiment int,                        -- 1 to 5
  is_leader boolean not null,
  is_general boolean not null,
  is_reinforced boolean not null,
  points int,                          -- its price when it was saved. Null in a Regiment of Renown, which has one price
  primary key (list_id, position)
);
create index if not exists list_units_unit on public.list_units (unit_id);
create table if not exists public.list_options (
  list_id text not null references public.lists on delete cascade,
  option_id text not null,
  unit_position int                    -- the unit that has it, for an enhancement
);
create index if not exists list_options_list on public.list_options (list_id);
create index if not exists list_options_option on public.list_options (option_id);

-- How many new lists someone has saved on a day (UTC).
create table if not exists public.new_lists (
  owner uuid not null references public.people on delete cascade,
  day date not null,
  made int not null,
  primary key (owner, day)
);
-- Lets someone who signs in keep the lists they published without an account.
create table if not exists public.moves (
  code uuid primary key default gen_random_uuid(),
  owner uuid not null references public.people on delete cascade,
  made_at timestamptz not null default now()
);

-- No policies, so the API can't read or change any table directly.
alter table public.people enable row level security;
alter table public.points_updates enable row level security;
alter table public.armies enable row level security;
alter table public.units enable row level security;
alter table public.options enable row level security;
alter table public.lists enable row level security;
alter table public.list_units enable row level security;
alter table public.list_options enable row level security;
alter table public.new_lists enable row level security;
alter table public.moves enable row level security;
revoke all on public.people, public.points_updates, public.armies, public.units, public.options, public.lists, public.list_units, public.list_options, public.new_lists, public.moves from anon, authenticated;

-- ---------- Saving ----------

-- Saves one list. The errors the page knows are 'sign-in', 'limit' and 'taken'.
create or replace function public.save_list(
  p_id text, p_body jsonb, p_points int, p_public boolean, p_finished boolean, p_copy boolean, p_edited bigint, p_visibility bigint
) returns void language plpgsql security definer set search_path = '' as $$
declare
  daily_limit constant int := 20; -- also DAILY in cloud.js
  me uuid := private.me();
  old public.lists;
  made_today int;
  show_it boolean := p_public;
  shown_ms bigint := p_visibility;
begin
  if me is null or (not private.has_account() and not p_public) then raise exception 'sign-in'; end if;
  if p_body is null or jsonb_typeof(p_body) <> 'object' or length(p_body::text) > 8000
    or coalesce(jsonb_array_length(p_body -> 'regiments'), 0) > 10
    or p_body::text ~* '(https?:|www\.)'
    or length(coalesce(p_body ->> 'name', '')) > 80
    or p_points not between 0 and 100000 then raise exception 'bad list'; end if;

  select * into old from public.lists where id = p_id for update;
  if found and old.owner <> me then raise exception 'taken'; end if;
  if not found then
    insert into public.people values (me) on conflict do nothing;
    insert into public.new_lists as n (owner, day, made) values (me, (now() at time zone 'utc')::date, 1)
      on conflict (owner, day) do update set made = n.made + 1 where n.made < daily_limit
      returning made into made_today;
    if made_today is null then raise exception 'limit'; end if;
  elsif not old.is_deleted and old.visibility_ms > p_visibility then
    -- Another device changed who can see it since this one last knew, and that stands.
    show_it := old.is_public;
    shown_ms := old.visibility_ms;
  end if;

  insert into public.lists as l (id, owner, name, army_id, season, points_limit, points, tags, is_public, is_finished, is_copy, edited_ms, visibility_ms, dated, points_from, body)
  values (
    p_id, me, trim(coalesce(p_body ->> 'name', '')), p_body ->> 'army', p_body ->> 'season', (p_body ->> 'limit')::int, p_points,
    array(select jsonb_array_elements_text(coalesce(p_body -> 'tags', '[]'))),
    show_it, p_finished, p_copy, p_edited, shown_ms, (p_body ->> 'dated')::date, (p_body ->> 'on')::date, p_body
  )
  on conflict (id) do update set
    name = excluded.name, army_id = excluded.army_id, season = excluded.season, points_limit = excluded.points_limit, points = excluded.points,
    tags = excluded.tags, is_public = excluded.is_public, is_finished = excluded.is_finished, is_copy = excluded.is_copy, is_deleted = false,
    edited_ms = excluded.edited_ms, visibility_ms = excluded.visibility_ms, dated = excluded.dated, points_from = excluded.points_from, body = excluded.body, updated_at = clock_timestamp();

  delete from public.list_units where list_id = p_id;
  delete from public.list_options where list_id = p_id;

  with entries as (
    select 1 as part, 'regiment' as section, r.n::int as regiment, u.n, u.value as unit
      from jsonb_array_elements(coalesce(p_body -> 'regiments', '[]')) with ordinality as r(value, n),
           jsonb_array_elements(r.value -> 'units') with ordinality as u(value, n)
    union all
    select 2, 'auxiliary', null, u.n, u.value from jsonb_array_elements(coalesce(p_body -> 'aux', '[]')) with ordinality as u(value, n)
    union all
    select 3, 'renown', null, u.n, u.value from jsonb_array_elements(coalesce(p_body #> '{renown,units}', '[]')) with ordinality as u(value, n)
  ), numbered as (
    select *, (row_number() over (order by part, regiment, n))::int as position from entries
  ), units as (
    insert into public.list_units (list_id, position, unit_id, section, regiment, is_leader, is_general, is_reinforced, points)
    select p_id, e.position, e.unit ->> 'id', e.section, e.regiment, e.section = 'regiment' and e.n = 1,
      coalesce(e.unit ->> 'key' = p_body ->> 'general', false), coalesce((e.unit ->> 'x2')::boolean, false),
      case when e.section <> 'renown' then d.points * case when (e.unit ->> 'x2')::boolean then 2 else 1 end end
    from numbered e left join public.units d on d.id = e.unit ->> 'id'
  )
  insert into public.list_options (list_id, option_id, unit_position)
  select p_id, o.value, e.position from numbered e, jsonb_array_elements_text(coalesce(e.unit -> 'e', '[]')) as o(value);

  insert into public.list_options (list_id, option_id)
  select p_id, id from unnest(array[
    p_body ->> 'formation', p_body ->> 'terrain', p_body #>> '{lores,spell}', p_body #>> '{lores,prayer}', p_body #>> '{lores,manifestation}', p_body #>> '{renown,id}'
  ]) as id where id is not null
  union all
  select p_id, jsonb_array_elements_text(coalesce(p_body -> 'cards', '[]'));

  update public.lists l set
    contains = array(
      select distinct d.family from public.list_units u join public.units d on d.id = u.unit_id where u.list_id = p_id
      union
      select o.name from public.list_options x join public.options o on o.id = x.option_id where x.list_id = p_id and o.kind = 'Regiment of Renown'
    ),
    published_at = case when l.is_listed then coalesce(l.published_at, clock_timestamp()) else l.published_at end
  where l.id = p_id;
end $$;

-- Empties a list. An account keeps the empty row, so that other devices remove it too.
create or replace function public.delete_list(p_id text, p_edited bigint) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.me() is null then raise exception 'sign-in'; end if;
  if private.has_account() then
    update public.lists set is_deleted = true, body = null, name = '', tags = '{}', contains = '{}', points = null, edited_ms = p_edited, updated_at = clock_timestamp()
      where id = p_id and owner = private.me();
    delete from public.list_units u using public.lists l where l.id = u.list_id and l.id = p_id and l.owner = private.me();
    delete from public.list_options o using public.lists l where l.id = o.list_id and l.id = p_id and l.owner = private.me();
  else
    delete from public.lists where id = p_id and owner = private.me();
  end if;
end $$;

-- ---------- Reading ----------

-- The caller's own lists that changed after a time, or all of them.
create or replace function public.my_lists(p_since timestamptz default null)
returns table (id text, body jsonb, is_public boolean, is_finished boolean, is_copy boolean, is_deleted boolean, edited_ms bigint, visibility_ms bigint, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_account() then raise exception 'sign-in'; end if;
  return query select l.id, l.body, l.is_public, l.is_finished, l.is_copy, l.is_deleted, l.edited_ms, l.visibility_ms, l.updated_at
    from public.lists l where l.owner = private.me() and (p_since is null or l.updated_at > p_since);
end $$;

-- Public lists, newest first, 25 at a time. Only for accounts. Null means any.
-- p_before and p_before_id are the last list of the page before.
create or replace function public.search_lists(
  p_army text default null, p_season text default null, p_points int default null, p_tag text default null,
  p_contains text[] default null, p_name text default null, p_before timestamptz default null, p_before_id text default null
) returns table (id text, body jsonb, published_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_account() then raise exception 'sign-in'; end if;
  return query select l.id, l.body, l.published_at from public.lists l
    where l.is_listed
      and (p_army is null or l.army_id = p_army or l.army_id in (select a.id from public.armies a where p_army = any (a.parents)))
      and (p_season is null or l.season = p_season)
      and (p_points is null or l.points_limit = p_points)
      and (p_tag is null or p_tag = any (l.tags))
      and (p_contains is null or l.contains @> p_contains)
      and (p_name is null or position(lower(p_name) in lower(l.name)) > 0)
      and (p_before is null or (l.published_at, l.id) < (p_before, p_before_id))
    order by l.published_at desc, l.id desc limit 25;
end $$;

-- One public list, for anyone with its link.
create or replace function public.get_list(p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  select body from public.lists where id = p_id and is_listed
$$;

-- ---------- Accounts ----------

-- Called before signing in, by someone who has published without an account.
create or replace function public.start_move() returns uuid language plpgsql security definer set search_path = '' as $$
declare it uuid;
begin
  if private.me() is null or private.has_account() then raise exception 'sign-in'; end if;
  delete from public.moves where owner = private.me() or made_at < now() - interval '1 day';
  insert into public.people values (private.me()) on conflict do nothing;
  insert into public.moves (owner) values (private.me()) returning code into it;
  return it;
end $$;
-- Called after, to hand those lists to the account.
create or replace function public.finish_move(p_code uuid) returns void language plpgsql security definer set search_path = '' as $$
declare was uuid;
begin
  if not private.has_account() then raise exception 'sign-in'; end if;
  delete from public.moves where code = p_code and made_at > now() - interval '1 day' returning owner into was;
  if was is null then return; end if;
  insert into public.people values (private.me()) on conflict do nothing;
  update public.lists set owner = private.me(), updated_at = clock_timestamp() where owner = was;
  perform private.remove(was, true);
end $$;

-- Deletes the caller, which takes everything of theirs with it.
create or replace function public.delete_account() returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.me() is null then raise exception 'sign-in'; end if;
  perform private.remove(private.me(), false);
end $$;

-- ---------- What the web page may call ----------

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.get_list(text) to anon, authenticated;
grant execute on function
  public.save_list(text, jsonb, int, boolean, boolean, boolean, bigint, bigint), public.delete_list(text, bigint), public.my_lists(timestamptz),
  public.search_lists(text, text, int, text, text[], text, timestamptz, text), public.start_move(), public.finish_move(uuid), public.delete_account()
  to authenticated;

-- ---------- For your own queries ----------

-- The same data with names instead of ids, and without who made each list. The web
-- page can't reach these. Examples are in the README.
create schema if not exists stats;
-- The newest points update that changed an army.
create or replace function stats.latest_points(army text) returns date language sql stable as $$
  select max(date) from public.points_updates where army_ids is null or army = any (army_ids)
$$;
create or replace view stats.lists as
  select l.id, l.name, a.name as army, a.alliance, l.season, l.points_limit, l.points, l.tags, l.is_public, l.is_finished, l.created_at, l.updated_at,
    l.dated, l.points_from, l.points_from >= stats.latest_points(l.army_id) as on_current_points
  from public.lists l left join public.armies a on a.id = l.army_id
  where not l.is_deleted and not l.is_copy;
create or replace view stats.list_units as
  select l.id as list_id, l.army, l.alliance, l.season, l.points_limit, l.is_public, l.is_finished,
    d.name as unit, d.family, u.section, u.regiment, u.is_leader, u.is_general, u.is_reinforced, u.points
  from stats.lists l join public.list_units u on u.list_id = l.id left join public.units d on d.id = u.unit_id;
create or replace view stats.list_options as
  select l.id as list_id, l.army, l.alliance, l.season, l.points_limit, l.is_public, l.is_finished, o.kind, o.name as option, o.points, d.name as unit
  from stats.lists l join public.list_options x on x.list_id = l.id left join public.options o on o.id = x.option_id
    left join public.list_units u on u.list_id = l.id and u.position = x.unit_position left join public.units d on d.id = u.unit_id;
