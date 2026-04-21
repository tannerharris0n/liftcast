# LiftCast v1.5.0 — AI starting weights + conversational editor + manual editor

Ship on top of v1.4.3. Requires migration 006 (see below). Same env vars
as v1.4.3 (CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, SUPABASE_SERVICE_ROLE_KEY,
ANTHROPIC_API_KEY).

## What's new

### AI proposes starting weights
When you generate a new plan with the strength baseline wizard (from v1.4.3),
the AI now also proposes a starting weight per weighted exercise. It uses
your dumbbell max and upper/lower/core self-rating to suggest realistic kg,
rounded to 2.5kg increments, and respects your dumbbell ceiling.

Rules of thumb the AI follows:
- Bodyweight / band-only / time-based exercises get no suggestion (blank)
- Compound lifts (bench, row, goblet squat): ~50-65% of dumbbell max for
  intermediate, lower for beginner/weak, higher for strong/advanced
- Isolation lifts (curls, raises): ~25-40% of dumbbell max
- Conservative bias for novice and returning users

These show up in the plan detail view as "X lb suggested" next to each
exercise, and auto-prefill the weight input on your very first attempt of
that exercise. After you log sets, your real performance takes over —
suggestions only matter on day one.

### Conversational AI editor
Tap "✨ Edit with AI" on any plan's detail page. Type what you want changed
in plain English — the AI proposes specific edits with before/after diffs,
and you approve the ones you want to apply.

Examples of requests that work:
- "swap bulgarian split squats for reverse lunges in week 3"
- "I tweaked my shoulder - cut overhead pressing everywhere"
- "this feels too easy, add a set to compound lifts"
- "cut volume 20% across the board, I'm traveling next month"

The AI returns targeted edits only — it won't rewrite your whole plan
unless you ask. Each edit shows up as a checkbox-able card with:
- Which workout it affects
- What action (update / swap / remove / add)
- Before → after diff
- Claude's reason

Un-applied proposals can be discarded. Applied edits are logged in the
Adjustment history section at the bottom of each plan.

### Manual per-exercise editor
Every exercise in every workout now has an "Edit" button in the plan
detail view. Opens a dialog where you can change sets, reps, rest, notes,
suggested weight, or swap to a different exercise from the catalog.

Also: an "+ Add exercise" link at the bottom of each workout lets you
insert new movements into days you want to modify.

Manual edits apply instantly and log to the Adjustment history with
a "(manual)" prefix.

### Better plan detail view
- Workouts are now expandable: tap to see the exercise list inline
  instead of having to navigate to the workout page
- Each exercise row shows sets × reps, rest, and (if set) suggested weight
- "Start →" link on the header stays for quick launch into workout mode

## Migration

Apply **supabase/migrations/006_suggested_weights.sql** in the Supabase SQL
editor before deploying the server. It's a documentation migration — no
table changes, just an expression index on `plans` for future analytics.
The `suggested_weight_kg` field lives inside the existing `workouts.exercises`
JSONB, so no schema change is needed.

Existing plans without suggested weights continue to work. The controller
falls back to history-based prefill or empty input.

## Upgrade steps

1. Apply migration 006 in Supabase SQL editor
2. Extract tarball over your existing repo
3. `npm install`
4. `git add -A && git commit -m "v1.5.0: AI weights + editors"`
5. `git push` → Railway auto-deploys

No env var changes. No breaking changes for existing data.

## Files changed

- `supabase/migrations/006_suggested_weights.sql` (new)
- `server.cjs`:
  - Generator tool schema: `suggested_weight_kg` field on each exercise
  - Generator prompt: starting-weight rules from baseline
  - New `/api/ai/edit-plan` endpoint for conversational editing
- `src/lib/api.js`: adds `editPlan()` client helper
- `src/lib/data.js`: adds `applyEdits()` for the new action shape
  (update_exercise, swap_exercise, remove_exercise, add_exercise)
- `src/routes/Workout.jsx`: prefill fallback to `suggested_weight_kg`
- `src/routes/PlanDetail.jsx`: unit toggle, exercise-level display,
  AI editor panel, manual edit dialog, add-exercise flow

## What's next

Nothing specific queued. Open questions if you want to keep iterating:

- Plan templates / "save as" so you can clone a plan you liked
- Per-session RPE tracking and AI use of it in adapt-plan
- Rest-day / deload week modeling
- Multi-plan workflow (A/B split cycles)
- Home-display multi-user switcher (mentioned earlier but deferred)
