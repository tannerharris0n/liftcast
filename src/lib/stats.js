/**
 * Statistical rollups for the dashboard. Pure functions that take
 * already-fetched data (sessions, weights) and compute derived metrics.
 */

// -----------------------------------------------------------------------
// Streak
// -----------------------------------------------------------------------
function isoDay(d) {
  const date = d instanceof Date ? d : new Date(d);
  return date.getFullYear() + '-' +
    String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

/**
 * Consecutive calendar days (local time) ending today or yesterday
 * that have at least one completed session. Returns 0 if the last
 * session was more than 1 day ago.
 */
export function computeStreak(sessions) {
  const days = new Set(
    (sessions || [])
      .filter((s) => s.completed_at || s.started_at)
      .map((s) => isoDay(s.completed_at || s.started_at))
  );
  if (days.size === 0) return 0;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let cursor = new Date(today);

  // If no session today, allow yesterday
  if (!days.has(isoDay(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!days.has(isoDay(cursor))) return 0;
  }

  let streak = 0;
  while (days.has(isoDay(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// -----------------------------------------------------------------------
// Weekly rollups (Monday-Sunday, local time)
// -----------------------------------------------------------------------
function mondayOf(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const dow = x.getDay(); // 0=Sun, 1=Mon, ... 6=Sat
  const offset = dow === 0 ? 6 : dow - 1;
  x.setDate(x.getDate() - offset);
  return x;
}

/**
 * Bucket sessions by ISO-week (Monday-start). Returns the last `weeksBack`
 * weeks including the current one, oldest first.
 * Each week: { weekStart (Date), label, sessions, volumeKg, minutes }
 */
export function weeklyRollups(sessions, { weeksBack = 8 } = {}) {
  const now = new Date();
  const thisMonday = mondayOf(now);
  const out = [];
  for (let i = weeksBack - 1; i >= 0; i--) {
    const start = new Date(thisMonday);
    start.setDate(start.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    const inWeek = (sessions || []).filter((s) => {
      const t = new Date(s.completed_at || s.started_at);
      return t >= start && t < end;
    });

    out.push({
      weekStart: start,
      label: start.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      sessions: inWeek.length,
      volumeKg: inWeek.reduce((sum, s) => sum + Number(s.total_volume_kg || 0), 0),
      minutes: inWeek.reduce((sum, s) => sum + Math.floor((s.duration_sec || 0) / 60), 0)
    });
  }
  return out;
}

// -----------------------------------------------------------------------
// Calories (MET-based estimate)
// -----------------------------------------------------------------------
// Moderate-to-vigorous resistance training, Compendium of Physical
// Activities lists 3.5-6.0 METs depending on intensity. Using 5.0 as
// a reasonable middle ground for compound-heavy dumbbell/bench work.
export const MET_STRENGTH = 5.0;

/** kcal per minute formula: (MET * bodyWeightKg * 3.5) / 200 */
export function caloriesForSession(session, bodyWeightKg) {
  if (!session || !session.duration_sec || !bodyWeightKg) return 0;
  const minutes = session.duration_sec / 60;
  return (MET_STRENGTH * Number(bodyWeightKg) * 3.5 / 200) * minutes;
}

export function weeklyCalories(weeks, bodyWeightKg, { minutesToKcal = true } = {}) {
  if (!bodyWeightKg) return weeks.map(() => 0);
  const perMin = (MET_STRENGTH * Number(bodyWeightKg) * 3.5) / 200;
  return weeks.map((w) => (minutesToKcal ? Math.round(w.minutes * perMin) : w.minutes));
}

// -----------------------------------------------------------------------
// Personal records
// -----------------------------------------------------------------------
// Epley 1RM estimate: 1RM = w * (1 + reps/30). Useful when comparing
// sets done at different rep counts.
export function epley1RM(weightKg, reps) {
  if (!weightKg || !reps) return 0;
  return Number(weightKg) * (1 + Number(reps) / 30);
}

/**
 * For each exercise that appears in history, find the set with the
 * highest estimated 1RM. Returns up to `limit` entries sorted desc.
 */
export function topPRs(sessions, { limit = 6 } = {}) {
  const byExercise = {};
  for (const s of sessions || []) {
    for (const st of s.sets || []) {
      const est = epley1RM(st.weightKg, st.actualReps);
      if (!est) continue;
      const key = st.exercise_id;
      const entry = byExercise[key];
      if (!entry || est > entry.estimated1RM) {
        byExercise[key] = {
          exercise_id: key,
          weightKg: Number(st.weightKg) || 0,
          reps: Number(st.actualReps) || 0,
          estimated1RM: est,
          date: s.completed_at || s.started_at
        };
      }
    }
  }
  return Object.values(byExercise)
    .sort((a, b) => b.estimated1RM - a.estimated1RM)
    .slice(0, limit);
}

// -----------------------------------------------------------------------
// Weight trend
// -----------------------------------------------------------------------

/**
 * Take an array of body_weights rows and produce chart-ready points.
 * If `smooth` is true, applies a small moving average for a cleaner line.
 */
export function weightTrendPoints(weights, { smooth = true, window = 3 } = {}) {
  const pts = (weights || []).map((w) => ({
    t: new Date(w.logged_at).getTime(),
    date: w.logged_at,
    weightKg: Number(w.weight_kg)
  }));
  if (!smooth || pts.length < window) return pts;
  const smoothed = [];
  for (let i = 0; i < pts.length; i++) {
    const lo = Math.max(0, i - Math.floor(window / 2));
    const hi = Math.min(pts.length, i + Math.ceil(window / 2));
    let sum = 0, n = 0;
    for (let j = lo; j < hi; j++) { sum += pts[j].weightKg; n++; }
    smoothed.push({ ...pts[i], smoothedKg: sum / n });
  }
  return smoothed;
}

/** Estimate weekly weight change from the last `days` of data. */
export function weeklyWeightChange(weights, { days = 28 } = {}) {
  if (!weights || weights.length < 2) return null;
  const cutoff = Date.now() - days * 86400000;
  const recent = weights.filter((w) => new Date(w.logged_at).getTime() >= cutoff);
  if (recent.length < 2) return null;
  const first = recent[0];
  const last = recent[recent.length - 1];
  const daysBetween = (new Date(last.logged_at) - new Date(first.logged_at)) / 86400000;
  if (daysBetween < 1) return null;
  const deltaKg = Number(last.weight_kg) - Number(first.weight_kg);
  return {
    deltaKg,
    perWeekKg: (deltaKg / daysBetween) * 7,
    daysSpanned: Math.round(daysBetween)
  };
}
