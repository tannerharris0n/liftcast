import { useEffect, useState, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  readSessionState,
  subscribeSessionState,
  EMPTY_SESSION_STATE
} from '../lib/session.js';
import { findUserBySlug } from '../lib/data.js';
import { RestTimerFullscreen } from '../components/RestTimer.jsx';
import AudioSettings from '../components/AudioSettings.jsx';
import { unlockAudio } from '../lib/audio.js';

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
      } catch (err) {
        console.warn('[display] wake lock failed', err);
      }
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible' && !released) acquire();
    }
    acquire();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (wakeRef.current) wakeRef.current.release().catch(() => {});
    };
  }, []);
}

// ---------------------------------------------------------------------------
// Idle: ambient clock + "waiting for workout" message
// ---------------------------------------------------------------------------
function IdleView({ now }) {
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  const date = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-8">Ready</div>
      <div className="text-mega font-bold tabular tracking-tighter leading-none">{time}</div>
      <div className="text-text-muted text-2xl mt-6">{date}</div>
      <div className="mt-16 card px-8 py-6 max-w-lg">
        <div className="text-text-muted text-sm mb-2">Waiting for a workout</div>
        <div className="text-text">
          Start one from your phone to push it here.
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Test cast
// ---------------------------------------------------------------------------
function TestCastView({ state, now }) {
  const ageSec = state.updatedAt ? Math.floor((now - state.updatedAt) / 1000) : 0;
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-accent text-sm uppercase tracking-[0.3em] mb-8">Cast received</div>
      <div className="text-display font-bold leading-tight max-w-5xl">
        {state.test?.message || state.message || '—'}
      </div>
      <div className="mt-12 text-text-muted tabular">{ageSec}s ago</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Workout: main display during an active workout
// ---------------------------------------------------------------------------
function WorkoutView({ state }) {
  const w = state.workout;
  if (!w) return null;
  const currentEx = w.exercises?.[w.currentExerciseIdx];
  const nextEx = w.exercises?.[w.currentExerciseIdx + 1];
  if (!currentEx) return <WorkoutDoneView workout={w} />;

  const totalSetsInWorkout = (w.exercises || []).reduce((s, e) => s + (e.sets || 1), 0);
  const completedTotal = (w.completedSets || []).length;
  const workoutPct = totalSetsInWorkout > 0 ? (completedTotal / totalSetsInWorkout) * 100 : 0;
  const elapsedMin = Math.floor((Date.now() - (w.startedAt || Date.now())) / 60000);

  return (
    <div className="min-h-screen p-10 flex flex-col">
      {/* top bar: workout name, progress */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-1">{w.name}</div>
          <div className="text-text-dim text-xs tabular">
            Exercise {w.currentExerciseIdx + 1} of {w.exercises.length}
            {' · '}
            {elapsedMin} min elapsed
          </div>
        </div>
        <div className="text-right">
          <div className="text-4xl font-bold tabular">{completedTotal}<span className="text-text-muted text-2xl">/{totalSetsInWorkout}</span></div>
          <div className="text-text-muted text-xs uppercase tracking-wider">Sets</div>
        </div>
      </div>

      {/* progress strip */}
      <div className="w-full h-1 bg-bg-alt rounded-full overflow-hidden mb-10">
        <div className="h-full bg-accent transition-all duration-500" style={{ width: workoutPct + '%' }} />
      </div>

      {/* center: exercise + big set/reps */}
      <div className="flex-1 grid grid-cols-5 gap-8 items-center">
        {/* left: exercise name, muscle, cues */}
        <div className="col-span-3">
          <div className="text-accent text-sm uppercase tracking-[0.3em] mb-4">Current</div>
          <h1 className="font-bold leading-[0.95] mb-4" style={{ fontSize: 'clamp(3rem, 6vw, 5.5rem)' }}>
            {currentEx.name}
          </h1>
          <div className="text-text-muted text-lg mb-6">
            {currentEx.primary_muscle && <span className="capitalize">{currentEx.primary_muscle}</span>}
            {currentEx.equipment && currentEx.equipment.length > 0 && (
              <span> · {currentEx.equipment.join(' + ')}</span>
            )}
          </div>
          {currentEx.cues && currentEx.cues.length > 0 && (
            <div>
              <div className="text-text-muted text-xs uppercase tracking-wider mb-3">Cues</div>
              <ul className="space-y-2">
                {currentEx.cues.slice(0, 4).map((cue, i) => (
                  <li key={i} className="flex gap-3 text-xl">
                    <span className="text-accent shrink-0">·</span>
                    <span>{cue}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* right: huge set/reps tile */}
        <div className="col-span-2 flex flex-col gap-4">
          <div className="card p-8 text-center border-accent/40">
            <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-2">Set</div>
            <div className="font-bold tabular leading-none" style={{ fontSize: 'clamp(5rem, 11vw, 10rem)' }}>
              {w.currentSetNumber}
              <span className="text-text-muted" style={{ fontSize: 'clamp(2rem, 4vw, 4rem)' }}>/{currentEx.sets || 1}</span>
            </div>
          </div>
          <div className="card p-6 text-center">
            <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-1">Reps</div>
            <div className="font-bold tabular leading-none" style={{ fontSize: 'clamp(3rem, 6vw, 5rem)' }}>
              {currentEx.reps || '—'}
            </div>
          </div>
          <div className="card p-4 text-center">
            <div className="text-text-muted text-xs uppercase tracking-wider mb-1">Rest</div>
            <div className="font-semibold tabular text-2xl">{currentEx.rest_sec || 90}s</div>
          </div>
        </div>
      </div>

      {/* bottom: up-next preview */}
      {nextEx && (
        <div className="mt-10 flex items-center gap-6 border-t border-border-subtle pt-6">
          <div className="text-text-muted text-xs uppercase tracking-[0.3em]">Up next</div>
          <div className="flex-1 flex items-center gap-4">
            <div className="text-2xl font-semibold">{nextEx.name}</div>
            <div className="text-text-muted tabular">{nextEx.sets}×{nextEx.reps}</div>
          </div>
        </div>
      )}
    </div>
  );
}

function WorkoutDoneView({ workout }) {
  const sets = workout.completedSets || [];
  const volume = sets.reduce((s, x) => s + (x.weightKg || 0) * (x.actualReps || 0), 0);
  const duration = workout.finishedAt
    ? Math.floor((workout.finishedAt - workout.startedAt) / 60000)
    : 0;
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-ok text-sm uppercase tracking-[0.3em] mb-6">Workout complete</div>
      <h1 className="font-bold mb-12" style={{ fontSize: 'clamp(4rem, 8vw, 7rem)' }}>
        {workout.name}
      </h1>
      <div className="grid grid-cols-3 gap-12">
        <div>
          <div className="text-7xl font-bold tabular">{sets.length}</div>
          <div className="text-text-muted text-sm uppercase tracking-wider mt-2">Sets</div>
        </div>
        <div>
          <div className="text-7xl font-bold tabular">{duration}</div>
          <div className="text-text-muted text-sm uppercase tracking-wider mt-2">Minutes</div>
        </div>
        <div>
          <div className="text-7xl font-bold tabular">{Math.round(volume)}</div>
          <div className="text-text-muted text-sm uppercase tracking-wider mt-2">Volume kg</div>
        </div>
      </div>
    </div>
  );
}

function UnknownModeView({ state }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className="text-text-muted text-sm uppercase tracking-[0.3em] mb-4">Unknown mode</div>
      <div className="text-2xl font-semibold mb-6">{state.mode}</div>
      <pre className="text-xs text-text-muted bg-bg-alt p-4 rounded-lg max-w-xl overflow-x-auto text-left">
        {JSON.stringify(state, null, 2)}
      </pre>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Display component
// ---------------------------------------------------------------------------
export default function Display() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const userSlug = searchParams.get('user');
  const [state, setState] = useState(EMPTY_SESSION_STATE);
  const [connected, setConnected] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [targetUser, setTargetUser] = useState(null);
  const [slugError, setSlugError] = useState(null);
  const now = useNow(1000);
  useWakeLock();

  // Resolve the target user - either from ?user=<slug> or the signed-in user
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (userSlug) {
        const profile = await findUserBySlug(userSlug);
        if (cancelled) return;
        if (profile) {
          setTargetUser({ id: profile.id, display_name: profile.display_name, slug: profile.display_name_slug });
          setSlugError(null);
        } else {
          setSlugError('No user found with slug "' + userSlug + '"');
          setTargetUser(user ? { id: user.id, display_name: null, slug: null } : null);
        }
      } else if (user) {
        setTargetUser({ id: user.id, display_name: null, slug: null });
      }
    })();
    return () => { cancelled = true; };
  }, [userSlug, user]);

  useEffect(() => {
    if (!targetUser) return;
    let unsub = null;
    (async () => {
      const existing = await readSessionState(targetUser.id);
      if (existing) setState(existing);
      unsub = subscribeSessionState(targetUser.id, (newState) => {
        if (newState) setState(newState);
        setConnected(true);
      });
      setConnected(true);
    })();
    return () => { if (unsub) unsub(); };
  }, [targetUser]);

  useEffect(() => {
    if (!showControls) return;
    const id = setTimeout(() => setShowControls(false), 5000);
    return () => clearTimeout(id);
  }, [showControls]);

  const mode = state.mode || 'idle';
  const isResting = state.restTimer && state.mode === 'workout';
  const nextExName = isResting
    ? (state.workout?.exercises?.[state.workout.currentExerciseIdx]?.name || null)
    : null;

  // Rest takes over the whole screen during a workout
  let content;
  if (isResting) {
    content = <RestTimerFullscreen restTimer={state.restTimer} nextExerciseName={nextExName} />;
  } else if (mode === 'workout') {
    content = <WorkoutView state={state} />;
  } else if (mode === 'test') {
    content = <TestCastView state={state} now={now} />;
  } else if (mode === 'idle') {
    content = <IdleView now={now} />;
  } else {
    content = <UnknownModeView state={state} />;
  }

  return (
    <div
      className="min-h-screen bg-bg relative"
      onMouseMove={() => setShowControls(true)}
      onClick={() => { setShowControls(true); unlockAudio(); }}
    >
      {content}

      <div className={`fixed top-4 right-4 transition-opacity duration-300 ${showControls ? 'opacity-100' : 'opacity-0'}`}>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 text-xs bg-bg-alt/80 backdrop-blur border border-border-subtle rounded-full px-3 py-1.5">
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-ok' : 'bg-text-dim'}`} />
            <span className="text-text-muted">{connected ? 'live' : 'connecting'}</span>
            {targetUser?.display_name && (
              <>
                <span className="text-text-dim">·</span>
                <span className="text-accent">{targetUser.display_name}</span>
              </>
            )}
            <span className="text-text-dim">·</span>
            <Link to="/" className="text-text-muted hover:text-text">menu</Link>
            <span className="text-text-dim">·</span>
            <a href="/cdn-cgi/access/logout" className="text-text-muted hover:text-text">sign out</a>
          </div>
          <div className="bg-bg-alt/80 backdrop-blur border border-border-subtle rounded-lg">
            <AudioSettings />
          </div>
        </div>
        {slugError && (
          <div className="mt-2 bg-danger/20 border border-danger/40 text-danger text-xs px-3 py-1.5 rounded-full">
            {slugError} - falling back to signed-in user
          </div>
        )}
      </div>
    </div>
  );
}
