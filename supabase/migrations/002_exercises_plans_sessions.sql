-- LiftCast v1.1.0 migration
-- Adds: exercises (public read), plans, workouts, sessions.
-- Seeds ~35 dumbbell/band/bench/bodyweight exercises.
-- Run this AFTER 001_initial.sql in the Supabase SQL editor.

-- ============================================================================
-- exercises (catalog - readable by any signed-in user)
-- ============================================================================
create table if not exists public.exercises (
  id text primary key,
  name text not null,
  category text not null,          -- chest, back, legs, shoulders, arms, core
  equipment text[] not null,       -- dumbbell, band, bench, bodyweight
  primary_muscle text,
  muscle_groups text[] not null default '{}',
  difficulty text default 'intermediate',  -- beginner, intermediate, advanced
  demo_url text,
  instructions text,
  cues text[] default '{}',
  common_mistakes text[] default '{}',
  is_compound boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.exercises enable row level security;

drop policy if exists "exercises_read_auth" on public.exercises;
create policy "exercises_read_auth"
  on public.exercises for select
  to authenticated
  using (true);

-- ============================================================================
-- plans (user-owned)
-- ============================================================================
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  weeks integer not null default 4,
  sessions_per_week integer not null default 4,
  session_minutes integer default 45,
  goals jsonb default '{}'::jsonb,  -- { primary, secondary, weight_kg, goal_weight_kg }
  generated_by text default 'ai',   -- 'ai' | 'manual'
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plans_user_idx on public.plans(user_id, created_at desc);
create index if not exists plans_user_active_idx on public.plans(user_id, is_active) where is_active;

alter table public.plans enable row level security;

drop policy if exists "plans_all_own" on public.plans;
create policy "plans_all_own"
  on public.plans for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ============================================================================
-- workouts (sessions belong to a plan)
-- ============================================================================
create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  week integer not null,
  day integer not null,
  name text not null,
  exercises jsonb not null,  -- [{exercise_id, sets, reps, rest_sec, notes}]
  estimated_minutes integer,
  created_at timestamptz not null default now()
);

create index if not exists workouts_plan_idx on public.workouts(plan_id, week, day);
create index if not exists workouts_user_idx on public.workouts(user_id);

alter table public.workouts enable row level security;

drop policy if exists "workouts_all_own" on public.workouts;
create policy "workouts_all_own"
  on public.workouts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ============================================================================
-- sessions (completed workout logs - history)
-- ============================================================================
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workout_id uuid references public.workouts(id) on delete set null,
  plan_id uuid references public.plans(id) on delete set null,
  name text not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  duration_sec integer,
  total_sets integer default 0,
  total_volume_kg numeric(10, 2) default 0,
  notes text,
  sets jsonb not null default '[]'::jsonb,  -- [{exercise_id, set_number, target_reps, actual_reps, weight_kg, rpe, rest_taken_sec}]
  created_at timestamptz not null default now()
);

create index if not exists sessions_user_idx on public.sessions(user_id, started_at desc);

alter table public.sessions enable row level security;

drop policy if exists "sessions_all_own" on public.sessions;
create policy "sessions_all_own"
  on public.sessions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- touch updated_at on plans
drop trigger if exists plans_touch on public.plans;
create trigger plans_touch
  before update on public.plans
  for each row execute function public.touch_updated_at();

-- ============================================================================
-- Exercise library seed (35 exercises, dumbbell/band/bench/bodyweight)
-- ============================================================================
insert into public.exercises (id, name, category, equipment, primary_muscle, muscle_groups, is_compound, cues, instructions) values
-- Chest
('db_bench_press', 'Dumbbell Bench Press', 'chest', array['dumbbell','bench'], 'chest', array['chest','triceps','shoulders'], true,
  array['Drive feet into floor','Retract shoulder blades','Lower DBs to mid-chest','Pause 1 sec at bottom'],
  'Lie flat on bench. Press dumbbells from mid-chest to lockout without clashing them together at the top.'),
