import { supabase } from './supabase.js';

// ---------------------------------------------------------------------------
// Shape of the active_sessions.state JSONB blob.
// The controller mutates this; the display subscribes and renders.
// ---------------------------------------------------------------------------
export const EMPTY_SESSION_STATE = {
  mode: 'idle', // 'idle' | 'test' | 'workout'
  test: null,   // { message } when mode === 'test'
  workout: null, // see castWorkout()
  restTimer: null, // { startedAt (ms), durationSec } or null
  updatedAt: null
};

export async function writeSessionState(userId, state) {
  const payload = {
    user_id: userId,
    state: { ...state, updatedAt: Date.now() },
    updated_at: new Date().toISOString()
  };
  const { data, error } = await supabase
    .from('active_sessions')
    .upsert(payload, { onConflict: 'user_id' })
    .select()
    .single();
  if (error) {
    console.error('[session] writeSessionState failed', error);
    throw error;
  }
  return data.state;
}

export async function readSessionState(userId) {
  const { data, error } = await supabase
    .from('active_sessions')
    .select('state, updated_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error('[session] readSessionState failed', error);
    return null;
  }
  return data?.state || null;
}

export function subscribeSessionState(userId, onChange) {
  const channel = supabase
    .channel('active_session:' + userId)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'active_sessions',
        filter: 'user_id=eq.' + userId
      },
      (payload) => {
        const state = payload.new?.state || null;
        onChange(state, payload.eventType);
      }
    )
    .subscribe();
  return () => supabase.removeChannel(channel);
}

export async function clearSessionState(userId) {
  return writeSessionState(userId, { ...EMPTY_SESSION_STATE });
}

// ---------------------------------------------------------------------------
// Workout state helpers (v1.1)
// ---------------------------------------------------------------------------

/**
 * Begin a workout - sets state.mode to 'workout' with the first exercise
 * active. `workoutInstance` is the expanded workout with exercises hydrated
 * from the exercise library.
 */
export async function castWorkout(userId, workoutInstance) {
  const state = {
    ...EMPTY_SESSION_STATE,
    mode: 'workout',
    workout: {
      id: workoutInstance.id || null,
      plan_id: workoutInstance.plan_id || null,
      name: workoutInstance.name,
      week: workoutInstance.week || null,
      day: workoutInstance.day || null,
      exercises: workoutInstance.exercises, // already hydrated
      currentExerciseIdx: 0,
      currentSetNumber: 1,
      completedSets: [],
      startedAt: Date.now()
    }
  };
  return writeSessionState(userId, state);
}

/**
 * Log a completed set. Pass the full current state plus the set info.
 * Advances currentSetNumber; if we've done all sets on this exercise,
 * advances to the next exercise (or marks workout as done if last).
 */
export async function logSet(userId, state, { actualReps, weightKg, rpe }) {
  if (!state?.workout) return state;
  const w = state.workout;
  const exercise = w.exercises[w.currentExerciseIdx];
  if (!exercise) return state;

  const newSet = {
    exerciseIdx: w.currentExerciseIdx,
    exercise_id: exercise.exercise_id || exercise.id,
    setNumber: w.currentSetNumber,
    targetReps: exercise.reps,
    actualReps: Number(actualReps) || 0,
    weightKg: Number(weightKg) || 0,
    rpe: rpe || null,
    timestamp: Date.now()
  };

  const nextSet = w.currentSetNumber + 1;
  const allSetsDone = nextSet > (exercise.sets || 1);
  const nextExerciseIdx = allSetsDone ? w.currentExerciseIdx + 1 : w.currentExerciseIdx;
  const workoutDone = allSetsDone && nextExerciseIdx >= w.exercises.length;

  const newState = {
    ...state,
    workout: {
      ...w,
      completedSets: [...w.completedSets, newSet],
      currentExerciseIdx: nextExerciseIdx,
      currentSetNumber: allSetsDone ? 1 : nextSet,
      finishedAt: workoutDone ? Date.now() : undefined
    },
    restTimer: workoutDone ? null : {
      startedAt: Date.now(),
      durationSec: exercise.rest_sec || 90
    }
  };
  return writeSessionState(userId, newState);
}

/** Manually jump to a specific exercise (e.g. skip or swap). */
export async function jumpToExercise(userId, state, idx) {
  if (!state?.workout) return state;
  return writeSessionState(userId, {
    ...state,
    workout: {
      ...state.workout,
      currentExerciseIdx: idx,
      currentSetNumber: 1
    },
    restTimer: null
  });
}

/** Start / stop rest timer manually. */
export async function startRestTimer(userId, state, durationSec) {
  return writeSessionState(userId, {
    ...state,
    restTimer: { startedAt: Date.now(), durationSec: Number(durationSec) || 90 }
  });
}
export async function stopRestTimer(userId, state) {
  return writeSessionState(userId, { ...state, restTimer: null });
}

/** End workout and return to idle. Returns the finished workout snapshot so
 *  the caller can persist it to the sessions table. */
export async function finishWorkout(userId, state) {
  const snapshot = state?.workout || null;
  await clearSessionState(userId);
  return snapshot;
}
