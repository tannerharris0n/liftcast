# LiftCast

Workout app with phone-to-monitor sync, AI plan adaptation, and a
weight-loss progress dashboard. Phone is the controller, garage monitor
is the display, and Claude revises your plan based on what you
actually lift.

**v1.3.0** ships the dashboard: weight trend with goal-line overlay,
streak counter, weekly training volume, MET-based calorie estimates,
and top lifts by estimated 1RM. Quick weight logging right from the
dashboard.

## What each version added

- **v1.0** — auth, Supabase realtime, phone→monitor cast
- **v1.1** — exercise library, AI plan generator, workout mode, rest
  timer, session history
- **v1.2** — "last time" per-exercise history, weekly plan adaptation
- **v1.3** — progress dashboard: weight trend, streak, weekly volume,
  calorie estimates, top lifts

## Stack

- React 18 + Vite + Tailwind (Plus Jakarta Sans, dark theme)
- Supabase (auth, realtime, Postgres)
- Anthropic Claude Sonnet 4.6 for generation + adaptation
- Express (CommonJS) serving the SPA and AI endpoints
- Railway-ready via `nixpacks.toml`

## Upgrade path from v1.2

1. Run `supabase/migrations/004_body_weights.sql` in the Supabase SQL
   editor
2. Copy the v1.3 files over `C:\Projects\liftcast`
3. `npm install` (no new deps, lockfile refresh only)
4. `git add . && git commit -m "feat: v1.3.0" && git push`
5. Railway redeploys; no new env vars

## The dashboard

Open it at `/dashboard` or from the **Progress** nav tile on the home
page. No charts render until you log data; the empty states point you
at the first action.

**Weight hero card** — Current weight, goal weight, distance to goal,
and rate of change per week (averaged over the last 28 days). A
smoothed trend line shows your weigh-ins over time with the goal
weight as a dashed green overlay. Progress bar tracks starting → goal.

**Quick stats** — Streak (consecutive days with a session ending today
or yesterday), sessions this week, total volume lifted this week, and
estimated kilocalories burned this week.

**Weekly volume chart** — Vertical bars of last 8 weeks. Shows
consistency and progression at a glance.

**Weekly calories chart** — Same 8 weeks, energy estimate based on MET
5.0 × current body weight × session minutes. Rough — don't mistake
this for a food-tracker-grade number.

**Top lifts** — Best estimated 1RM per exercise (Epley formula:
weight × (1 + reps/30)), ranked desc, up to 6 shown. Updates
automatically from your logged sets.

**Recent weigh-ins** — Last 10 entries with notes.

## Logging weight

Tap **Log weight** on the dashboard, enter kg, optionally add a note
("morning", "post-workout", etc). Multiple entries per day are fine —
the trend line uses a 3-point moving average to smooth noise.

## First-time setup

### 1. Supabase

Create project at https://supabase.com, grab URL + anon key from
**Project Settings → API**.

Run the migrations in order, in SQL Editor:
1. `supabase/migrations/001_initial.sql`
2. `supabase/migrations/002_exercises_plans_sessions.sql`
3. `supabase/migrations/003_plan_adjustments.sql`
4. `supabase/migrations/004_body_weights.sql`

### 2. Anthropic

Get a key at https://console.anthropic.com. Set `ANTHROPIC_API_KEY` in
`.env` locally and in Railway's Variables.

### 3. Local

```powershell
npm install
cp .env.example .env
# fill in Supabase + Anthropic keys
```

Run:
```powershell
npm run server
```
```powershell
npm run dev
```

### 4. Railway

```powershell
git push
```

Required vars:

| Name | Required by | When read |
|---|---|---|
| `VITE_SUPABASE_URL` | Vite build | Build time |
| `VITE_SUPABASE_ANON_KEY` | Vite build | Build time |
| `ANTHROPIC_API_KEY` | server | Runtime |
| `ANTHROPIC_MODEL` | server | Runtime (optional) |

### 5. Garage kiosk

Unchanged since v1.0. See `scripts/kiosk/README.md`.

## Routes

- `/login` — auth
- `/` — home
- `/dashboard` — progress dashboard (new)
- `/plans` — plan list
- `/plans/:id` — plan detail + adaptation
- `/workout/:id` — active workout (phone controller)
- `/history` — session list
- `/cast` — garage display

## Data shape — body_weights

```sql
id uuid,
user_id uuid,
weight_kg numeric(5,2),
logged_at timestamptz,
note text,
created_at timestamptz
```

RLS policy: users see only their own rows.

## Calorie math

MET (metabolic equivalent of task) × body weight in kg × 3.5 ÷ 200 =
kcal per minute. Moderate-to-vigorous resistance training sits in the
3.5-6.0 MET range in the Compendium of Physical Activities. LiftCast
uses 5.0 as a single value for all strength sessions — close enough
for trend awareness, not a substitute for calorimetry.

## 1RM math

Epley formula: estimated 1RM = weight × (1 + reps/30). Makes it
meaningful to compare, say, 27.5kg × 10 against 30kg × 6. Both
estimate around 37kg. Fine for trend purposes; don't actually go
attempt your estimated 1RM without working up properly.

## Troubleshooting

**Dashboard shows 0 kcal with a body weight set.** The weekly kcal
calc multiplies by session *minutes*, which requires sessions with a
`duration_sec`. If you finished a session too fast or without using
the real timer, duration might be 0. Finish at least one workout with
real elapsed time to see values.

**Streak says 0 but I lifted yesterday.** `computeStreak` looks for
sessions with `completed_at` OR `started_at` in the last day.
Confirm the session got saved (**History** page) — if you hit "End
workout early" without saving, no row was created.

**Chart looks jumpy.** The line chart applies a 3-point moving average
by default to smooth daily noise. If you've only logged a few weigh-
ins, it'll still look jittery. More data points → smoother line.

**"est. 1RM" numbers seem low.** Epley is designed for 1-10 reps. At
higher rep counts it still works but gets less precise. If you're
doing 15+ reps and the number feels off, that's why.

## Version

1.3.0
