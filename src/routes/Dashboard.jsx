import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { listSessions, listExercises, getActivePlan } from '../lib/data.js';
import { listWeights, logWeight, latestWeight } from '../lib/weights.js';
import {
  computeStreak,
  weeklyRollups,
  weeklyCalories,
  caloriesForSession,
  topPRs,
  weightTrendPoints,
  weeklyWeightChange
} from '../lib/stats.js';
import { SparkLine, SparkBars } from '../components/SparkChart.jsx';
import UnitToggle from '../components/UnitToggle.jsx';
import { getWeightUnit, displayToKg, kgToDisplay, formatWeight } from '../lib/units.js';

function StatCard({ label, value, suffix, trend, color }) {
  const colorMap = {
    accent: 'text-accent',
    ok: 'text-ok',
    danger: 'text-danger',
    info: 'text-info',
    default: ''
  };
  return (
    <div className="card p-4">
      <div className="text-text-muted text-xs uppercase tracking-wider mb-1">{label}</div>
      <div className={`text-2xl sm:text-3xl font-bold tabular ${colorMap[color || 'default']}`}>
        {value}
        {suffix && <span className="text-text-muted text-lg ml-1">{suffix}</span>}
      </div>
      {trend && <div className="text-text-muted text-xs mt-0.5">{trend}</div>}
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [weights, setWeights] = useState([]);
  const [latest, setLatest] = useState(null);
  const [plan, setPlan] = useState(null);
  const [exerciseCatalog, setExerciseCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Log weight dialog state
  const [showLog, setShowLog] = useState(false);
  const [logValue, setLogValue] = useState('');
  const [logNote, setLogNote] = useState('');
  const [logBusy, setLogBusy] = useState(false);

  // User's display unit preference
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

  async function reload() {
    setLoading(true);
    try {
      const [s, w, lw, p, cat] = await Promise.all([
        listSessions(user.id, { limit: 200 }),
        listWeights(user.id, { limit: 200 }),
        latestWeight(user.id),
        getActivePlan(user.id),
        listExercises()
      ]);
      setSessions(s);
      setWeights(w);
      setLatest(lw);
      setPlan(p);
      setExerciseCatalog(cat);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    reload();
  }, [user]);

  async function handleLog(e) {
    e?.preventDefault();
    const wtDisplay = Number(logValue);
    if (!wtDisplay || wtDisplay <= 0) return;
    // Storage is canonical kg regardless of display unit
    const wtKg = displayToKg(wtDisplay, unit);
    setLogBusy(true);
    try {
      await logWeight(user.id, wtKg, logNote || null);
      setLogValue('');
      setLogNote('');
      setShowLog(false);
      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setLogBusy(false);
    }
  }

  const goals = plan?.goals || {};
  const goalWeight = goals.goal_weight_kg ? Number(goals.goal_weight_kg) : null;
  const currentWeight = latest ? Number(latest.weight_kg) : null;
  const startingWeight = weights.length > 0 ? Number(weights[0].weight_kg) : null;

  const delta = weeklyWeightChange(weights, { days: 28 });
  const trendPoints = weightTrendPoints(weights, { smooth: true, window: 3 });
  const streak = computeStreak(sessions);
  const weeks = weeklyRollups(sessions, { weeksBack: 8 });
  const thisWeek = weeks[weeks.length - 1];
  const kcalPerWeek = weeklyCalories(weeks, currentWeight);
  const totalKcalThisWeek = kcalPerWeek[kcalPerWeek.length - 1] || 0;
  const prs = topPRs(sessions, { limit: 6 });

  const exerciseName = (id) => {
    const ex = exerciseCatalog.find((e) => e.id === id);
    return ex ? ex.name : id;
  };

  const toGo = (goalWeight && currentWeight) ? currentWeight - goalWeight : null;
  const totalToGo = (goalWeight && startingWeight) ? startingWeight - goalWeight : null;
  const progressPct = (totalToGo && toGo != null && totalToGo > 0)
    ? Math.max(0, Math.min(100, ((totalToGo - toGo) / totalToGo) * 100))
    : null;

  if (loading) return <div className="min-h-screen flex items-center justify-center text-text-muted">Loading...</div>;

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-4xl mx-auto">
        <header className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-text-muted hover:text-text">&larr;</Link>
            <div>
              <div className="text-xs text-text-muted uppercase tracking-wider">Dashboard</div>
              <h1 className="text-2xl font-bold tracking-tight">Progress</h1>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <UnitToggle />
            <button onClick={() => setShowLog(true)} className="btn-primary text-sm">Log weight</button>
          </div>
        </header>

        {error && (
          <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger mb-4">
            {error}
          </div>
        )}

        {/* Weight log dialog (inline card, not a modal) */}
        {showLog && (
          <form onSubmit={handleLog} className="card p-5 mb-4 border-accent/40">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Log weigh-in</h2>
              <button type="button" onClick={() => setShowLog(false)} className="text-text-muted hover:text-text text-sm">
                Cancel
              </button>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="label">Weight ({unit})</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step={unit === 'lb' ? '0.2' : '0.1'}
                  autoFocus
                  required
                  value={logValue}
                  onChange={(e) => setLogValue(e.target.value)}
                  className="input tabular text-lg"
                  placeholder={unit === 'lb' ? 'e.g. 203.5' : 'e.g. 92.3'}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Note (optional)</label>
                <input
                  type="text"
                  value={logNote}
                  onChange={(e) => setLogNote(e.target.value)}
                  className="input"
                  placeholder="morning, after coffee, etc."
                />
              </div>
            </div>
            <button type="submit" disabled={logBusy || !logValue} className="btn-primary mt-4">
              {logBusy ? 'Saving...' : 'Save weigh-in'}
            </button>
          </form>
        )}

        {/* Weight hero card */}
        <div className="card p-6 mb-4">
          <div className="flex flex-wrap items-start gap-6 mb-4">
            <div>
              <div className="text-text-muted text-xs uppercase tracking-wider mb-1">Current weight</div>
              <div className="text-5xl font-bold tabular">
                {currentWeight ? kgToDisplay(currentWeight, unit).toFixed(1) : '—'}
                <span className="text-text-muted text-2xl ml-1">{unit}</span>
              </div>
              {latest && (
                <div className="text-text-dim text-xs mt-1">
                  last logged {new Date(latest.logged_at).toLocaleDateString()}
                </div>
              )}
            </div>
            {goalWeight && (
              <>
                <div>
                  <div className="text-text-muted text-xs uppercase tracking-wider mb-1">Goal</div>
                  <div className="text-2xl font-bold tabular text-ok">
                    {kgToDisplay(goalWeight, unit).toFixed(1)} <span className="text-text-muted text-base">{unit}</span>
                  </div>
                </div>
                {toGo != null && (
                  <div>
                    <div className="text-text-muted text-xs uppercase tracking-wider mb-1">To go</div>
                    <div className={`text-2xl font-bold tabular ${toGo <= 0 ? 'text-ok' : ''}`}>
                      {toGo <= 0 ? '🎯 reached' : kgToDisplay(toGo, unit).toFixed(1) + ' ' + unit}
                    </div>
                  </div>
                )}
                {delta && (
                  <div>
                    <div className="text-text-muted text-xs uppercase tracking-wider mb-1">Per week</div>
                    <div className={`text-2xl font-bold tabular ${delta.perWeekKg < 0 ? 'text-ok' : delta.perWeekKg > 0 ? 'text-danger' : ''}`}>
                      {delta.perWeekKg > 0 ? '+' : ''}{kgToDisplay(delta.perWeekKg, unit).toFixed(2)} {unit}
                    </div>
                    <div className="text-text-dim text-xs mt-0.5">last {delta.daysSpanned} days</div>
                  </div>
                )}
              </>
            )}
          </div>

          {progressPct != null && (
            <div className="mb-4">
              <div className="flex justify-between text-xs text-text-muted mb-1.5">
                <span>{startingWeight != null ? kgToDisplay(startingWeight, unit).toFixed(1) : '—'} {unit} start</span>
                <span className="tabular">{progressPct.toFixed(0)}%</span>
                <span>{kgToDisplay(goalWeight, unit).toFixed(1)} {unit} goal</span>
              </div>
              <div className="w-full h-2 bg-bg-raised rounded-full overflow-hidden">
                <div className="h-full bg-ok transition-all" style={{ width: progressPct + '%' }} />
              </div>
            </div>
          )}

          {weights.length > 0 ? (
            <SparkLine
              data={trendPoints.map((p) => ({ ...p, smoothedKg: kgToDisplay(p.smoothedKg, unit) }))}
              yKey="smoothedKg"
              xKey={(p) => p.t}
              height={160}
              goalY={goalWeight ? kgToDisplay(goalWeight, unit) : null}
            />
          ) : (
            <div className="bg-bg-raised border border-border-subtle rounded-lg py-10 px-4 text-center">
              <div className="text-text font-semibold mb-1">No weigh-ins yet</div>
              <div className="text-text-muted text-sm mb-4">
                Log your first weight to start tracking the trend.
              </div>
              <button onClick={() => setShowLog(true)} className="btn-primary">Log weight</button>
            </div>
          )}
        </div>

        {/* Quick stats row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <StatCard
            label="Streak"
            value={streak}
            suffix={streak === 1 ? 'day' : 'days'}
            color={streak > 0 ? 'accent' : 'default'}
          />
          <StatCard
            label="This week"
            value={thisWeek?.sessions || 0}
            suffix={thisWeek?.sessions === 1 ? 'session' : 'sessions'}
          />
          <StatCard
            label="Week volume"
            value={Math.round(kgToDisplay(thisWeek?.volumeKg || 0, unit)).toLocaleString()}
            suffix={unit}
          />
          <StatCard
            label="Est. kcal burned"
            value={totalKcalThisWeek.toLocaleString()}
            trend={currentWeight ? 'this week' : 'log weight first'}
            color={currentWeight ? 'ok' : 'default'}
          />
        </div>

        {/* Weekly volume chart */}
        <div className="card p-5 mb-4">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="font-semibold">Weekly volume</h2>
            <span className="text-text-muted text-xs">last 8 weeks</span>
          </div>
          <SparkBars
            data={weeks.map((w) => ({
              label: w.label,
              value: Math.round(kgToDisplay(w.volumeKg, unit))
            }))}
            height={140}
            valueFormatter={(v) => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v}
          />
        </div>

        {/* Calories chart + PRs */}
        <div className="grid lg:grid-cols-2 gap-4 mb-4">
          <div className="card p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-semibold">Calories per week</h2>
              <span className="text-text-muted text-xs">{currentWeight ? 'estimated from MET 5.0' : 'log weight for estimate'}</span>
            </div>
            <SparkBars
              data={weeks.map((w, i) => ({
                label: w.label,
                value: kcalPerWeek[i] || 0
              }))}
              accent="#4DB870"
              height={140}
              valueFormatter={(v) => v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v}
            />
          </div>

          <div className="card p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-semibold">Top lifts</h2>
              <span className="text-text-muted text-xs">by est. 1RM</span>
            </div>
            {prs.length === 0 ? (
              <div className="text-text-muted text-sm py-6 text-center">
                Finish a workout with weights logged and your PRs appear here.
              </div>
            ) : (
              <div className="space-y-2">
                {prs.map((pr) => (
                  <div key={pr.exercise_id} className="flex items-center justify-between py-1">
                    <div className="font-medium truncate">{exerciseName(pr.exercise_id)}</div>
                    <div className="text-right shrink-0 ml-3">
                      <div className="tabular font-semibold">
                        {formatWeight(pr.weightKg, unit)} × {pr.reps}
                      </div>
                      <div className="text-text-muted text-xs tabular">
                        est. 1RM {formatWeight(pr.estimated1RM, unit, { decimals: 1 })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent weigh-ins table */}
        {weights.length > 0 && (
          <div className="card p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-semibold">Recent weigh-ins</h2>
              <span className="text-text-muted text-xs">{weights.length} total</span>
            </div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {[...weights].reverse().slice(0, 10).map((w) => (
                <div key={w.id} className="flex items-center justify-between py-1.5 text-sm border-b border-border-subtle last:border-b-0">
                  <div>
                    <div className="tabular font-medium">{formatWeight(Number(w.weight_kg), unit, { decimals: 1 })}</div>
                    {w.note && <div className="text-text-muted text-xs">{w.note}</div>}
                  </div>
                  <div className="text-text-muted tabular text-xs">
                    {new Date(w.logged_at).toLocaleDateString()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
