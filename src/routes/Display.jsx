import { useEffect, useState, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  readSessionState,
  subscribeSessionState,
  EMPTY_SESSION_STATE
} from '../lib/session.js';

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function useWakeLock() {
  const wakeRef = useRef(null);

  useEffect(() => {
    let released = false;

    async function acquire() {
      if (!('wakeLock' in navigator)) return;
      try {
        wakeRef.current = await navigator.wakeLock.request('screen');
        console.log('[display] wake lock acquired');
      } catch (err) {
        console.warn('[display] wake lock failed', err);
      }
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible' && !released) {
        acquire();
      }
    }

    acquire();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      released = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeRef.current) {
        wakeRef.current.release().catch(() => {});
      }
    };
  }, []);
}

function IdleView({ now }) {
  const time = now.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
  const date = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-8">
        Ready
      </div>
      <div className="text-mega font-bold tabular tracking-tighter leading-none">
        {time}
      </div>
      <div className="text-text-muted text-2xl mt-6">{date}</div>

      <div className="mt-16 card px-8 py-6 max-w-lg">
        <div className="text-text-muted text-sm mb-2">Waiting for a workout</div>
        <div className="text-text">
          Open LiftCast on your phone and tap <span className="text-accent font-semibold">Cast to display</span> to push a session here.
        </div>
      </div>
    </div>
  );
}

function TestCastView({ state, now }) {
  const ageSec = state.updatedAt ? Math.floor((now - state.updatedAt) / 1000) : 0;
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-accent text-sm uppercase tracking-[0.3em] mb-8">
        Cast received
      </div>
      <div className="text-display font-bold leading-tight max-w-5xl">
        {state.message || '—'}
      </div>
      <div className="mt-12 text-text-muted tabular">
        {ageSec}s ago
      </div>
    </div>
  );
}

function UnknownModeView({ state }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-4">
        Unknown mode
      </div>
      <div className="text-2xl font-semibold mb-6">{state.mode}</div>
      <pre className="text-xs text-text-muted bg-bg-alt p-4 rounded-lg max-w-xl overflow-x-auto text-left">
        {JSON.stringify(state, null, 2)}
      </pre>
    </div>
  );
}

export default function Display() {
  const { user, signOut } = useAuth();
  const [state, setState] = useState(EMPTY_SESSION_STATE);
  const [connected, setConnected] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const now = useNow(1000);
  useWakeLock();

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

  // Auto-hide controls after inactivity
  useEffect(() => {
    if (!showControls) return;
    const id = setTimeout(() => setShowControls(false), 5000);
    return () => clearTimeout(id);
  }, [showControls]);

  const mode = state.mode || 'idle';

  return (
    <div
      className="min-h-screen bg-bg relative"
      onMouseMove={() => setShowControls(true)}
      onClick={() => setShowControls(true)}
    >
      {mode === 'idle' && <IdleView now={now} />}
      {mode === 'test' && <TestCastView state={state} now={now} />}
      {mode !== 'idle' && mode !== 'test' && <UnknownModeView state={state} />}

      {/* Top-right status pill */}
      <div
        className={`fixed top-4 right-4 transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="flex items-center gap-2 text-xs bg-bg-alt/80 backdrop-blur border border-border-subtle rounded-full px-3 py-1.5">
          <span className={`w-2 h-2 rounded-full ${connected ? 'bg-ok' : 'bg-text-dim'}`} />
          <span className="text-text-muted">
            {connected ? 'live' : 'connecting'}
          </span>
          <span className="text-text-dim">·</span>
          <Link to="/" className="text-text-muted hover:text-text">
            menu
          </Link>
          <span className="text-text-dim">·</span>
          <button onClick={signOut} className="text-text-muted hover:text-text">
            sign out
          </button>
        </div>
      </div>
    </div>
  );
}
