-- ════════════════════════════════════════════════════════════════════
--  進歩 Shinpo — Supabase setup.   Paste into  SQL Editor ▸ New query ▸ Run.
--  Safe to re-run (idempotent). Requires Postgres 15+ (all Supabase projects).
--
--  Design:
--   • Relational core: profiles, categories, trackers, tracker_fields,
--     checklist_items, progress_entries.  Every row has user_id and RLS.
--   • "kind" is free text + a format check, so NEW measurement types need
--     NO schema change.  Kind-specific settings live in trackers.config (jsonb).
--   • Values are `numeric` (lossless). Durations are stored as integer SECONDS.
--   • progress_entries is the source of truth; prev/new/current values are
--     recomputed by triggers so editing or deleting history is always consistent.
-- ════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ───────── generic helpers ─────────
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.updated_at is not distinct from old.updated_at then
    new.updated_at := now();            -- client may supply its own timestamp (offline edits)
  end if;
  return new;
end $$;

-- ───────── tables ─────────
create table if not exists public.profiles (
  user_id      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  settings     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  color      text not null default '#3ecf8e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  position   int  not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists categories_user_name_uq on public.categories (user_id, lower(name));

create table if not exists public.trackers (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id   uuid references public.categories(id) on delete set null,
  name          text not null check (char_length(name) between 1 and 120),
  description   text not null default '' check (char_length(description) <= 1000),
  kind          text not null check (kind ~ '^[a-z][a-z0-9_]{1,30}$'),   -- duration|number|percent|counter|checklist|date|custom|<future>
  unit          text not null default '' check (char_length(unit) <= 20),
  precision     smallint not null default 0 check (precision between 0 and 6),
  start_value   numeric not null default 0,
  current_value numeric not null default 0,
  target_value  numeric,
  color         text not null default '#3ecf8e' check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon          text not null default 'target' check (char_length(icon) <= 30),
  start_date    date not null default current_date,
  deadline      date,
  pinned        boolean not null default false,
  status        text not null default 'active' check (status in ('active','completed','archived')),
  completed_at  timestamptz,
  position      int not null default 0,
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint trackers_deadline_ck check (deadline is null or deadline >= start_date),
  constraint trackers_id_user_uq unique (id, user_id)
);
create index if not exists trackers_user_idx     on public.trackers (user_id, status, position);
create index if not exists trackers_category_idx on public.trackers (category_id);
create index if not exists trackers_deadline_idx on public.trackers (user_id, deadline) where deadline is not null;

-- extra measures of a "custom" tracker (own unit / format / weight)
create table if not exists public.tracker_fields (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tracker_id    uuid not null,
  label         text not null check (char_length(label) between 1 and 60),
  format        text not null default 'number' check (format in ('number','duration','percent','count')),
  unit          text not null default '' check (char_length(unit) <= 20),
  precision     smallint not null default 0 check (precision between 0 and 6),
  start_value   numeric not null default 0,
  current_value numeric not null default 0,
  target_value  numeric,
  weight        numeric not null default 1 check (weight > 0),
  position      int not null default 0,
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint tracker_fields_tracker_fk foreign key (tracker_id, user_id) references public.trackers (id, user_id) on delete cascade,
  constraint tracker_fields_id_user_uq unique (id, user_id)
);
create index if not exists tracker_fields_tracker_idx on public.tracker_fields (tracker_id, position);

create table if not exists public.checklist_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tracker_id uuid not null,
  parent_id  uuid references public.checklist_items(id) on delete cascade,   -- nested subtasks
  title      text not null check (char_length(title) between 1 and 200),
  weight     numeric not null default 1 check (weight > 0),
  done       boolean not null default false,
  done_at    timestamptz,
  deadline   date,
  position   int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint checklist_items_tracker_fk foreign key (tracker_id, user_id) references public.trackers (id, user_id) on delete cascade,
  constraint checklist_no_self_parent check (parent_id is distinct from id)
);
create index if not exists checklist_items_tracker_idx on public.checklist_items (tracker_id, parent_id, position);

create table if not exists public.progress_entries (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tracker_id      uuid not null,
  field_id        uuid,                                   -- set for entries of a custom measure
  entry_kind      text not null default 'add' check (entry_kind in ('add','set','session','check')),
  delta           numeric not null,                       -- amount added (+) or removed (−); seconds for durations
  prev_value      numeric,                                -- maintained by trigger
  new_value       numeric,                                -- maintained by trigger
  session_seconds integer check (session_seconds is null or session_seconds >= 0),
  note            text not null default '' check (char_length(note) <= 500),
  occurred_at     timestamptz not null default now(),
  payload         jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint progress_entries_tracker_fk foreign key (tracker_id, user_id) references public.trackers (id, user_id) on delete cascade,
  constraint progress_entries_field_fk   foreign key (field_id,   user_id) references public.tracker_fields (id, user_id) on delete cascade
);
create index if not exists progress_entries_tracker_idx on public.progress_entries (tracker_id, occurred_at, created_at);
create index if not exists progress_entries_user_time_idx on public.progress_entries (user_id, occurred_at desc);
create index if not exists progress_entries_field_idx on public.progress_entries (field_id) where field_id is not null;

