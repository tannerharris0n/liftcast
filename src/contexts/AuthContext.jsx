import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase.js';

const AuthContext = createContext({
  user: null,
  loading: true,
  error: null,
  configured: false,
  refresh: () => {}
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/me', { credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw Object.assign(new Error(body.message || 'Not authenticated'), {
          code: body.error || 'auth_failed',
          status: res.status
        });
      }
      const data = await res.json();
      // Seed Supabase client with the server-minted session tokens.
      // From this point, every supabase.from(...) call acts as this user
      // and RLS policies apply correctly.
      const setResult = await supabase.auth.setSession({
        access_token: data.supabase.access_token,
        refresh_token: data.supabase.refresh_token
      });
      if (setResult.error) throw setResult.error;

      setUser({
        id: data.user_id,
        email: data.email
      });
    } catch (err) {
      console.error('[auth] /api/me failed', err);
      setError(err);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    refresh();
  }, [refresh]);

  // Refresh the Supabase session proactively well before expiry.
  // Supabase-js handles its own refresh, but if our server-minted
  // session is ever lost we fall back to /api/me via CF Access.
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        // Supabase session expired - get a fresh one from our server
        // (which still has the CF Access cookie).
        refresh();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [refresh]);

  const value = {
    user,
    loading,
    error,
    configured: isSupabaseConfigured,
    refresh
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
