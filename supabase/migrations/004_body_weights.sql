-- LiftCast v1.3.0 migration
-- Adds body_weights table for weight-loss tracking dashboard.
-- Run AFTER 001, 002, and 003.

create table if not exists public.body_weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  weight_kg numeric(5, 2) not null check (weight_kg > 0 and weight_kg < 500),
  logged_at timestamptz not null default now(),
  note text,
  created_at timestamptz not null default now()
);

create index if not exists body_weights_user_idx
  on public.body_weights(user_id, logged_at desc);

alter table public.body_weights enable row level security;

drop policy if exists "body_weights_all_own" on public.body_weights;
create policy "body_weights_all_own"
  on public.body_weights for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