('db_incline_press', 'Dumbbell Incline Press', 'chest', array['dumbbell','bench'], 'upper chest', array['chest','shoulders','triceps'], true,
  array['Set bench to 30-45 degrees','Elbows ~45 degrees from torso','Press up and slightly back'],
  'Incline bench at 30-45 degrees. Press dumbbells from upper chest to lockout.'),
('db_fly', 'Dumbbell Fly', 'chest', array['dumbbell','bench'], 'chest', array['chest'], false,
  array['Soft bend in elbows - keep it fixed','Open arms like hugging a barrel','Stop just before shoulders strain'],
  'Lie flat. With a slight fixed elbow bend, lower dumbbells out to the sides in a wide arc, then bring back together.'),
('db_incline_fly', 'Dumbbell Incline Fly', 'chest', array['dumbbell','bench'], 'upper chest', array['chest'], false,
  array['Fixed elbow angle throughout','Stretch, don''t just swing','Feel stretch at bottom'],
  'Incline 30-45 degrees. Fly motion targeting upper chest.'),
('pushup', 'Push-up', 'chest', array['bodyweight'], 'chest', array['chest','triceps','core'], true,
  array['Hands slightly wider than shoulders','Body in one straight line','Chest to floor','Elbows 45 degrees'],
  'Standard push-up. Elevate feet on bench for harder, elevate hands for easier.'),

-- Back
('db_row_single', 'Single-Arm Dumbbell Row', 'back', array['dumbbell','bench'], 'lats', array['back','biceps','rear delts'], true,
  array['Hand and knee on bench for support','Pull DB to hip, not armpit','Squeeze shoulder blade at top'],
  'Place one hand and knee on bench. Row dumbbell from arms-length to hip with the other hand.'),
('db_row_bent', 'Bent-Over Dumbbell Row', 'back', array['dumbbell'], 'lats', array['back','biceps','rear delts'], true,
  array['Hinge at hips, flat back','Pull DBs to lower ribs','Elbows close to body'],
  'Hinge forward ~45 degrees with flat back. Row both dumbbells to lower ribs simultaneously.'),
('db_chest_supported_row', 'Chest-Supported Dumbbell Row', 'back', array['dumbbell','bench'], 'mid-back', array['back','rear delts','biceps'], true,
  array['Lie chest-down on incline bench','Let arms hang','Row DBs up, squeeze at top'],
  'Incline bench ~30 degrees, chest down on pad. Row both dumbbells up with strict form.'),
('db_pullover', 'Dumbbell Pullover', 'back', array['dumbbell','bench'], 'lats', array['lats','chest','triceps'], false,
  array['Single DB held overhead','Keep core braced','Lower DB behind head in arc'],
  'Lie across bench or flat on bench. Hold one DB above chest, lower in arc behind head, return.'),
('band_pull_apart', 'Band Pull-Apart', 'back', array['band'], 'rear delts', array['rear delts','mid-back'], false,
  array['Arms straight','Pull band apart until it touches chest','Squeeze shoulder blades'],
  'Hold band at shoulder height, arms straight. Pull band apart horizontally, squeezing shoulder blades.'),
('band_row_seated', 'Seated Band Row', 'back', array['band'], 'mid-back', array['back','biceps'], true,
  array['Band anchored low or around feet','Pull to belly','Squeeze blades together'],
  'Anchor band at floor level or around feet. Sit and row handles to belly.'),

-- Legs
('db_goblet_squat', 'Dumbbell Goblet Squat', 'legs', array['dumbbell'], 'quads', array['quads','glutes','core'], true,
  array['DB held at chest with both hands','Feet shoulder-width','Sit back and down','Knees track over toes'],
  'Hold one DB vertically at chest. Squat to depth with chest tall.'),
