/**
 * Client-side progression analysis helpers.
 * These summarize session history into inputs for the plan adaptation AI.
 */

/** Parse a rep range string like "8-10" or "30s" into { min, max, isTime }. */
export function parseRepRange(reps) {
  if (typeof reps !== 'string') return { min: null, max: null, isTime: false };
  const trimmed = reps.trim();
  if (trimmed.endsWith('s')) {
    const sec = parseInt(trimmed, 10);
    return { min: sec, max: sec, isTime: true };
  }
  const m = trimmed.match(/^(\d+)\s*(?:-|to|–)?\s*(\d+)?$/);
  if (!m) return { min: null, max: null, isTime: false };
  const lo = parseInt(m[1], 10);
  const hi = m[2] ? parseInt(m[2], 10) : lo;
  return { min: Math.min(lo, hi), max: Math.max(lo, hi), isTime: false };
}

/**
 * Classify how a user performed against a target rep range.
 * Returns one of: 'crushed', 'hit', 'close', 'struggled', 'missed'.
 */
export function classifySetPerformance(actualReps, targetRange) {
  const { min, max } = targetRange;
  if (min == null) return 'unknown';
  if (actualReps >= max + 2) return 'crushed';
  if (actualReps >= max) return 'hit';
  if (actualReps >= min) return 'close';
  if (actualReps >= Math.floor(min * 0.7)) return 'struggled';
  return 'missed';
}

/**
 * Summarize how the user performed on a particular exercise within a
 * window of completed sessions. Returns an object the AI can reason about.
 */
export function summarizeExercisePerformance(exerciseId, targetReps, sessions) {
  const range = parseRepRange(targetReps);
  const allSets = [];
  for (const s of sessions) {
    for (const st of s.sets || []) {
      if (st.exercise_id !== exerciseId) continue;
      allSets.push({
        date: s.started_at,
        reps: Number(st.actualReps) || 0,
        weightKg: Number(st.weightKg) || 0,
        rpe: st.rpe || null,
        targetReps: st.targetReps || targetReps
      });
    }
  }

  if (allSets.length === 0) {
    return {
      exercise_id: exerciseId,
      completed_sets: 0,
      note: 'no data'
    };
  }

  const buckets = { crushed: 0, hit: 0, close: 0, struggled: 0, missed: 0, unknown: 0 };
  let repSum = 0;
  let weightSum = 0;
  let weightCount = 0;
  let lastWeight = null;
  for (const set of allSets) {
    const cls = classifySetPerformance(set.reps, range);
    buckets[cls] = (buckets[cls] || 0) + 1;
    repSum += set.reps;
    if (set.weightKg > 0) {
      weightSum += set.weightKg;
      weightCount++;
      lastWeight = set.weightKg;
    }
  }

  return {
    exercise_id: exerciseId,
    target_range: targetReps,
    completed_sets: allSets.length,
    avg_reps: Math.round((repSum / allSets.length) * 10) / 10,
    avg_weight_kg: weightCount ? Math.round((weightSum / weightCount) * 10) / 10 : null,
    last_weight_kg: lastWeight,
    breakdown: buckets,
    reps: allSets.map((s) => s.reps)
  };
}

/**
 * Given plan workouts + sessions, produce a per-week performance report
 * the AI can use to adjust upcoming weeks.
 */
export function buildWeeklyReport(workouts, sessions, week) {
  const workoutsInWeek = workouts.filter((w) => w.week === week);
  const workoutIds = new Set(workoutsInWeek.map((w) => w.id));
  const sessionsInWeek = sessions.filter((s) => workoutIds.has(s.workout_id));

  const perExercise = {};
  for (const w of workoutsInWeek) {
    for (const ex of w.exercises || []) {
      const key = ex.exercise_id;
      if (!perExercise[key]) {
        perExercise[key] = {
          exercise_id: key,
          target_reps: ex.reps,
          target_sets: ex.sets,
          rest_sec: ex.rest_sec,
          workout_ids: [],
          summary: null
        };
      }
      perExercise[key].workout_ids.push(w.id);
    }
  }

  for (const key of Object.keys(perExercise)) {
    const entry = perExercise[key];
    entry.summary = summarizeExercisePerformance(key, entry.target_reps, sessionsInWeek);
  }

  return {
    week,
    workouts_in_week: workoutsInWeek.length,
    sessions_completed: sessionsInWeek.length,
    exercises: Object.values(perExercise)
  };
}

/** Figure out which week is the "most recently fully completed" one. */
export function mostRecentCompletedWeek(workouts, sessions) {
  const byWeek = {};
  for (const w of workouts) {
    byWeek[w.week] = byWeek[w.week] || { total: 0, done: 0 };
    byWeek[w.week].total++;
  }
  const completedWorkoutIds = new Set(
    sessions.filter((s) => s.completed_at).map((s) => s.workout_id).filter(Boolean)
  );
  for (const w of workouts) {
    if (completedWorkoutIds.has(w.id)) byWeek[w.week].done++;
  }
  let best = null;
  for (const weekStr of Object.keys(byWeek)) {
    const week = Number(weekStr);
    const { total, done } = byWeek[week];
    if (done >= total && total > 0) {
      if (best == null || week > best) best = week;
    }
  }
  return best;
}
