import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  writeSessionState,
  readSessionState,
  subscribeSessionState,
  clearSessionState,
  EMPTY_SESSION_STATE
} from '../lib/session.js';

export default function Controller() {
  const { user } = useAuth();
  const [state, setState] = useState(EMPTY_SESSION_STATE);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [lastError, setLastError] = useState(null);

  // Hydrate and subscribe to realtime updates
  useEffect(() => {
    if (!user) return;
    let unsub = null;

    (async () => {
      const existing = await readSessionState(user.id);
      if (existing) setState(existing);
      unsub = subscribeSessionState(user.id, (newState) => {
        if (newState) setState(newState);
        setConnected(true);
      });
      setConnected(true);
    })();

    return () => {
      if (unsub) unsub();
    };
  }, [user]);

  async function handleTestCast() {
    setBusy(true);
    setLastError(null);
    try {
      await writeSessionState(user.id, {
        ...EMPTY_SESSION_STATE,
        mode: 'test',
        message: message || 'Hello from the controller!',
      });
    } catch (err) {
      setLastError(err.message || 'Cast failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleClear() {
    setBusy(true);
    setLastError(null);
    try {
      await clearSessionState(user.id);
    } catch (err) {
      setLastError(err.message || 'Clear failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-2xl mx-auto">
        <header className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-text-muted hover:text-text">&larr;</Link>
            <div>
              <div className="text-xs text-text-muted uppercase tracking-wider">Controller</div>
              <h1 className="text-2xl font-bold tracking-tight">Cast test</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-ok' : 'bg-text-dim'}`} />
            <span className="text-text-muted">
              {connected ? 'realtime connected' : 'connecting...'}
            </span>
          </div>
        </header>

        <div className="card p-6 mb-4">
          <h2 className="text-lg font-semibold mb-4">Push a message to the display</h2>
          <p className="text-text-muted text-sm mb-4">
            This writes to your <code className="text-accent bg-bg-raised px-1 rounded">active_sessions</code> row.
            Any tab open to <code className="text-accent bg-bg-raised px-1 rounded">/cast</code> updates instantly.
          </p>

          <div className="space-y-3">
            <div>
              <label className="label" htmlFor="message">Message</label>
              <input
                id="message"
                className="input"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Hello from the controller!"
              />
            </div>

            <div className="flex gap-2">
              <button onClick={handleTestCast} disabled={busy} className="btn-primary flex-1">
                {busy ? 'Casting...' : 'Cast to display'}
              </button>
              <button onClick={handleClear} disabled={busy} className="btn-secondary">
                Clear
              </button>
            </div>

            {lastError && (
              <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">
                {lastError}
              </div>
            )}
          </div>
        </div>

        <div className="card p-6">
          <h2 className="text-lg font-semibold mb-4">Current session state</h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-text-muted">Mode</span>
              <span className="font-medium">{state.mode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Message</span>
              <span className="font-medium">{state.message || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-muted">Updated</span>
              <span className="font-medium tabular">
                {state.updatedAt
                  ? new Date(state.updatedAt).toLocaleTimeString()
                  : '—'}
              </span>
            </div>
          </div>

          <details className="mt-4">
            <summary className="text-xs text-text-muted cursor-pointer hover:text-text">
              Raw JSON
            </summary>
            <pre className="mt-2 bg-bg text-xs p-3 rounded-lg overflow-x-auto border border-border-subtle">
              {JSON.stringify(state, null, 2)}
            </pre>
          </details>
        </div>

        <div className="mt-6 text-sm text-text-muted">
          Open <Link to="/cast" className="text-accent hover:underline">/cast</Link>{' '}
          in another tab (or on the garage monitor) to see this sync live.
        </div>
      </div>
    </div>
  );
}
