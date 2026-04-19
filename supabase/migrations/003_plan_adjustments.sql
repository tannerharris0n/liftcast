-- LiftCast v1.2.0 migration
-- Adds the plan_adjustments audit table.
-- Run AFTER 001_initial.sql and 002_exercises_plans_sessions.sql.

create table if not exists public.plan_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.plans(id) on delete cascade,
  triggered_by text not null default 'manual',   -- 'manual' | 'auto'
  based_on_week integer,                          -- week whose data drove the change
  summary text,                                   -- AI's short summary of what changed
  changes jsonb not null default '[]'::jsonb,     -- [{ workout_id, exercise_id, before, after, action, reason }]
  applied boolean not null default false,
  applied_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists plan_adjustments_user_idx on public.plan_adjustments(user_id, created_at desc);
create index if not exists plan_adjustments_plan_idx on public.plan_adjustments(plan_id, created_at desc);

alter table public.plan_adjustments enable row level security;

drop policy if exists "plan_adjustments_all_own" on public.plan_adjustments;
create policy "plan_adjustments_all_own"
  on public.plan_adjustments for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
