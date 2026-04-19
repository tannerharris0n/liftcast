# LiftCast — detailed setup

## Migrations

Run all four in order in the Supabase SQL editor:

1. `supabase/migrations/001_initial.sql` — profiles, active_sessions,
   realtime publication
2. `supabase/migrations/002_exercises_plans_sessions.sql` — exercises
   (with seed), plans, workouts, sessions
3. `supabase/migrations/003_plan_adjustments.sql` — adaptation audit
4. `supabase/migrations/004_body_weights.sql` — weight tracking (new in v1.3)

Verify after 004:
- **Table Editor** → `body_weights` exists with RLS on
- `select count(*) from public.exercises;` returns 35

## Upgrading from v1.2 to v1.3

Only change is migration 004. No new env vars, no new deps.

```powershell
# 1. Run migration 004 in Supabase SQL editor
# 2. Then locally:
tar xf $HOME\Downloads\liftcast-v1.3.0.tar.gz -C $HOME\Downloads
Copy-Item -Recurse -Force $HOME\Downloads\liftcast-v1.3.0\* C:\Projects\liftcast\
cd C:\Projects\liftcast
npm install
git add .
git commit -m "feat: v1.3.0 - progress dashboard"
git push
```

## What you'll see as a first-time dashboard user

Without data, everything is an empty state pointing at the first action:

- **Weight card** shows "No weigh-ins yet" with a "Log weight" CTA.
  Log your first weight → the hero card re-renders with trend line.
- **Streak** shows 0 days until you finish and save a real session.
- **Volume bar chart** shows gray stubs for the 8 weeks.
- **Calories card** says "log weight for estimate" — the MET math
  needs your body weight.
- **Top lifts** asks you to log weights during a session.

After a few weigh-ins and a few sessions, the whole thing fills in.

## Dashboard mechanics

**Weight trend smoothing.** `weightTrendPoints` applies a 3-point
moving average by default. If you log multiple weigh-ins on the same
day they all show as dots but the smoothed line connects them.

**Streak definition.** Consecutive calendar days (local time) with a
session. The streak continues if you lifted today OR yesterday. Miss
two days in a row and the streak resets to 0.

**MET value for calorie estimates.** Hard-coded to 5.0 in
`src/lib/stats.js`. This is a reasonable middle ground for compound-
heavy strength training per the Compendium of Physical Activities
(range 3.5-6.0 depending on intensity). You could adjust:
- Circuit-style high-volume work → 6.0
- Rest-heavy heavy strength → 3.5
- Current: 5.0

To change, edit `MET_STRENGTH` in `src/lib/stats.js`.

**PR ranking.** Uses Epley estimated 1RM: `weight × (1 + reps/30)`.
Works well for 1-10 rep sets. Higher reps (15+) get less accurate
but still directionally useful.

## Anthropic usage (unchanged from v1.2)

Generation: ~$0.06 per plan.
Adaptation: ~$0.02 per adaptation.
Dashboard features are all client-side math, no AI calls.

## Troubleshooting

**"Log weight" dialog won't submit.** Check the value is a positive
number ≤ 500 (the table constraint). Browser number inputs sometimes
accept weirdness.

**Weight chart breaks after a single weigh-in.** With only one data
point, the smoothed line trivially equals that point. The chart
displays correctly but you won't see a line — add a second weigh-in.

**Streak is wrong across time zones.** `isoDay` uses local time from
the device. If you log sessions from multiple time zones the day
boundaries might shift by ±1.

**Progress bar shows "100%" but weight hasn't reached goal.** Can
happen if your starting weight (first weigh-in) was already below
goal. Not a bug — it just means your "starting to goal" span went the
wrong way.

## Future direction (v1.4 candidates)

- Per-exercise MET values for better calorie accuracy
- Weight trend on the active plan to inform adaptation
  (Claude already sees the goal, but not the actual trajectory)
- Photo/measurement tracking alongside weight
- Goal revision flow ("you're losing faster than planned, update goal?")
- Auto-adapt toggle that applies AI changes silently without the
  preview step

None of these are in scope for v1.3 — just notes for later.