('db_bulgarian_split', 'Bulgarian Split Squat', 'legs', array['dumbbell','bench'], 'quads', array['quads','glutes','hamstrings'], true,
  array['Rear foot elevated on bench','Front foot far enough out','Drop straight down','Front knee over mid-foot'],
  'Rear foot on bench. Drop into split squat with front leg doing the work.'),
('db_rdl', 'Dumbbell Romanian Deadlift', 'legs', array['dumbbell'], 'hamstrings', array['hamstrings','glutes','back'], true,
  array['Soft knees, not locked','Hinge at hips, push butt back','Flat back, DBs slide down shins','Stretch in hammies'],
  'Hold DBs in front. Hinge at hips with flat back, lower until hamstring stretch, drive hips forward to stand.'),
('db_lunge_reverse', 'Reverse Lunge', 'legs', array['dumbbell'], 'quads', array['quads','glutes','hamstrings'], true,
  array['Step backward, not forward','Drop back knee toward floor','Drive through front heel'],
  'Hold DBs at sides. Step back into lunge, drop back knee, return to standing.'),
('db_step_up', 'Dumbbell Step-Up', 'legs', array['dumbbell','bench'], 'quads', array['quads','glutes'], true,
  array['Full foot on bench','Drive through heel','Don''t push off back foot'],
  'DBs at sides. Step up onto bench with one foot, drive up, return with control.'),
('db_calf_raise', 'Dumbbell Calf Raise', 'legs', array['dumbbell'], 'calves', array['calves'], false,
  array['Full stretch at bottom','Full contraction at top','Slow tempo'],
  'Stand with DBs, rise onto toes, pause, lower with control. Use a step for extra range.'),
('band_glute_bridge', 'Banded Glute Bridge', 'legs', array['band'], 'glutes', array['glutes','hamstrings'], false,
  array['Band above knees','Drive knees out','Squeeze glutes hard at top'],
  'Band above knees, lie on back with feet flat. Bridge up driving knees out, squeeze glutes.'),

-- Shoulders
('db_ohp', 'Dumbbell Overhead Press', 'shoulders', array['dumbbell','bench'], 'shoulders', array['shoulders','triceps','upper chest'], true,
  array['Seated with bench upright for stability','Press straight up','Don''t flare elbows forward','Lock out overhead'],
  'Seated with upright bench or standing. Press DBs from shoulder height to overhead lockout.'),
('db_lateral_raise', 'Dumbbell Lateral Raise', 'shoulders', array['dumbbell'], 'side delts', array['side delts'], false,
  array['Soft bend in elbow','Lead with elbows, not hands','Stop at shoulder height','Slow on the way down'],
  'Stand with DBs at sides. Raise DBs out to the sides until arms are parallel to floor.'),
('db_rear_delt_fly', 'Bent-Over Rear Delt Fly', 'shoulders', array['dumbbell','bench'], 'rear delts', array['rear delts','mid-back'], false,
  array['Hinge forward, chest down','Slight elbow bend','Squeeze blades together'],
  'Bent over or chest-supported on incline bench. Fly DBs out to the sides with slight elbow bend.'),
('db_arnold_press', 'Arnold Press', 'shoulders', array['dumbbell','bench'], 'shoulders', array['shoulders','triceps'], true,
  array['Start with palms facing you','Rotate as you press','Full lockout at top'],
  'Start with DBs at shoulder, palms facing you. Rotate and press to lockout overhead, reverse on way down.'),
('band_face_pull', 'Band Face Pull', 'shoulders', array['band'], 'rear delts', array['rear delts','upper back'], false,
  array['Band at head height','Pull to forehead','External rotation at the end','Elbows high'],
  'Anchor band at head height. Pull to forehead with elbows high, externally rotate at the end.'),

-- Arms
('db_bicep_curl', 'Dumbbell Bicep Curl', 'arms', array['dumbbell'], 'biceps', array['biceps'], false,
  array['Elbows pinned to sides','No swinging','Full range of motion','Squeeze at top'],
  'Stand with DBs at sides, palms forward. Curl up to shoulders without moving elbows.'),
