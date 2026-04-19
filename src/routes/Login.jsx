import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';

export default function Login() {
  const { user, signInWithPassword, signInWithMagicLink, signUpWithPassword } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState('magic'); // 'magic' | 'password' | 'signup'
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  const from = location.state?.from?.pathname || '/';

  if (user) {
    navigate(from, { replace: true });
    return null;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === 'magic') {
        const { error } = await signInWithMagicLink(email);
        if (error) throw error;
        setMessage('Check your inbox for the sign-in link.');
      } else if (mode === 'password') {
        const { error } = await signInWithPassword(email, password);
        if (error) throw error;
      } else {
        const { error } = await signUpWithPassword(email, password);
        if (error) throw error;
        setMessage('Account created. Check your inbox to confirm your email.');
      }
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2 mb-3">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-bg font-bold">
              L
            </div>
            <span className="text-xl font-bold tracking-tight">LiftCast</span>
          </div>
          <p className="text-text-muted text-sm">Sign in to continue</p>
        </div>

        <form onSubmit={handleSubmit} className="card p-6 space-y-4">
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          {mode !== 'magic' && (
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={8}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'At least 8 characters' : ''}
              />
            </div>
          )}

          {error && (
            <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-lg bg-ok/10 border border-ok/30 px-3 py-2 text-sm text-ok">
              {message}
            </div>
          )}

          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy
              ? 'Working...'
              : mode === 'magic'
              ? 'Send magic link'
              : mode === 'signup'
              ? 'Create account'
              : 'Sign in'}
          </button>

          <div className="flex items-center justify-between text-sm pt-2 border-t border-border-subtle">
            <button
              type="button"
              className="text-text-muted hover:text-text"
              onClick={() =>
                setMode(mode === 'magic' ? 'password' : 'magic')
              }
            >
              {mode === 'magic' ? 'Use password' : 'Use magic link'}
            </button>
            <button
              type="button"
              className="text-text-muted hover:text-text"
              onClick={() => setMode(mode === 'signup' ? 'magic' : 'signup')}
            >
              {mode === 'signup' ? 'Have an account?' : 'Create account'}
            </button>
          </div>
        </form>

        <p className="text-center text-text-dim text-xs mt-6">
          v{import.meta.env.PACKAGE_VERSION || '1.0.0'}
        </p>
      </div>
    </div>
  );
}
