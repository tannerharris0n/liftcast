import { supabase } from './supabase.js';

/**
 * Default shape for an active session. The display renders this object;
 * the controller updates it. mode drives which UI the display shows.
 */
export const EMPTY_SESSION_STATE = {
  mode: 'idle', // 'idle' | 'test' | 'workout' | 'rest'
  message: null,
  currentExercise: null,
  currentSet: null,
  restTimer: null,
  workout: null,
  updatedAt: null
};

/**
 * Write the full session state for the current user. The display subscribes
 * to this row and re-renders whenever it changes.
 */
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
  return data;
}

/**
 * Read the current session state once.
 */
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

/**
 * Subscribe to realtime changes on the active_sessions row for this user.
 * Returns an unsubscribe function.
 */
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
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        console.log('[session] realtime subscribed for user', userId);
      }
    });

  return () => {
    supabase.removeChannel(channel);
  };
}

/**
 * Clear the current session (set mode back to idle).
 */
export async function clearSessionState(userId) {
  return writeSessionState(userId, { ...EMPTY_SESSION_STATE });
}
