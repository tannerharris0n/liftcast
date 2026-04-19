import { useEffect, useState } from 'react';

export function useRestRemaining(restTimer) {
  const [remaining, setRemaining] = useState(null);
  useEffect(() => {
    if (!restTimer) {
      setRemaining(null);
      return;
    }
    const tick = () => {
      const end = restTimer.startedAt + restTimer.durationSec * 1000;
      const ms = end - Date.now();
      setRemaining(Math.max(0, Math.ceil(ms / 1000)));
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
