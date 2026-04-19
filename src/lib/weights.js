import { supabase } from './supabase.js';

export async function logWeight(userId, weightKg, note = null) {
  const { data, error } = await supabase
    .from('body_weights')
    .insert({
      user_id: userId,
      weight_kg: Number(weightKg),
      note: note || null
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listWeights(userId, { limit = 180 } = {}) {
  const { data, error } = await supabase
    .from('body_weights')
    .select('*')
    .eq('user_id', userId)
    .order('logged_at', { ascending: true })
    .limit(limit);
  if (error) throw error;
  return data || [];
}

export async function latestWeight(userId) {
  const { data, error } = await supabase
    .from('body_weights')
    .select('*')
    .eq('user_id', userId)
    .order('logged_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    console.warn('[weights] latestWeight failed', error);
    return null;
  }
  return data;
}

export async function deleteWeight(id) {
  const { error } = await supabase.from('body_weights').delete().eq('id', id);
  if (error) throw error;
}
