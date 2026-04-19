# LiftCast

Workout app with phone-to-monitor sync and AI-driven plan adaptation.
Your phone is the controller, a monitor in the garage is the display,
and Claude revises your plan as you actually lift.

**v1.2.0** adds dynamic adaptation: after each completed week, Claude
reviews your actual reps, weights, and skipped sets, and proposes
targeted changes to upcoming workouts. Micro-level: every exercise
tile now shows "last time" performance and pre-fills your weight input.

## What each version added

- **v1.0** — auth, Supabase realtime, phone→monitor cast
- **v1.1** — exercise library, AI plan generator, active workout mode,
  rest timer (fullscreen on the display), session history
- **v1.2** — "last time" pre-fill, weekly plan adaptation, per-plan
  detail view with adjustment history

## Stack

- React 18 + Vite + Tailwind (Plus Jakarta Sans, dark theme)
- Supabase (auth, realtime, Postgres)
- Anthropic Claude Sonnet 4.6 for generation and adaptation
- Express (CommonJS) serving the SPA and AI endpoints
- Railway-ready via `nixpacks.toml`

## How adaptation works

When you finish all sessions in a week, a card appears on the home
screen: "Week N is complete". Tap it (or open the plan from Plans →
plan row → Adapt plan) and the client:

1. Builds a per-exercise performance report from your sessions in that
   week (reps hit vs target, avg weight, skipped/crushed/struggled
   classification)
2. Sends the plan, the upcoming workouts, the report, and the
   filtered exercise catalog to `/api/ai/adapt-plan`
3. Claude returns structured `update_prescription`, `swap_exercise`, or
   `remove` actions with a short reason for each
4. You get a diff preview ("3×8-10 → 3×9-11 · hit top of range 3/3
   sets") with per-change checkboxes. Uncheck anything you don't want.
5. Apply — workouts get updated in-place, and the full proposal is
   logged to `plan_adjustments` for audit.

Guidance given to the model (in the system prompt):

- "crushed" consistently → bump top of rep range by 2, or add a set on
  isolation work
- "hit" top of range consistently → bump range up by 1 (e.g. 8-10 → 9-11)
- "struggled" or "missed" → keep the same prescription or swap to an
  easier variant
- "NOT DONE" (skipped entirely) → consider swap or remove
- Be conservative — change 3-6 exercises, not everything. Only change
  what the data supports.

## Quick setup (if upgrading from v1.1)

1. Run the new migration: paste
   `supabase/migrations/003_plan_adjustments.sql` into Supabase SQL
   editor and run. Creates the `plan_adjustments` table with RLS.
2. No new env vars. `ANTHROPIC_API_KEY` is already required from v1.1.
3. Copy the v1.2 files over, `npm install`, `git push`. Railway will
   rebuild.

## First-time setup

### 1. Supabase

Create project at https://supabase.com, grab URL + anon key from
**Project Settings → API**, paste into `.env` as `VITE_SUPABASE_URL`
and `VITE_SUPABASE_ANON_KEY`.

Run the migrations in order, in SQL Editor:
1. `supabase/migrations/001_initial.sql`
2. `supabase/migrations/002_exercises_plans_sessions.sql`
3. `supabase/migrations/003_plan_adjustments.sql`

### 2. Anthropic

Get a key at https://console.anthropic.com. Set `ANTHROPIC_API_KEY` in
`.env` locally and in Railway's Variables for deploy.

A plan generation runs about a penny. An adaptation is a bit cheaper
because the catalog is filtered to exercises already in your plan.

### 3. Local

```powershell
npm install
cp .env.example .env
# fill in the Supabase and Anthropic keys
```

Run in two terminals:
```powershell
npm run server
```
```powershell
npm run dev
```

### 4. Deploy (Railway)

```powershell
git add .
git commit -m "feat: LiftCast v1.2.0 - adaptive plans"
git push
```

Railway vars:

| Name | Required by | When read |
|---|---|---|
| `VITE_SUPABASE_URL` | Vite build | Build time |
| `VITE_SUPABASE_ANON_KEY` | Vite build | Build time |
| `ANTHROPIC_API_KEY` | server | Runtime on each /api/ai/* request |
| `ANTHROPIC_MODEL` | server | Runtime (optional, default `claude-sonnet-4-6`) |

### 5. Garage kiosk

Unchanged since v1.0. See `scripts/kiosk/README.md`.

## Routes

- `/login` — auth
- `/` — home, shows next workout + adapt prompt when eligible
- `/plans` — list all plans
- `/plans/:id` — plan detail, trigger adaptation, adjustment history
- `/workout/:id` — active workout controller (phone)
- `/history` — session history
- `/cast` — garage display

## API

- `GET /api/health` — status, model, anthropic_configured flag
- `POST /api/ai/generate-plan` — auth'd, generates full plan JSON
- `POST /api/ai/adapt-plan` — auth'd, returns validated adjustments for
  upcoming workouts based on a completed week's performance

Both AI endpoints use Claude's `tool_use` to force structured output,
then server-side validate that referenced workout/exercise IDs exist.

## Data shape

### active_sessions.state (realtime-broadcast)

```json
{
  "mode": "idle | test | workout",
  "workout": {
    "id": "uuid", "name": "Upper A",
    "exercises": [{ "exercise_id", "name", "sets", "reps", "rest_sec", "cues": [...] }],
    "currentExerciseIdx": 0, "currentSetNumber": 1,
    "completedSets": [{ "exerciseIdx", "setNumber", "actualReps", "weightKg", "timestamp" }],
    "startedAt": 1234567890
  },
  "restTimer": { "startedAt": 1234567890, "durationSec": 90 }
}
```

### plan_adjustments.changes (audit)

```json
[
  {
    "workout_id": "uuid",
    "exercise_id": "db_bench_press",
    "action": "update_prescription",
    "before": { "sets": 3, "reps": "8-10", "rest_sec": 90 },
    "new_prescription": { "sets": 3, "reps": "9-11" },
    "reason": "Hit 10/10/10 reps in week 1 — progress the rep range"
  }
]
```

## Troubleshooting

**Adapt button is disabled.** You haven't fully completed a week yet.
All workouts in a single week need to have at least one saved session.

**Adaptation says "no performance data".** Same — the weekly report is
empty. Finish at least one full week of the plan and try again.

**Some adjustments show in "dropped" list.** Claude referenced a
workout_id or exercise_id that didn't exist. The server validates and
drops anything invalid before returning. Rare with Sonnet 4.6.

**"Last time" tile shows wrong weight.** It pulls the *heaviest*
weight from your last session on that exercise. Edit the weight
manually and the next log will reflect reality.

**Plan detail → Adapt button returns anthropic_not_configured.** Set
`ANTHROPIC_API_KEY` in Railway Variables and restart the service.

## Version

1.2.0
