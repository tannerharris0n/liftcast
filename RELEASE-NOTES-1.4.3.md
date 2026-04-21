# LiftCast v1.4.3 — unit preference + strength baseline + exit button

Ship on top of v1.4.2. No migration required. Same env vars as v1.4.2
(CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, SUPABASE_SERVICE_ROLE_KEY).

## What's new

### Pounds by default
- All weights now display in pounds by default, with a kg toggle available
  on Home, Workout, Dashboard, and History headers (small `lb | kg` pill)
- Database still stores canonical kg — switching units changes what you see,
  not what's recorded
- Per-device preference, persists across sessions via localStorage
- Live sync: flipping the toggle on one page updates all open pages

### Strength baseline wizard
When you create a new plan, you're now asked:
- Overall lifting experience (returning / novice / intermediate / advanced)
- Heaviest pair of dumbbells you own
- Upper / lower / core strength self-rating (weak / beginner / intermediate / strong)
- Injuries or limitations (free text, optional)

The AI uses these to calibrate starting volume and rep ranges:
- Weak / returning / novice → lower volume (2-3 sets), higher reps (10-15),
  longer rest, bodyweight regressions
- Beginner / intermediate → standard volume (3 sets), moderate reps (8-12)
- Strong / advanced → higher volume (3-4 sets), can include lower rep ranges
  (5-8) for compound lifts

Injuries steer the AI away from aggressive exercises in affected regions.

### Proper exit flow
- **"← Exit"** button replaces the back-arrow in the Workout header.
  Confirms before leaving if there's unsaved progress.
- Finishing a workout now returns to the home screen instead of the history
  page. Less confusing for guest / second users who don't know what
  "history" is.

## Upgrade steps

1. Extract tarball over your existing repo
2. `npm install` (no new deps, but lockfile will regenerate)
3. `git add -A && git commit -m "v1.4.3: units + baseline + exit"`
4. `git push` → Railway auto-deploys

No DB migration. No env var changes. No breaking changes for existing users —
their logged weights stay in kg under the hood and display converted.

## What's coming in v1.5

- Migration 006 adding `suggested_weight_kg` to plan workouts
- AI proposes starting weights from your baseline on plan generation
- Conversational AI plan editor: "swap bulgarian split squats for lunges in week 3"
- Manual per-exercise editor

## Files changed

- `src/lib/units.js` (new) — conversion + localStorage helpers
- `src/components/UnitToggle.jsx` (new) — the lb/kg pill
- `src/routes/Plans.jsx` — wizard with baseline section
- `src/routes/Workout.jsx` — exit button, unit-aware inputs, home redirect
- `src/routes/Home.jsx` — toggle in header
- `src/routes/Dashboard.jsx` — all weight displays in user's unit
- `src/routes/History.jsx` — session volume + set weights in user's unit
- `server.cjs` — baseline injection into AI prompt with calibration rules
