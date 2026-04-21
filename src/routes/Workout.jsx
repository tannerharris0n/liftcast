import { useEffect, useState, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { getWorkout, hydrateWorkout, saveSession } from '../lib/data.js';
import { getLastPerformance } from '../lib/history.js';
import {
  readSessionState,
  subscribeSessionState,
  castWorkout,
  logSet,
  jumpToExercise,
  startRestTimer,
  stopRestTimer,
  finishWorkout,
  EMPTY_SESSION_STATE
} from '../lib/session.js';
import { RestTimerChip } from '../components/RestTimer.jsx';
import AudioSettings from '../components/AudioSettings.jsx';
import UnitToggle from '../components/UnitToggle.jsx';
import { unlockAudio } from '../lib/audio.js';
import { getWeightUnit, displayToKg, kgToDisplay, formatWeight } from '../lib/units.js';

export default function Workout() {
  const { workoutId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [state, setState] = useState(EMPTY_SESSION_STATE);
  const [connected, setConnected] = useState(false);
  const [hydratedWorkout, setHydratedWorkout] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [repInput, setRepInput] = useState('');
  const [weightInput, setWeightInput] = useState('');
  const [unit, setUnit] = useState(() => getWeightUnit());
  const [lastPerf, setLastPerf] = useState(null);
  const [lastPerfLoading, setLastPerfLoading] = useState(false);

  // Sync unit setting live when toggled anywhere in the app
  useEffect(() => {
    const handler = () => setUnit(getWeightUnit());
    window.addEventListener('liftcast:unitchange', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('liftcast:unitchange', handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  // Prime the audio context so rest-timer cues can play later without
  // needing a fresh user gesture. Landing on this page via navigation
  // from Home/Plans counts as a gesture.
  useEffect(() => {
    unlockAudio();
  }, []);

  // Subscribe to active_sessions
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
    return () => { if (unsub) unsub(); };
  }, [user]);

  // Load and (if needed) cast the requested workout
  useEffect(() => {
    if (!user || !workoutId) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const w = await getWorkout(workoutId);
        if (!w) throw new Error('Workout not found');
        const hydrated = await hydrateWorkout(w);
        if (cancelled) return;
        setHydratedWorkout(hydrated);

        // If nothing active or different workout, cast this one
        const existing = await readSessionState(user.id);
        if (!existing || existing.mode !== 'workout' || existing.workout?.id !== w.id) {
          await castWorkout(user.id, hydrated);
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, workoutId]);

  const workout = state.workout;
  const currentEx = useMemo(() => {
    if (!workout) return null;
    return workout.exercises?.[workout.currentExerciseIdx] || null;
  }, [workout]);
  const isDone = !!workout?.finishedAt;
  const nextEx = workout?.exercises?.[workout.currentExerciseIdx + 1] || null;

  // Reset inputs when exercise/set changes
  useEffect(() => {
    setRepInput('');
  }, [workout?.currentExerciseIdx, workout?.currentSetNumber]);

  // Look up last-time performance whenever we move to a new exercise.
  // Prefill priority: (1) previous session weight if any, (2) AI-suggested
  // starting weight on the plan entry, (3) empty.
  useEffect(() => {
    if (!user || !currentEx) { setLastPerf(null); return; }
    let cancelled = false;
    setLastPerfLoading(true);
    getLastPerformance(user.id, currentEx.exercise_id)
      .then((perf) => {
        if (cancelled) return;
        setLastPerf(perf);
        if (weightInput !== '') return; // user has already typed something, don't stomp
        // Priority 1: heaviest weight from last session
        if (perf && perf.sets.length > 0) {
          const maxWeightKg = Math.max(...perf.sets.map((s) => Number(s.weightKg) || 0));
          if (maxWeightKg > 0) {
            const displayVal = kgToDisplay(maxWeightKg, unit);
            const rounded = unit === 'lb' ? Math.round(displayVal) : Math.round(displayVal * 2) / 2;
            setWeightInput(String(rounded));
            return;
          }
        }
        // Priority 2: AI-suggested starting weight from the plan (first-time only)
        const suggestedKg = currentEx && currentEx.suggested_weight_kg != null
          ? Number(currentEx.suggested_weight_kg)
          : null;
        if (suggestedKg && suggestedKg > 0) {
          const displayVal = kgToDisplay(suggestedKg, unit);
          const rounded = unit === 'lb' ? Math.round(displayVal) : Math.round(displayVal * 2) / 2;
          setWeightInput(String(rounded));
        }
      })
      .finally(() => { if (!cancelled) setLastPerfLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, workout?.currentExerciseIdx, currentEx?.exercise_id, unit]);

  async function handleLogSet() {
    if (!currentEx) return;
    setBusy(true);
    setError(null);
    try {
      // Convert display value back to kg for storage
      const weightKg = displayToKg(weightInput, unit) || 0;
      await logSet(user.id, state, {
        actualReps: Number(repInput) || 0,
        weightKg: weightKg
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSkipExercise() {
    if (!workout || !currentEx) return;
    if (!confirm('Skip ' + currentEx.name + ' and move on?')) return;
    await jumpToExercise(user.id, state, workout.currentExerciseIdx + 1);
  }

  async function handleFinish() {
    setBusy(true);
    try {
      const snapshot = await finishWorkout(user.id, state);
      if (snapshot) {
        try {
          await saveSession(user.id, snapshot);
        } catch (err) {
          console.error('saveSession failed', err);
        }
      }
      navigate('/');
    } finally {
      setBusy(false);
    }
  }

  /** Leave without saving anything. Confirm if mid-workout. */
  async function handleExit() {
    const hasProgress = state && (state.mode === 'workout' || state.mode === 'rest') &&
      (state.currentExerciseIdx > 0 || (state.loggedSets && state.loggedSets.length > 0));
    if (hasProgress) {
      const ok = confirm('Exit workout without saving progress?');
      if (!ok) return;
    }
    navigate('/');
  }

  async function handleRestart() {
    if (!hydratedWorkout) return;
    await castWorkout(user.id, hydratedWorkout);
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-text-muted">Loading...</div>;
  }

  if (error && !workout) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-6 max-w-md">
          <h2 className="text-lg font-semibold mb-2">Couldn't load workout</h2>
          <p className="text-text-muted mb-4">{error}</p>
          <Link to="/" className="btn-secondary">Back home</Link>
        </div>
      </div>
    );
  }

  if (!workout) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-6 max-w-md text-center">
          <h2 className="text-lg font-semibold mb-2">No active workout</h2>
          <p className="text-text-muted mb-4 text-sm">Pick one from your plan to get started.</p>
          <Link to="/" className="btn-primary">Back home</Link>
        </div>
      </div>
    );
  }

  if (isDone) {
    const sets = workout.completedSets || [];
    const duration = workout.finishedAt
      ? Math.floor((workout.finishedAt - workout.startedAt) / 1000 / 60)
      : 0;
    const volumeKg = sets.reduce((s, x) => s + (x.weightKg || 0) * (x.actualReps || 0), 0);
    const volumeDisplay = kgToDisplay(volumeKg, unit);
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="card p-8 max-w-md w-full text-center">
          <div className="text-ok text-sm uppercase tracking-wider mb-2">Workout complete</div>
          <h1 className="text-3xl font-bold mb-6">{workout.name}</h1>
          <div className="grid grid-cols-3 gap-4 mb-8">
            <div>
              <div className="text-3xl font-bold tabular">{sets.length}</div>
              <div className="text-text-muted text-xs uppercase tracking-wider">Sets</div>
            </div>
            <div>
              <div className="text-3xl font-bold tabular">{duration}</div>
              <div className="text-text-muted text-xs uppercase tracking-wider">Min</div>
            </div>
            <div>
              <div className="text-3xl font-bold tabular">{Math.round(volumeDisplay)}</div>
              <div className="text-text-muted text-xs uppercase tracking-wider">Volume {unit}</div>
            </div>
          </div>
          <div className="space-y-2">
            <button onClick={handleFinish} disabled={busy} className="btn-primary w-full">
              {busy ? 'Saving...' : 'Save session and exit'}
            </button>
            <button onClick={handleRestart} className="btn-secondary w-full">Restart workout</button>
          </div>
        </div>
      </div>
    );
  }

  const completedInExercise = (workout.completedSets || []).filter((s) => s.exerciseIdx === workout.currentExerciseIdx).length;
  const totalSetsInWorkout = (workout.exercises || []).reduce((s, e) => s + (e.sets || 1), 0);
  const completedTotal = (workout.completedSets || []).length;

  return (
    <div className="min-h-screen p-4 sm:p-6">
      <div className="max-w-xl mx-auto">
        <header className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={handleExit}
              className="px-3 py-1.5 rounded-lg text-sm border border-border text-text-muted hover:text-text hover:bg-bg-raised transition-colors"
              title="Exit workout"
            >
              &larr; Exit
            </button>
            <div className="min-w-0">
              <div className="text-xs text-text-muted uppercase tracking-wider">Workout</div>
              <div className="font-semibold truncate">{workout.name}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <span className={`w-2 h-2 rounded-full ${connected ? 'bg-ok' : 'bg-text-dim'}`} />
              <span>{completedTotal}/{totalSetsInWorkout} sets</span>
            </div>
            <UnitToggle />
            <AudioSettings />
          </div>
        </header>

        {state.restTimer && (
          <div className="mb-4">
            <RestTimerChip restTimer={state.restTimer} onStop={() => stopRestTimer(user.id, state)} />
          </div>
        )}

        <div className="card p-5 mb-4">
          <div className="flex items-start justify-between mb-3">
            <div className="min-w-0">
              <div className="text-xs text-text-muted uppercase tracking-wider mb-1">
                Exercise {workout.currentExerciseIdx + 1} of {workout.exercises.length}
              </div>
              <h1 className="text-2xl font-bold leading-tight">{currentEx?.name}</h1>
              <div className="text-text-muted text-sm mt-1">
                {currentEx?.primary_muscle && <span className="capitalize">{currentEx.primary_muscle}</span>}
                {currentEx?.equipment && <span> · {currentEx.equipment.join(', ')}</span>}
              </div>
            </div>
            <button onClick={handleSkipExercise} className="btn-ghost text-sm py-1.5">Skip</button>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-4 text-center">
            <div className="bg-bg-raised rounded-lg py-2">
              <div className="text-xs text-text-muted uppercase">Set</div>
              <div className="text-xl font-bold tabular">{workout.currentSetNumber}/{currentEx?.sets || 1}</div>
            </div>
            <div className="bg-bg-raised rounded-lg py-2">
              <div className="text-xs text-text-muted uppercase">Reps</div>
              <div className="text-xl font-bold tabular">{currentEx?.reps || '—'}</div>
            </div>
            <div className="bg-bg-raised rounded-lg py-2">
              <div className="text-xs text-text-muted uppercase">Rest</div>
              <div className="text-xl font-bold tabular">{currentEx?.rest_sec || 90}s</div>
            </div>
          </div>

          {currentEx?.cues && currentEx.cues.length > 0 && (
            <details className="mb-3" open>
              <summary className="text-xs text-text-muted cursor-pointer hover:text-text uppercase tracking-wider">Cues</summary>
              <ul className="mt-2 space-y-1 text-sm text-text">
                {currentEx.cues.map((cue, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="text-accent">·</span>
                    <span>{cue}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {lastPerf && (
            <div className="mb-3 bg-bg-raised rounded-lg p-3 border border-border-subtle">
              <div className="flex items-center justify-between mb-1">
                <div className="text-xs text-text-muted uppercase tracking-wider">Last time</div>
                <div className="text-xs text-text-dim">
                  {lastPerf.daysAgo === 0 ? 'today' : lastPerf.daysAgo + 'd ago'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-sm tabular">
                {lastPerf.sets.map((s, i) => (
                  <span key={i} className="bg-bg px-2 py-1 rounded border border-border-subtle">
                    {s.weightKg ? formatWeight(s.weightKg, unit) + ' × ' : ''}{s.actualReps}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">Reps done</label>
                <input
                  type="number"
                  inputMode="numeric"
                  className="input tabular text-center text-xl"
                  value={repInput}
                  onChange={(e) => setRepInput(e.target.value)}
                  placeholder="—"
                />
              </div>
              <div>
                <label className="label">Weight ({unit})</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step={unit === 'lb' ? '2.5' : '0.5'}
                  className="input tabular text-center text-xl"
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  placeholder="—"
                />
              </div>
            </div>

            <button onClick={handleLogSet} disabled={busy || !repInput} className="btn-primary w-full py-3 text-base">
              {busy ? 'Logging...' : completedInExercise + 1 >= (currentEx?.sets || 1) ? 'Log final set' : 'Log set'}
            </button>

            <div className="flex gap-2">
              <button
                onClick={() => startRestTimer(user.id, state, currentEx?.rest_sec || 90)}
                className="btn-secondary flex-1 text-sm"
              >
                Start rest timer
              </button>
              {workout.currentExerciseIdx > 0 && (
                <button
                  onClick={() => jumpToExercise(user.id, state, workout.currentExerciseIdx - 1)}
                  className="btn-secondary text-sm"
                >
                  &larr; Prev
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-3 rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">
              {error}
            </div>
          )}
        </div>

        {nextEx && (
          <div className="card p-4">
            <div className="text-xs text-text-muted uppercase tracking-wider mb-1">Up next</div>
            <div className="font-medium">{nextEx.name}</div>
            <div className="text-text-muted text-sm">{nextEx.sets}×{nextEx.reps}</div>
          </div>
        )}

        <div className="mt-6 text-center">
          <button onClick={handleFinish} className="text-text-muted hover:text-danger text-sm">
            End workout early
          </button>
        </div>
      </div>
    </div>
  );
}
