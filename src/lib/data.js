import { supabase } from './supabase.js';

// ---------------------------------------------------------------------------
// Exercises (catalog, read-only)
// ---------------------------------------------------------------------------
export async function listExercises({ equipment } = {}) {
  let q = supabase.from('exercises').select('*').order('category').order('name');
  const { data, error } = await q;
  if (error) throw error;
  if (!equipment || equipment.length === 0) return data;
  const set = new Set(equipment);
  return data.filter((ex) => (ex.equipment || []).some((e) => set.has(e)));
}

// ---------------------------------------------------------------------------
// Profiles - multi-user helpers (v1.4)
// ---------------------------------------------------------------------------

/** List all profiles (household view). */
export async function listProfiles() {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, display_name_slug, email')
    .order('display_name');
  if (error) throw error;
  return data || [];
}

/** Look up a user by their display_name_slug. Used by /cast?user=<slug>. */
export async function findUserBySlug(slug) {
  if (!slug) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, display_name_slug, email')
    .eq('display_name_slug', slug.toLowerCase())
    .maybeSingle();
  if (error) {
    console.warn('[profiles] findUserBySlug failed', error);
    return null;
  }
  return data;
}

export async function getExercise(id) {
  const { data, error } = await supabase.from('exercises').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------
export async function listPlans(userId) {
  const { data, error } = await supabase
    .from('plans')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}

export async function getActivePlan(userId) {
  const { data, error } = await supabase
    .from('plans')
    .select('*')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function setActivePlan(userId, planId) {
  // flip everything else off first
  const { error: offErr } = await supabase
    .from('plans')
    .update({ is_active: false })
    .eq('user_id', userId)
    .neq('id', planId);
  if (offErr) throw offErr;
  const { error } = await supabase
    .from('plans')
    .update({ is_active: true })
    .eq('user_id', userId)
    .eq('id', planId);
  if (error) throw error;
}

/** Save a generated plan + its workouts atomically-ish (best-effort). */
export async function savePlan(userId, planData, workoutsData) {
  // Refuse to save a plan with zero workouts. This used to be possible when
  // the AI response was truncated mid-generation; now we fail loudly instead
  // of committing an orphan plan row.
  if (!Array.isArray(workoutsData) || workoutsData.length === 0) {
    const err = new Error('Cannot save plan: no workouts were generated. Try a smaller plan (fewer weeks or sessions per week) or try again.');
    err.code = 'empty_plan';
    throw err;
  }

  // Insert plan
  const { data: plan, error: planErr } = await supabase
    .from('plans')
    .insert({
      user_id: userId,
      name: planData.name,
      description: planData.description,
      weeks: planData.weeks,
      sessions_per_week: planData.sessions_per_week,
      session_minutes: planData.session_minutes,
      goals: planData.goals || {},
      generated_by: planData.generated_by || 'ai',
      is_active: true
    })
    .select()
    .single();
  if (planErr) throw planErr;

  // Flip all other plans to inactive
  const { error: offErr } = await supabase
    .from('plans')
    .update({ is_active: false })
    .eq('user_id', userId)
    .neq('id', plan.id);
  if (offErr) console.warn('[plans] failed to deactivate old plans', offErr);

  const workoutRows = workoutsData.map((w) => ({
    plan_id: plan.id,
    user_id: userId,
    week: w.week,
    day: w.day,
    name: w.name,
    exercises: w.exercises,
    estimated_minutes: w.estimated_minutes || null
  }));

  const { data: workouts, error: wErr } = await supabase
    .from('workouts')
    .insert(workoutRows)
    .select();
  if (wErr) {
    // Clean up the orphan plan row so the user can retry without a ghost plan
    // lingering. Best-effort; if delete fails we surface the original error.
    await supabase.from('plans').delete().eq('id', plan.id);
    throw wErr;
  }

  return { plan, workouts };
}

export async function deletePlan(planId) {
  const { error } = await supabase.from('plans').delete().eq('id', planId);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Workouts
// ---------------------------------------------------------------------------
export async function listWorkoutsForPlan(planId) {
  const { data, error } = await supabase
    .from('workouts')
    .select('*')
    .eq('plan_id', planId)
    .order('week')
    .order('day');
  if (error) throw error;
  return data;
}

export async function getWorkout(workoutId) {
  const { data, error } = await supabase
    .from('workouts')
    .select('*')
    .eq('id', workoutId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Hydrate a workout's exercise list with full exercise data (name, cues, etc).
 * Uses exercise IDs referenced in the workout. Keeps per-exercise prescription
 * (sets/reps/rest) alongside the catalog data.
 */
export async function hydrateWorkout(workout) {
  if (!workout) return null;
  const ids = (workout.exercises || []).map((e) => e.exercise_id);
  const { data: catalog, error } = await supabase
    .from('exercises')
    .select('*')
    .in('id', ids);
  if (error) throw error;
  const byId = {};
  (catalog || []).forEach((ex) => (byId[ex.id] = ex));

  const exercises = (workout.exercises || []).map((prescribed) => {
    const c = byId[prescribed.exercise_id] || {};
    return {
      exercise_id: prescribed.exercise_id,
      name: c.name || prescribed.exercise_id,
      category: c.category || 'general',
      primary_muscle: c.primary_muscle || '',
      muscle_groups: c.muscle_groups || [],
      equipment: c.equipment || [],
      instructions: c.instructions || '',
      cues: c.cues || [],
      demo_url: c.demo_url || null,
      is_compound: c.is_compound || false,
      sets: prescribed.sets,
      reps: prescribed.reps,
      rest_sec: prescribed.rest_sec,
      notes: prescribed.notes || ''
    };
  });
  return { ...workout, exercises };
}

// ---------------------------------------------------------------------------
// Sessions (history)
// ---------------------------------------------------------------------------
export async function saveSession(userId, workoutSnapshot) {
  if (!workoutSnapshot) return null;
  const sets = workoutSnapshot.completedSets || [];
  const totalVolume = sets.reduce(
    (sum, s) => sum + (Number(s.weightKg) || 0) * (Number(s.actualReps) || 0),
    0
  );
  const durationSec = workoutSnapshot.finishedAt
    ? Math.floor((workoutSnapshot.finishedAt - workoutSnapshot.startedAt) / 1000)
    : null;

  const row = {
    user_id: userId,
    workout_id: workoutSnapshot.id || null,
    plan_id: workoutSnapshot.plan_id || null,
    name: workoutSnapshot.name || 'Workout',
    started_at: new Date(workoutSnapshot.startedAt).toISOString(),
    completed_at: workoutSnapshot.finishedAt ? new Date(workoutSnapshot.finishedAt).toISOString() : null,
    duration_sec: durationSec,
    total_sets: sets.length,
    total_volume_kg: totalVolume,
    sets
  };
  const { data, error } = await supabase.from('sessions').insert(row).select().single();
  if (error) throw error;
  return data;
}

export async function listSessions(userId, { limit = 50 } = {}) {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('user_id', userId)
    .order('started_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data;
}

export async function getSession(id) {
  const { data, error } = await supabase
    .from('sessions')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------------------
// Plan adjustments (v1.2)
// ---------------------------------------------------------------------------

export async function saveAdjustment(userId, adjustment) {
  const { data, error } = await supabase
    .from('plan_adjustments')
    .insert({
      user_id: userId,
      plan_id: adjustment.plan_id,
      triggered_by: adjustment.triggered_by || 'manual',
      based_on_week: adjustment.based_on_week || null,
      summary: adjustment.summary,
      changes: adjustment.changes || [],
      applied: adjustment.applied || false,
      applied_at: adjustment.applied ? new Date().toISOString() : null
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function markAdjustmentApplied(adjustmentId) {
  const { error } = await supabase
    .from('plan_adjustments')
    .update({ applied: true, applied_at: new Date().toISOString() })
    .eq('id', adjustmentId);
  if (error) throw error;
}

export async function listAdjustments(userId, planId) {
  let q = supabase
    .from('plan_adjustments')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (planId) q = q.eq('plan_id', planId);
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

/**
 * Apply a batch of exercise-level changes to workouts. Each change is
 * { workout_id, exercise_id, new_prescription: { sets, reps, rest_sec, notes } }
 * or { workout_id, exercise_id, action: 'swap_exercise', swap_to_exercise_id }.
 * Returns a list of changes actually applied.
 */
export async function applyAdjustments(changes) {
  // Group by workout_id and rewrite each workout's exercises array in one update.
  const byWorkout = {};
  for (const c of changes) {
    if (!c.workout_id) continue;
    byWorkout[c.workout_id] = byWorkout[c.workout_id] || [];
    byWorkout[c.workout_id].push(c);
  }

  const applied = [];
  const workoutIds = Object.keys(byWorkout);
  if (workoutIds.length === 0) return applied;

  // Fetch affected workouts
  const { data: workouts, error: fetchErr } = await supabase
    .from('workouts')
    .select('id, exercises')
    .in('id', workoutIds);
  if (fetchErr) throw fetchErr;

  for (const w of workouts) {
    const changesForWorkout = byWorkout[w.id] || [];
    let exercises = Array.isArray(w.exercises) ? [...w.exercises] : [];
    for (const c of changesForWorkout) {
      const idx = exercises.findIndex((e) => e.exercise_id === c.exercise_id);
      if (idx < 0) {
        console.warn('[adjust] exercise not found in workout', c);
        continue;
      }
      if (c.action === 'remove') {
        exercises.splice(idx, 1);
      } else if (c.action === 'swap_exercise' && c.swap_to_exercise_id) {
        exercises[idx] = {
          ...exercises[idx],
          exercise_id: c.swap_to_exercise_id,
          notes: c.notes || exercises[idx].notes
        };
      } else if (c.new_prescription) {
        const np = c.new_prescription;
        exercises[idx] = {
          ...exercises[idx],
          sets: np.sets ?? exercises[idx].sets,
          reps: np.reps ?? exercises[idx].reps,
          rest_sec: np.rest_sec ?? exercises[idx].rest_sec,
          notes: np.notes ?? exercises[idx].notes
        };
      }
      applied.push(c);
    }

    const { error: updErr } = await supabase
      .from('workouts')
      .update({ exercises })
      .eq('id', w.id);
    if (updErr) {
      console.error('[adjust] failed to update workout', w.id, updErr);
    }
  }

  return applied;
}

/**
 * Apply AI-proposed edits from the conversational editor (/api/ai/edit-plan).
 * Handles: update_exercise, swap_exercise, remove_exercise, add_exercise.
 * Also supports editing suggested_weight_kg on update/add.
 *
 * Unlike applyAdjustments, this also accepts manual edits passed through
 * with the same shape. The manual editor in PlanDetail uses this same path.
 */
export async function applyEdits(edits) {
  const byWorkout = {};
  for (const e of edits) {
    if (!e.workout_id) continue;
    byWorkout[e.workout_id] = byWorkout[e.workout_id] || [];
    byWorkout[e.workout_id].push(e);
  }

  const applied = [];
  const workoutIds = Object.keys(byWorkout);
  if (workoutIds.length === 0) return applied;

  const { data: workouts, error: fetchErr } = await supabase
    .from('workouts')
    .select('id, exercises')
    .in('id', workoutIds);
  if (fetchErr) throw fetchErr;

  for (const w of workouts) {
    const editsForWorkout = byWorkout[w.id] || [];
    let exercises = Array.isArray(w.exercises) ? [...w.exercises] : [];

    for (const edit of editsForWorkout) {
      if (edit.action === 'add_exercise' && edit.new_exercise) {
        const ne = edit.new_exercise;
        const newEntry = {
          exercise_id: ne.exercise_id,
          sets: ne.sets ?? 3,
          reps: ne.reps ?? '10',
          rest_sec: ne.rest_sec ?? 90,
          order: exercises.length + 1
        };
        if (ne.notes) newEntry.notes = ne.notes;
        if (ne.suggested_weight_kg != null) newEntry.suggested_weight_kg = ne.suggested_weight_kg;
        exercises.push(newEntry);
        applied.push(edit);
        continue;
      }

      // Remaining actions reference a specific exercise_id in this workout
      const idx = exercises.findIndex((e) => e.exercise_id === edit.exercise_id);
      if (idx < 0) {
        console.warn('[edit] exercise not found in workout', edit);
        continue;
      }

      if (edit.action === 'remove_exercise') {
        exercises.splice(idx, 1);
      } else if (edit.action === 'swap_exercise' && edit.swap_to_exercise_id) {
        // Preserve everything except the exercise_id and (optionally) the suggested weight
        // since a swapped movement may have a different appropriate weight
        exercises[idx] = {
          ...exercises[idx],
          exercise_id: edit.swap_to_exercise_id
        };
        if (edit.new_prescription) {
          const np = edit.new_prescription;
          if (np.sets != null) exercises[idx].sets = np.sets;
          if (np.reps != null) exercises[idx].reps = np.reps;
          if (np.rest_sec != null) exercises[idx].rest_sec = np.rest_sec;
          if (np.notes != null) exercises[idx].notes = np.notes;
          if (np.suggested_weight_kg != null) exercises[idx].suggested_weight_kg = np.suggested_weight_kg;
        } else {
          // Drop old suggested weight since it no longer applies to the new exercise
          delete exercises[idx].suggested_weight_kg;
        }
      } else if (edit.action === 'update_exercise' && edit.new_prescription) {
        const np = edit.new_prescription;
        const current = exercises[idx];
        exercises[idx] = {
          ...current,
          sets: np.sets ?? current.sets,
          reps: np.reps ?? current.reps,
          rest_sec: np.rest_sec ?? current.rest_sec,
          notes: np.notes ?? current.notes
        };
        // suggested_weight_kg is explicitly handled because we want to allow
        // clearing it (null explicitly means "remove the suggestion")
        if (Object.prototype.hasOwnProperty.call(np, 'suggested_weight_kg')) {
          if (np.suggested_weight_kg == null) {
            delete exercises[idx].suggested_weight_kg;
          } else {
            exercises[idx].suggested_weight_kg = np.suggested_weight_kg;
          }
        }
      }
      applied.push(edit);
    }

    const { error: updErr } = await supabase
      .from('workouts')
      .update({ exercises })
      .eq('id', w.id);
    if (updErr) {
      console.error('[edit] failed to update workout', w.id, updErr);
    }
  }

  return applied;
}
