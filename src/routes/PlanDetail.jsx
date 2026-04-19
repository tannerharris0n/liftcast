import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  listPlans,
  listWorkoutsForPlan,
  listExercises,
  applyAdjustments,
  saveAdjustment,
  listAdjustments,
  markAdjustmentApplied
} from '../lib/data.js';
import { getSessionsForPlan } from '../lib/history.js';
import { buildWeeklyReport, mostRecentCompletedWeek } from '../lib/progression.js';
import { adaptPlan } from '../lib/api.js';

export default function PlanDetail() {
  const { user } = useAuth();
  const { planId } = useParams();
  const navigate = useNavigate();

  const [plan, setPlan] = useState(null);
  const [workouts, setWorkouts] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [exerciseCatalog, setExerciseCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [proposal, setProposal] = useState(null); // { summary, adjustments, dropped }
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(new Set()); // adjustments the user accepts

  async function reload() {
    setLoading(true);
    try {
      const plans = await listPlans(user.id);
      const p = plans.find((pl) => pl.id === planId);
      if (!p) {
        setError('Plan not found');
        return;
      }
      setPlan(p);
      const [w, s, a, c] = await Promise.all([
        listWorkoutsForPlan(planId),
        getSessionsForPlan(user.id, planId),
        listAdjustments(user.id, planId),
        listExercises()
      ]);
      setWorkouts(w);
      setSessions(s);
      setAdjustments(a);
      setExerciseCatalog(c);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user || !planId) return;
    reload();
  }, [user, planId]);

  const completedWorkoutIds = new Set(
    sessions.filter((s) => s.completed_at).map((s) => s.workout_id).filter(Boolean)
  );
  const weeks = [...new Set(workouts.map((w) => w.week))].sort((a, b) => a - b);
  const lastCompleteWeek = mostRecentCompletedWeek(workouts, sessions);
  const upcomingWorkouts = workouts.filter((w) => !completedWorkoutIds.has(w.id));
  const canAdapt = lastCompleteWeek != null && upcomingWorkouts.length > 0;

  async function handleAdapt() {
    if (!canAdapt) return;
    setBusy(true);
    setError(null);
    setProposal(null);
    try {
      const report = buildWeeklyReport(workouts, sessions, lastCompleteWeek);
      const result = await adaptPlan({
        plan: {
          id: plan.id,
          goals: plan.goals,
          weeks: plan.weeks,
          sessions_per_week: plan.sessions_per_week
        },
        upcoming_workouts: upcomingWorkouts.map((w) => ({
          id: w.id,
          week: w.week,
          day: w.day,
          name: w.name,
          exercises: w.exercises
        })),
        weekly_report: report,
        exercise_catalog: exerciseCatalog.map((e) => ({
          id: e.id,
          name: e.name,
          category: e.category,
          muscle_groups: e.muscle_groups,
          is_compound: e.is_compound
        }))
      });
      setProposal(result);
      // Default: all adjustments selected
      setSelected(new Set((result.adjustments || []).map((_, i) => i)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleApply() {
    if (!proposal) return;
    const chosen = (proposal.adjustments || []).filter((_, i) => selected.has(i));
    if (chosen.length === 0) {
      setProposal(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await applyAdjustments(chosen);
      const saved = await saveAdjustment(user.id, {
        plan_id: plan.id,
        triggered_by: 'manual',
        based_on_week: lastCompleteWeek,
        summary: proposal.summary,
        changes: chosen,
        applied: true
      });
      await markAdjustmentApplied(saved.id);
      setProposal(null);
      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function exerciseName(id) {
    const ex = exerciseCatalog.find((e) => e.id === id);
    return ex ? ex.name : id;
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center text-text-muted">Loading...</div>;
  if (error && !plan) return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="card p-6 max-w-md">
        <h2 className="text-lg font-semibold mb-2">Plan not loaded</h2>
        <p className="text-text-muted mb-4">{error}</p>
        <Link to="/plans" className="btn-secondary">Back to plans</Link>
      </div>
    </div>
  );
  if (!plan) return null;

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/plans" className="text-text-muted hover:text-text">&larr;</Link>
            <div className="min-w-0">
              <div className="text-xs text-text-muted uppercase tracking-wider">Plan</div>
              <h1 className="text-2xl font-bold truncate">{plan.name}</h1>
            </div>
          </div>
          {plan.is_active && <span className="text-xs text-accent font-medium uppercase tracking-wide shrink-0">Active</span>}
        </header>

        {plan.description && <p className="text-text-muted mb-6">{plan.description}</p>}

        {/* Adapt prompt */}
        {!proposal && (
          <div className={`card p-5 mb-6 ${canAdapt ? 'border-accent/40' : ''}`}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-accent uppercase tracking-wider mb-1">AI adaptation</div>
                <h2 className="text-lg font-semibold mb-1">
                  {canAdapt
                    ? `Ready to adapt week ${lastCompleteWeek + 1}+ based on week ${lastCompleteWeek}`
                    : upcomingWorkouts.length === 0
                      ? 'Plan complete - nothing to adapt'
                      : 'Finish a full week to unlock adaptation'}
                </h2>
                <p className="text-text-muted text-sm">
                  {canAdapt
                    ? `Claude will review your ${sessions.length} completed session${sessions.length === 1 ? '' : 's'} and propose updates.`
                    : 'Adaptation uses the reps, weights, and completion data from one full finished week.'}
                </p>
              </div>
              <button
                onClick={handleAdapt}
                disabled={!canAdapt || busy}
                className="btn-primary shrink-0"
              >
                {busy ? 'Working...' : 'Adapt plan'}
              </button>
            </div>
          </div>
        )}

        {/* Proposal preview */}
        {proposal && (
          <div className="card p-5 mb-6 border-accent/40">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Proposed changes</h2>
              <button onClick={() => setProposal(null)} className="text-text-muted hover:text-text text-sm">
                Discard
              </button>
            </div>
            <p className="text-text-muted mb-4">{proposal.summary}</p>

            {(proposal.adjustments || []).length === 0 ? (
              <div className="bg-bg-raised rounded-lg p-4 text-text-muted text-sm">
                Claude didn't propose any changes this round. Your plan looks on-track.
              </div>
            ) : (
              <div className="space-y-3 mb-4">
                {proposal.adjustments.map((adj, i) => {
                  const chosen = selected.has(i);
                  return (
                    <label
                      key={i}
                      className={`block bg-bg-raised rounded-lg p-3 border cursor-pointer ${chosen ? 'border-accent/40' : 'border-border-subtle'}`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={chosen}
                          onChange={() => {
                            const next = new Set(selected);
                            if (chosen) next.delete(i); else next.add(i);
                            setSelected(next);
                          }}
                          className="mt-1"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs text-text-muted uppercase tracking-wider mb-1">
                            <span>{adj.workout_label}</span>
                            <span>·</span>
                            <span className={
                              adj.action === 'swap_exercise' ? 'text-info' :
                              adj.action === 'remove' ? 'text-danger' : 'text-accent'
                            }>
                              {adj.action.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="font-semibold">
                            {exerciseName(adj.exercise_id)}
                            {adj.action === 'swap_exercise' && (
                              <span className="text-text-muted"> &rarr; {exerciseName(adj.swap_to_exercise_id)}</span>
                            )}
                          </div>
                          {adj.action === 'update_prescription' && adj.new_prescription && (
                            <div className="text-sm mt-1 tabular flex items-center gap-2">
                              <span className="text-text-dim line-through">
                                {adj.before.sets}×{adj.before.reps}
                                {adj.before.rest_sec !== adj.new_prescription.rest_sec ? ` · ${adj.before.rest_sec}s` : ''}
                              </span>
                              <span className="text-text-muted">&rarr;</span>
                              <span className="font-semibold">
                                {adj.new_prescription.sets || adj.before.sets}×{adj.new_prescription.reps || adj.before.reps}
                                {adj.new_prescription.rest_sec && adj.new_prescription.rest_sec !== adj.before.rest_sec
                                  ? ` · ${adj.new_prescription.rest_sec}s` : ''}
                              </span>
                            </div>
                          )}
                          {adj.reason && (
                            <div className="text-sm text-text-muted mt-1">{adj.reason}</div>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {(proposal.dropped || []).length > 0 && (
              <details className="mb-3 text-xs text-text-muted">
                <summary className="cursor-pointer">
                  {proposal.dropped.length} suggestion{proposal.dropped.length === 1 ? '' : 's'} dropped (invalid refs)
                </summary>
                <pre className="mt-2 bg-bg p-2 rounded overflow-x-auto">
                  {JSON.stringify(proposal.dropped, null, 2)}
                </pre>
              </details>
            )}

            <div className="flex gap-2 pt-3 border-t border-border-subtle">
              <button onClick={() => setProposal(null)} className="btn-secondary flex-1" disabled={busy}>
                Cancel
              </button>
              <button onClick={handleApply} className="btn-primary flex-1" disabled={busy || selected.size === 0}>
                {busy ? 'Applying...' : `Apply ${selected.size} change${selected.size === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger mb-4">
            {error}
          </div>
        )}

        {/* Weeks breakdown */}
        <div className="space-y-4 mb-6">
          {weeks.map((week) => {
            const weekWorkouts = workouts.filter((w) => w.week === week);
            const weekDone = weekWorkouts.filter((w) => completedWorkoutIds.has(w.id)).length;
            return (
              <div key={week} className="card p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold">Week {week}</h3>
                  <div className="text-text-muted text-sm tabular">
                    {weekDone}/{weekWorkouts.length} done
                  </div>
                </div>
                <div className="space-y-1">
                  {weekWorkouts.map((w) => {
                    const done = completedWorkoutIds.has(w.id);
                    return (
                      <button
                        key={w.id}
                        onClick={() => navigate('/workout/' + w.id)}
                        className="w-full text-left flex items-center justify-between py-2 px-3 rounded-lg hover:bg-bg-raised"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className={`w-2 h-2 rounded-full shrink-0 ${done ? 'bg-ok' : 'bg-border'}`} />
                          <span className="truncate">
                            <span className="text-text-muted text-sm">D{w.day}</span>{' '}
                            <span className="font-medium">{w.name}</span>
                          </span>
                        </div>
                        <span className="text-text-muted text-sm tabular shrink-0">
                          {(w.exercises || []).length} ex
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Adjustment log */}
        {adjustments.length > 0 && (
          <div className="card p-5">
            <h3 className="font-semibold mb-3">Adjustment history</h3>
            <div className="space-y-3">
              {adjustments.map((adj) => (
                <div key={adj.id} className="border-l-2 border-accent/40 pl-3">
                  <div className="text-xs text-text-muted mb-1">
                    {new Date(adj.created_at).toLocaleDateString()}
                    {adj.based_on_week ? ` · based on week ${adj.based_on_week}` : ''}
                    {adj.applied ? ' · applied' : ' · not applied'}
                  </div>
                  <div className="text-sm">{adj.summary}</div>
                  <div className="text-xs text-text-muted mt-1">
                    {(adj.changes || []).length} change{(adj.changes || []).length === 1 ? '' : 's'}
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
