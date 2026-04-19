# LiftCast — detailed setup

## Migrations

Run all three in order in the Supabase SQL editor:

1. `supabase/migrations/001_initial.sql` — profiles, active_sessions,
   realtime publication
2. `supabase/migrations/002_exercises_plans_sessions.sql` — exercises
   (with seed), plans, workouts, sessions
3. `supabase/migrations/003_plan_adjustments.sql` — plan_adjustments
   audit table (new in v1.2)

Verify after 003:
- **Table Editor** → `plan_adjustments` exists with RLS on
- **SQL Editor** run `select count(*) from public.exercises;` →
  returns 35

## Upgrading an existing install from v1.1

The only new thing is migration 003. Env vars are unchanged. Process:

1. Run `003_plan_adjustments.sql` in Supabase SQL editor
2. Copy the v1.2 files over your `C:\Projects\liftcast` directory
3. `npm install` (no new dependencies, but lockfile will refresh)
4. `git add . && git commit -m "feat: v1.2.0" && git push`
5. Railway auto-deploys

No migration data loss; adjustments only start logging from v1.2 usage.

## Testing the adapt flow locally

You need enough session history to make adaptation meaningful. Fastest
path:

1. Sign up, generate a plan with 2 weeks / 3 sessions per week (short)
2. Open `/workout/{id}` for each of the 3 week-1 workouts and log a
   few sets on each. Finish each one (hit "Save session and exit" on
   the completion screen).
3. Go to **Plans** → tap your plan → you should see "Ready to adapt
   week 2 based on week 1" at the top.
4. Tap **Adapt plan**. Wait 10-30 seconds for Claude to respond.
5. Preview appears with a summary and a list of proposed changes.
   Uncheck any you don't want. Apply.
6. Open a week-2 workout to confirm the prescriptions updated.

If the home page doesn't show the adapt prompt but the Plan detail
page does — reload the home page. Home pulls the active plan's
sessions on mount.

## Plan generation vs adaptation — when to use which

**Generate a new plan** (`/plans` → Generate new) when:
- Starting fresh after a break
- Changing equipment availability (bought new stuff, lost access to bench)
- Shifting goal (moving from fat loss to hypertrophy)
- Current plan feels fundamentally wrong (not a small tweak)

**Adapt the current plan** (`/plans/:id` → Adapt plan) when:
- You finished a week and want next week updated based on what you did
- Some exercises are way too easy/hard but the overall structure is fine
- You missed one or two exercises and want them swapped

Adaptation preserves your plan identity and history; generation
creates a brand new plan.

## Anthropic usage and cost

Default model is `claude-sonnet-4-6`. Override with
`ANTHROPIC_MODEL=claude-haiku-4-5` for ~3× cheaper and faster if you
find Sonnet 4.6 overkill. Haiku does fine on adaptation (smaller
decision space than full generation) but can be noticeably worse at
the initial plan.

Typical run sizes for Sonnet 4.6:
- Plan generation (4 weeks, 4/wk): ~4k input + ~3k output ≈ $0.06
- Plan adaptation (8 upcoming workouts): ~2k input + ~1k output ≈ $0.02

## Troubleshooting

**Home page "Week N is complete" card appears but adaptation fails
with "no performance data".** The home page uses
`mostRecentCompletedWeek` which only counts workouts with a completed
session row. If you hit "End workout early" without saving, no
session row is created. Finish a workout properly (log at least one
set, then complete) to fix.

**Applied adjustments don't show up in the workout.** The Workout
route hydrates from the DB on mount. If you have a stale tab open, it
won't re-render. Refresh or re-navigate to the workout.

**Adjustment history is missing on the Plan detail page after
applying.** Race condition between apply and reload — try refreshing
the plan page. All adjustments persist to `plan_adjustments` with
their full `changes` array.

**Wake lock API warnings in the console.** Expected on http:// origins
(localhost excepted). Deploy to HTTPS for the kiosk to hold the screen
on.

**Rest timer ends but the display doesn't return to the workout
view.** The display sets `restTimer: null` implicitly when the
controller logs the next set. If you let the timer complete without
logging a set, the display stays on the "Go when ready" screen — this
is intentional.
