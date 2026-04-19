-- LiftCast v1.0.0 initial migration
-- Run this in the Supabase SQL editor, or via supabase CLI.

-- -------------------------------------------------------------------------
-- profiles: one row per user, extends auth.users
-- -------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  weight_kg numeric(5, 2),
  goal_weight_kg numeric(5, 2),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

-- Auto-create a profile row for every new auth user
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -------------------------------------------------------------------------
-- active_sessions: one row per user, realtime-subscribed.
-- The state column is a freeform JSON blob (mode, current exercise,
-- rep counts, rest timer state, etc). The controller writes it;
-- the display subscribes.
-- -------------------------------------------------------------------------
create table if not exists public.active_sessions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.active_sessions enable row level security;

drop policy if exists "active_sessions_select_own" on public.active_sessions;
create policy "active_sessions_select_own"
  on public.active_sessions for select
  using (auth.uid() = user_id);

drop policy if exists "active_sessions_insert_own" on public.active_sessions;
create policy "active_sessions_insert_own"
  on public.active_sessions for insert
  with check (auth.uid() = user_id);

drop policy if exists "active_sessions_update_own" on public.active_sessions;
create policy "active_sessions_update_own"
  on public.active_sessions for update
  using (auth.uid() = user_id);

drop policy if exists "active_sessions_delete_own" on public.active_sessions;
create policy "active_sessions_delete_own"
  on public.active_sessions for delete
  using (auth.uid() = user_id);

-- Enable realtime on this table so the display can subscribe.
-- If the publication already has it, this is a no-op; the do-block avoids errors.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'active_sessions'
  ) then
    execute 'alter publication supabase_realtime add table public.active_sessions';
  end if;
end $$;

-- Keep updated_at fresh on every update
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists active_sessions_touch on public.active_sessions;
create trigger active_sessions_touch
  before update on public.active_sessions
  for each row execute function public.touch_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();
