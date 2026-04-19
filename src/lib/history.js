import { supabase } from './supabase.js';

/**
 * Return the most recent performance on a given exercise.
 * Returns { session, sets, daysAgo } or null if not found.
 *
 * Implementation note: sessions.sets is a JSONB array, which we can't
 * efficiently query on without a GIN index + @> operator. For a single
 * user's history, fetching the last N sessions and filtering client-side
 * is fast enough and dead simple.
 */
export async function getLastPerformance(userId, exerciseId, { lookback = 20 } = {}) {
  const { data, error } = await supabase
    .from('sessions')
    .select('id, name, started_at, completed_at, sets')
    .eq('user_id', userId)
    .order('started_at', { ascending: false })
    .limit(lookback);
  if (error) {
    console.warn('[history] getLastPerformance error', error);
    return null;
  }

  for (const session of data || []) {
    const sets = (session.sets || []).filter((s) => s.exercise_id === exerciseId);
    if (sets.length > 0) {
      const daysAgo = Math.floor((Date.now() - new Date(session.started_at).getTime()) / 86400000);
      return { session, sets, daysAgo };
    }
  }
  return null;
}

/**
 * Pull all sets for a specific exercise across recent sessions.
 * Useful for trend charts later.
 */
export async function getExerciseTrend(userId, exerciseId, { lookback = 50 } = {}) {
  const { data, error } = await supabase
    .from('sessions')
    .select('id, started_at, sets')
    .eq('user_id', userId)
    .order('started_at', { ascending: false })
    .limit(lookback);
  if (error) return [];

  const rows = [];
  for (const session of data || []) {
    const matching = (session.sets || []).filter((s) => s.exercise_id === exerciseId);
    if (matching.length > 0) {
      rows.push({
        sessionId: session.id,
        date: session.started_at,
        sets: matching
      });
    }
  }
  return rows;
}

/**
 * For a given plan, return the sessions that completed its workouts,
 * keyed by week.
 */
export async function getSessionsForPlan(userId, planId) {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .eq('plan_id', planId)
    .order('started_at', { ascending: true });
  if (error) throw error;
  return data || [];
}
