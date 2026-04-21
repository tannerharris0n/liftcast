import { supabase } from './supabase.js';

async function authedFetch(path, options = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) headers.Authorization = 'Bearer ' + token;

  const res = await fetch(path, { ...options, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.message || body?.error || ('HTTP ' + res.status);
    const err = new Error(msg);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export async function generatePlan(params) {
  return authedFetch('/api/ai/generate-plan', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function adaptPlan(params) {
  return authedFetch('/api/ai/adapt-plan', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function editPlan(params) {
  return authedFetch('/api/ai/edit-plan', {
    method: 'POST',
    body: JSON.stringify(params)
  });
}

export async function apiHealth() {
  const res = await fetch('/api/health');
  return res.json();
}
