import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { listSessions } from '../lib/data.js';
import UnitToggle from '../components/UnitToggle.jsx';
import { getWeightUnit, kgToDisplay, formatWeight } from '../lib/units.js';

function formatDuration(sec) {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return s + 's';
  return m + 'm';
}

function relativeDate(iso) {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now - d;
  const days = Math.floor(diffMs / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return days + ' days ago';
  return d.toLocaleDateString();
}

export default function History() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    if (!user) return;
    listSessions(user.id, { limit: 50 })
      .then(setSessions)
      .finally(() => setLoading(false));
  }, [user]);

  // Unit preference, syncs live with other tabs/components
  const [unit, setUnit] = useState(() => getWeightUnit());
  useEffect(() => {
    const handler = () => setUnit(getWeightUnit());
    window.addEventListener('liftcast:unitchange', handler);
    window.addEventListener('storage', handler);
    return () => {
      window.removeEventListener('liftcast:unitchange', handler);
      window.removeEventListener('storage', handler);
    };
  }, []);

  const totalSets = sessions.reduce((s, x) => s + (x.total_sets || 0), 0);
  const totalVolume = sessions.reduce((s, x) => s + Number(x.total_volume_kg || 0), 0);
  const totalMinutes = sessions.reduce((s, x) => s + Math.floor((x.duration_sec || 0) / 60), 0);

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between gap-3 mb-8">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-text-muted hover:text-text">&larr;</Link>
            <div>
              <div className="text-xs text-text-muted uppercase tracking-wider">History</div>
              <h1 className="text-2xl font-bold tracking-tight">Session history</h1>
            </div>
          </div>
          <UnitToggle />
        </header>

        {loading ? (
          <div className="text-text-muted text-sm">Loading...</div>
        ) : sessions.length === 0 ? (
          <div className="card p-8 text-center">
            <h2 className="text-lg font-semibold mb-2">No sessions yet</h2>
            <p className="text-text-muted text-sm mb-4">
              Once you finish a workout, it shows up here.
            </p>
            <Link to="/" className="btn-primary">Back home</Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 mb-6">
              <div className="card p-4 text-center">
                <div className="text-2xl font-bold tabular">{sessions.length}</div>
                <div className="text-text-muted text-xs uppercase tracking-wider">Sessions</div>
              </div>
              <div className="card p-4 text-center">
                <div className="text-2xl font-bold tabular">{totalSets}</div>
                <div className="text-text-muted text-xs uppercase tracking-wider">Total sets</div>
              </div>
              <div className="card p-4 text-center">
                <div className="text-2xl font-bold tabular">{totalMinutes}</div>
                <div className="text-text-muted text-xs uppercase tracking-wider">Minutes</div>
              </div>
            </div>

            <div className="space-y-2">
              {sessions.map((s) => {
                const isOpen = expanded === s.id;
                const volumeKg = Number(s.total_volume_kg || 0);
                const volumeDisplay = Math.round(kgToDisplay(volumeKg, unit) || 0);
                return (
                  <div key={s.id} className="card overflow-hidden">
                    <button
                      className="w-full text-left p-4 flex items-center justify-between hover:bg-bg-raised transition-colors"
                      onClick={() => setExpanded(isOpen ? null : s.id)}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{s.name}</div>
                        <div className="text-text-muted text-sm">
                          {relativeDate(s.started_at)} · {s.total_sets} sets
                          {volumeDisplay > 0 ? ' · ' + volumeDisplay + ' ' + unit + ' vol' : ''}
                        </div>
                      </div>
                      <div className="text-text-muted tabular text-sm ml-4 shrink-0">
                        {formatDuration(s.duration_sec)}
                      </div>
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 border-t border-border-subtle">
                        <div className="grid grid-cols-4 gap-2 text-xs uppercase tracking-wider text-text-muted py-2">
                          <div>Exercise</div>
                          <div className="text-center">Set</div>
                          <div className="text-center">Reps</div>
                          <div className="text-right">Weight ({unit})</div>
                        </div>
                        <div className="space-y-1 text-sm">
                          {(s.sets || []).map((st, i) => (
                            <div key={i} className="grid grid-cols-4 gap-2 py-1">
                              <div className="truncate text-text-muted">{st.exercise_id}</div>
                              <div className="text-center tabular">{st.setNumber}</div>
                              <div className="text-center tabular">{st.actualReps}</div>
                              <div className="text-right tabular">{st.weightKg ? formatWeight(st.weightKg, unit, { showUnit: false }) : '—'}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
