import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { getActivePlan, listWorkoutsForPlan, listSessions } from '../lib/data.js';
import { getSessionsForPlan } from '../lib/history.js';
import { mostRecentCompletedWeek } from '../lib/progression.js';
import { latestWeight } from '../lib/weights.js';
import { computeStreak } from '../lib/stats.js';
import UnitToggle from '../components/UnitToggle.jsx';

function NavCard({ to, title, subtitle, color = 'accent', icon }) {
  const colorMap = {
    accent: 'bg-accent/10 text-accent',
    info: 'bg-info/10 text-info',
    ok: 'bg-ok/10 text-ok'
  };
  return (
    <Link to={to} className="card p-5 hover:border-text-muted transition-colors block">
      <div className="flex items-center gap-3">
        <div className={`w-10 h-10 rounded-lg ${colorMap[color]} flex items-center justify-center`}>
          {icon}
        </div>
        <div className="flex-1">
          <div className="font-semibold text-base">{title}</div>
          <div className="text-text-muted text-sm">{subtitle}</div>
        </div>
        <div className="text-text-muted">&rarr;</div>
      </div>
    </Link>
  );
}

export default function Home() {
  const { user } = useAuth();
  const [plan, setPlan] = useState(null);
  const [workouts, setWorkouts] = useState([]);
  const [planSessions, setPlanSessions] = useState([]);
  const [recent, setRecent] = useState([]);
  const [weight, setWeight] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const [p, r, lw] = await Promise.all([
          getActivePlan(user.id),
          listSessions(user.id, { limit: 30 }),
          latestWeight(user.id)
        ]);
        if (cancelled) return;
        setPlan(p);
        setRecent(r);
        setWeight(lw);
        if (p) {
          const [w, ps] = await Promise.all([
            listWorkoutsForPlan(p.id),
            getSessionsForPlan(user.id, p.id)
          ]);
          if (!cancelled) {
            setWorkouts(w);
            setPlanSessions(ps);
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user]);

  const streak = computeStreak(recent);

  const completedPlanWorkoutIds = new Set(
    planSessions.filter((s) => s.completed_at).map((s) => s.workout_id).filter(Boolean)
  );
  const firstUncompleted = plan && workouts.length > 0
    ? workouts.find((w) => !completedPlanWorkoutIds.has(w.id))
    : null;
  const nextWorkout = firstUncompleted || (workouts.length > 0 ? workouts[0] : null);
  const planIsDone = plan && workouts.length > 0 && !firstUncompleted;
  const lastCompleteWeek = plan ? mostRecentCompletedWeek(workouts, planSessions) : null;
  const hasUpcoming = plan ? workouts.some((w) => !completedPlanWorkoutIds.has(w.id)) : false;
  const showAdaptPrompt = plan && lastCompleteWeek != null && hasUpcoming;

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between mb-10">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-accent flex items-center justify-center text-bg font-bold">L</div>
            <span className="text-xl font-bold tracking-tight">LiftCast</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <UnitToggle />
            <span className="text-text-muted hidden sm:inline">{user?.email}</span>
            <a href="/cdn-cgi/access/logout" className="text-text-muted hover:text-text">Sign out</a>
          </div>
        </header>

        {loading ? (
          <div className="text-text-muted text-sm">Loading...</div>
        ) : (
          <>
            {showAdaptPrompt && (
              <Link
                to={'/plans/' + plan.id}
                className="card p-5 mb-4 block hover:border-accent transition-colors border-accent/40 bg-accent/5"
              >
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-lg bg-accent/20 flex items-center justify-center text-accent shrink-0">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 2v6h-6"/>
                      <path d="M3 12a9 9 0 0 1 15-6.7l3 2.7"/>
                      <path d="M3 22v-6h6"/>
                      <path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs uppercase tracking-wider text-accent mb-1">Adapt your plan</div>
                    <div className="font-semibold mb-0.5">
                      Week {lastCompleteWeek} is complete
                    </div>
                    <div className="text-text-muted text-sm">
                      Claude can review your performance and adjust week {lastCompleteWeek + 1} and beyond.
                    </div>
                  </div>
                  <div className="text-accent shrink-0">&rarr;</div>
                </div>
              </Link>
            )}
            {nextWorkout ? (
          <div className={`card p-6 mb-4 ${planIsDone ? 'border-ok/40' : 'border-accent/40'}`}>
            <div className={`text-xs uppercase tracking-wider mb-2 ${planIsDone ? 'text-ok' : 'text-accent'}`}>
              {planIsDone ? 'Plan complete · start over or generate a new one' : 'Next workout'}
            </div>
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 className="text-2xl font-bold mb-1">{nextWorkout.name}</h2>
                <div className="text-text-muted text-sm">
                  Week {nextWorkout.week}, Day {nextWorkout.day}
                  {nextWorkout.estimated_minutes ? ` · ~${nextWorkout.estimated_minutes} min` : ''}
                  {' · '}
                  {(nextWorkout.exercises || []).length} exercises
                </div>
              </div>
            </div>
            <Link to={'/workout/' + nextWorkout.id} className="btn-primary w-full">
              {planIsDone ? 'Redo ' + nextWorkout.name : 'Start workout'}
            </Link>
            {planIsDone && (
              <Link to="/plans" className="btn-secondary w-full mt-2">
                Generate a new plan
              </Link>
            )}
          </div>
        ) : (
          <div className="card p-6 mb-4">
            <h2 className="text-xl font-bold mb-2">No active plan</h2>
            <p className="text-text-muted mb-4 text-sm">
              Generate your first plan to start working out.
            </p>
            <Link to="/plans" className="btn-primary">Generate a plan</Link>
          </div>
        )}
          </>
        )}

        <div className="grid sm:grid-cols-2 gap-3 mb-4">
          <NavCard
            to="/dashboard"
            title="Progress"
            subtitle={weight ? `${Number(weight.weight_kg).toFixed(1)} kg · ${streak}-day streak` : 'Log weight + view trends'}
            color="ok"
            icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M18 9l-6 6-4-4-5 5"/></svg>}
          />
          <NavCard
            to="/plans"
            title="Plans"
            subtitle={plan ? plan.name : 'Generate or manage'}
            color="accent"
            icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>}
          />
          <NavCard
            to="/history"
            title="History"
            subtitle={`${recent.length} recent ${recent.length === 1 ? 'session' : 'sessions'}`}
            color="info"
            icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>}
          />
          <NavCard
            to="/cast"
            title="Open display"
            subtitle="Garage monitor view"
            color="accent"
            icon={<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><line x1="8" y1="22" x2="16" y2="22"/><line x1="12" y1="18" x2="12" y2="22"/></svg>}
          />
        </div>

        {recent.length > 0 && (
          <div className="card p-5">
            <div className="text-xs uppercase tracking-wider text-text-muted mb-3">Recent sessions</div>
            <div className="space-y-2">
              {recent.map((s) => (
                <div key={s.id} className="flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium">{s.name}</div>
                    <div className="text-text-muted text-xs">
                      {new Date(s.started_at).toLocaleDateString()} · {s.total_sets} sets
                    </div>
                  </div>
                  <div className="text-text-muted tabular">
                    {s.duration_sec ? Math.floor(s.duration_sec / 60) + ' min' : '—'}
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