('db_hammer_curl', 'Dumbbell Hammer Curl', 'arms', array['dumbbell'], 'biceps', array['biceps','forearms'], false,
  array['Palms facing each other throughout','Elbows stationary','Slow eccentric'],
  'Like a bicep curl but with neutral grip (palms facing each other) throughout.'),
('db_incline_curl', 'Incline Dumbbell Curl', 'arms', array['dumbbell','bench'], 'biceps', array['biceps'], false,
  array['Incline bench 45-60 degrees','Let arms hang fully','Don''t shrug or lift elbows'],
  'Sit on incline bench. Let arms hang behind body for extra bicep stretch, then curl.'),
('db_tricep_oh_ext', 'Overhead Dumbbell Tricep Extension', 'arms', array['dumbbell'], 'triceps', array['triceps'], false,
  array['Both hands on one DB','Elbows close to head','Lower DB behind head','Extend to lockout'],
  'Hold one DB overhead with both hands. Lower behind head, extend back to overhead.'),
('db_tricep_kickback', 'Dumbbell Tricep Kickback', 'arms', array['dumbbell','bench'], 'triceps', array['triceps'], false,
  array['Hinge forward, flat back','Upper arm parallel to floor, locked in place','Extend only at elbow'],
  'Hinge forward. Upper arm parallel to floor. Extend DB back by straightening elbow only.'),
('bench_dip', 'Bench Dip', 'arms', array['bench','bodyweight'], 'triceps', array['triceps','chest','shoulders'], true,
  array['Hands on bench edge, fingers forward','Feet out for harder, in for easier','Lower until upper arms parallel','Don''t shrug'],
  'Hands on bench behind you. Slide butt off, lower by bending elbows, press back up.'),

-- Core
('db_russian_twist', 'Dumbbell Russian Twist', 'core', array['dumbbell'], 'obliques', array['obliques','core'], false,
  array['Lean back 45 degrees','Feet off floor for harder','Rotate from torso, not arms','Controlled pace'],
  'Seated, lean back, hold one DB. Rotate DB side to side, touching ground each side.'),
('db_suitcase_carry', 'Suitcase Carry', 'core', array['dumbbell'], 'core', array['core','obliques','forearms'], false,
  array['Single DB, one hand','Stand tall, don''t lean','Walk steady for distance'],
  'Heavy DB in one hand. Walk for distance or time keeping perfectly upright.'),
('plank', 'Plank', 'core', array['bodyweight'], 'core', array['core'], false,
  array['Elbows under shoulders','Body in one straight line','Squeeze glutes and quads','Breathe'],
  'Forearms on floor, body in straight line. Hold for time.'),
('side_plank', 'Side Plank', 'core', array['bodyweight'], 'obliques', array['obliques','core'], false,
  array['One forearm on floor','Stack hips, don''t let them sag','Body straight from head to heel'],
  'Side-lying with one forearm down. Lift hips so body is straight. Hold for time per side.'),
('dead_bug', 'Dead Bug', 'core', array['bodyweight'], 'core', array['core'], false,
  array['Lower back pressed into floor','Slow, opposite arm and leg','Don''t let back arch'],
  'On back, arms up, knees at 90 degrees. Lower opposite arm + leg, return, switch sides.'),
('band_pallof', 'Band Pallof Press', 'core', array['band'], 'core', array['core','obliques'], false,
  array['Band anchored at chest height','Hold at sternum, press straight out','Resist the rotation','Hold, return'],
  'Band anchored sideways at chest height. Hold handle at sternum, press away and hold, return.')

on conflict (id) do update set
  name = excluded.name,
  category = excluded.category,
  equipment = excluded.equipment,
  primary_muscle = excluded.primary_muscle,
  muscle_groups = excluded.muscle_groups,
  is_compound = excluded.is_compound,
  cues = excluded.cues,
  instructions = excluded.instructions;