-- ───────── updated_at triggers ─────────
do $$ declare t text; begin
  foreach t in array array['profiles','categories','trackers','tracker_fields','checklist_items','progress_entries'] loop
    execute format('drop trigger if exists trg_touch on public.%I', t);
    execute format('create trigger trg_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- ───────── derived values: running totals + current values ─────────
-- Entries are ordered by (occurred_at, created_at, id). prev/new are running sums on top of start_value.
create or replace function public.recompute_progress(p_tracker uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  with calc as (
    select e.id,
           coalesce(f.start_value, t.start_value) + coalesce(sum(e.delta) over w, 0) - e.delta as prev_v,
           coalesce(f.start_value, t.start_value) + coalesce(sum(e.delta) over w, 0)           as new_v
    from public.progress_entries e
    join public.trackers t on t.id = e.tracker_id
    left join public.tracker_fields f on f.id = e.field_id
    where e.tracker_id = p_tracker and e.entry_kind <> 'check'
    window w as (partition by e.field_id order by e.occurred_at, e.created_at, e.id)
  )
  update public.progress_entries e
     set prev_value = c.prev_v, new_value = c.new_v
    from calc c
   where e.id = c.id and (e.prev_value is distinct from c.prev_v or e.new_value is distinct from c.new_v);

  update public.tracker_fields f
     set current_value = f.start_value + coalesce((select sum(e.delta) from public.progress_entries e
                         where e.field_id = f.id and e.entry_kind <> 'check'), 0)
   where f.tracker_id = p_tracker;

  update public.trackers t
     set current_value = t.start_value + coalesce((select sum(e.delta) from public.progress_entries e
                         where e.tracker_id = t.id and e.field_id is null and e.entry_kind <> 'check'), 0)
   where t.id = p_tracker and t.kind not in ('checklist','custom','date');
end $$;
revoke all on function public.recompute_progress(uuid) from public, anon, authenticated;

create or replace function public.trg_entries_recompute() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') then perform public.recompute_progress(old.tracker_id); end if;
  if tg_op in ('INSERT','UPDATE') and (tg_op = 'INSERT' or new.tracker_id is distinct from old.tracker_id) then perform public.recompute_progress(new.tracker_id); end if;
  return null;
end $$;
drop trigger if exists trg_entries_recompute on public.progress_entries;
-- column list keeps the trigger from re-firing on its own prev/new updates
create trigger trg_entries_recompute after insert or delete or update of delta, occurred_at, field_id, tracker_id, entry_kind
  on public.progress_entries for each row execute function public.trg_entries_recompute();

-- a tracker/field row may never carry a stale current_value from an offline device
create or replace function public.trg_guard_current() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'trackers' then
    if new.kind not in ('checklist','custom','date') then
      new.current_value := new.start_value + coalesce((select sum(e.delta) from public.progress_entries e
          where e.tracker_id = new.id and e.field_id is null and e.entry_kind <> 'check'), 0);
    end if;
  else
    new.current_value := new.start_value + coalesce((select sum(e.delta) from public.progress_entries e
        where e.field_id = new.id and e.entry_kind <> 'check'), 0);
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_current on public.trackers;
create trigger trg_guard_current before insert or update on public.trackers for each row execute function public.trg_guard_current();
drop trigger if exists trg_guard_current on public.tracker_fields;
create trigger trg_guard_current before insert or update on public.tracker_fields for each row execute function public.trg_guard_current();

-- changing a baseline re-derives every running total
create or replace function public.trg_start_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.recompute_progress(coalesce((to_jsonb(new)->>'tracker_id')::uuid, new.id));  -- fields carry tracker_id; trackers use their own id
  return null;
end $$;
drop trigger if exists trg_start_changed on public.trackers;
create trigger trg_start_changed after update of start_value on public.trackers for each row when (old.start_value is distinct from new.start_value) execute function public.trg_start_changed();
drop trigger if exists trg_start_changed on public.tracker_fields;
create trigger trg_start_changed after update of start_value on public.tracker_fields for each row when (old.start_value is distinct from new.start_value) execute function public.trg_start_changed();

-- ───────── new users get a profile row ─────────
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ───────── Row Level Security ─────────
do $$ declare t text; begin
  foreach t in array array['profiles','categories','trackers','tracker_fields','checklist_items','progress_entries'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ───────── helper views (run with the caller's RLS) ─────────
create or replace view public.tracker_overview with (security_invoker = true) as
select t.*, c.name as category_name,
       (select count(*) from public.progress_entries e where e.tracker_id = t.id and e.entry_kind <> 'check') as entry_count,
       (select max(e.occurred_at) from public.progress_entries e where e.tracker_id = t.id) as last_activity
from public.trackers t left join public.categories c on c.id = t.category_id;

create or replace view public.daily_activity with (security_invoker = true) as
select e.user_id, e.tracker_id, (e.occurred_at at time zone 'utc')::date as day_utc,
       count(*) as entries,
       sum(e.delta) filter (where e.entry_kind in ('add','session')) as logged_delta,
       sum(e.session_seconds) as session_seconds
from public.progress_entries e group by e.user_id, e.tracker_id, (e.occurred_at at time zone 'utc')::date;

revoke all on public.tracker_overview, public.daily_activity from anon;
grant select on public.tracker_overview, public.daily_activity to authenticated;

-- ───────── account deletion (called from Settings ▸ Delete my account) ─────────
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  delete from auth.users where id = auth.uid();   -- cascades to every table above
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
