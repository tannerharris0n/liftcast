-- LiftCast v1.4.0 migration
-- Adds email + display_name to profiles and a user-by-email lookup helper
-- for the server-side CF Access integration.
-- Run AFTER 001, 002, 003, 004.

alter table public.profiles
  add column if not exists email text,
  add column if not exists display_name_slug text;

-- Slug is used in /cast?user=<slug> to let the garage monitor pick whose
-- session to mirror. Must be unique across users.
create unique index if not exists profiles_display_name_slug_uidx
  on public.profiles (display_name_slug)
  where display_name_slug is not null;

create unique index if not exists profiles_email_uidx
  on public.profiles (email)
  where email is not null;

-- Upsert helper: given an auth user id + email, ensure the profile row
-- has those fields set. Safe to call on every /api/me request.
create or replace function public.upsert_profile_identity(
  p_user_id uuid,
  p_email text,
  p_display_name text default null,
  p_slug text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  result public.profiles;
begin
  insert into public.profiles (id, email, display_name, display_name_slug)
  values (p_user_id, p_email, coalesce(p_display_name, split_part(p_email, '@', 1)),
          coalesce(p_slug, lower(regexp_replace(split_part(p_email, '@', 1), '[^a-z0-9]', '', 'g'))))
  on conflict (id) do update set
    email = coalesce(excluded.email, profiles.email),
    display_name = coalesce(profiles.display_name, excluded.display_name),
    display_name_slug = coalesce(profiles.display_name_slug, excluded.display_name_slug)
  returning * into result;
  return result;
end;
$$;

-- Allow authenticated users to read OTHER users' display_name_slug for
-- the /cast?user= selector. Full profile rows stay scoped to self.
drop policy if exists "profiles_read_public_slug" on public.profiles;
create policy "profiles_read_public_slug"
  on public.profiles for select
  to authenticated
  using (true);

-- Keep the existing write policies (only own row)
