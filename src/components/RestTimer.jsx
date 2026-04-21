import { useEffect, useState, useRef } from 'react';
import { playCountdownBeep, playGoBeep } from '../lib/audio.js';

export function useRestRemaining(restTimer) {
  const [remaining, setRemaining] = useState(null);
  // Track the last cued second so we only fire each beep once per timer.
  // Initialized to a sentinel that won't match any real value.
  const lastCuedRef = useRef(null);

  useEffect(() => {
    if (!restTimer) {
      setRemaining(null);
      lastCuedRef.current = null;
      return;
    }
    // Reset cue tracking when a new timer starts
    lastCuedRef.current = null;

    const tick = () => {
      const end = restTimer.startedAt + restTimer.durationSec * 1000;
      const ms = end - Date.now();
      const secs = Math.max(0, Math.ceil(ms / 1000));
      setRemaining(secs);

      // Fire audio cues at the transition into each second. We only cue
      // countdown beeps if the overall timer was at least 4 seconds long
      // (short rest periods would sound chaotic).
      if (secs !== lastCuedRef.current) {
        if (lastCuedRef.current != null && restTimer.durationSec >= 4) {
          if (secs === 3 || secs === 2 || secs === 1) {
            playCountdownBeep();
          } else if (secs === 0) {
            playGoBeep();
          }
        }
        lastCuedRef.current = secs;
      }
    };
    tick();
    const id = setInterval(tick, 200);
    return () => clearInterval(id);
  }, [restTimer?.startedAt, restTimer?.durationSec]);
  return remaining;
}

export function formatMMSS(sec) {
  if (sec == null) return '--:--';
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + String(r).padStart(2, '0');
}

/** Compact chip for the phone controller. */
export function RestTimerChip({ restTimer, onStop }) {
  const remaining = useRestRemaining(restTimer);
  if (!restTimer || remaining == null) return null;
  const done = remaining <= 0;
  return (
    <div className={`card px-4 py-3 flex items-center gap-3 ${done ? 'border-ok/40 bg-ok/10' : 'border-accent/40 bg-accent/5'}`}>
      <div className="flex-1">
        <div className="text-xs uppercase tracking-wider text-text-muted mb-0.5">
          {done ? 'Rest complete' : 'Rest'}
        </div>
        <div className="text-2xl font-bold tabular">{formatMMSS(remaining)}</div>
      </div>
      {onStop && (
        <button onClick={onStop} className="btn-ghost text-sm">
          {done ? 'Dismiss' : 'Skip'}
        </button>
      )}
    </div>
  );
}

/** Fullscreen countdown for the garage display. */
export function RestTimerFullscreen({ restTimer, nextExerciseName }) {
  const remaining = useRestRemaining(restTimer);
  if (!restTimer || remaining == null) return null;
  const done = remaining <= 0;
  const total = restTimer.durationSec;
  const pct = Math.max(0, Math.min(100, (remaining / total) * 100));

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-12 text-center">
      <div className={`text-sm uppercase tracking-[0.3em] mb-6 ${done ? 'text-ok' : 'text-accent'}`}>
        {done ? 'Go when ready' : 'Rest'}
      </div>
      <div className={`font-bold tabular leading-none ${done ? 'text-ok' : 'text-accent'}`} style={{ fontSize: 'clamp(10rem, 28vw, 22rem)' }}>
        {formatMMSS(remaining)}
      </div>
      {nextExerciseName && (
        <div className="mt-12">
          <div className="text-text-muted text-sm uppercase tracking-wider mb-2">Up next</div>
          <div className="text-4xl font-semibold">{nextExerciseName}</div>
        </div>
      )}
      <div className="mt-16 w-full max-w-3xl h-1.5 bg-bg-alt rounded-full overflow-hidden">
        <div
          className={`h-full transition-all duration-200 ${done ? 'bg-ok' : 'bg-accent'}`}
          style={{ width: pct + '%' }}
        />
      </div>
    </div>
  );
}
