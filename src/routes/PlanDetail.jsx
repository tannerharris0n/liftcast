import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  listPlans,
  listWorkoutsForPlan,
  listExercises,
  applyAdjustments,
  applyEdits,
  saveAdjustment,
  listAdjustments,
  markAdjustmentApplied
} from '../lib/data.js';
import { getSessionsForPlan } from '../lib/history.js';
import { buildWeeklyReport, mostRecentCompletedWeek } from '../lib/progression.js';
import { adaptPlan, editPlan } from '../lib/api.js';
import UnitToggle from '../components/UnitToggle.jsx';
import {
  getWeightUnit,
  displayToKg,
  kgToDisplay,
  formatWeight
} from '../lib/units.js';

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
  const [proposal, setProposal] = useState(null); // from adaptPlan
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(new Set());

  // v1.5: conversational AI editor
  const [aiEditorOpen, setAiEditorOpen] = useState(false);
  const [aiInstruction, setAiInstruction] = useState('');
  const [aiProposal, setAiProposal] = useState(null); // from editPlan
  const [aiSelected, setAiSelected] = useState(new Set());

  // v1.5: manual editor — {workoutId, exerciseIdx, form, isNew}
  const [manualEdit, setManualEdit] = useState(null);

  // Unit preference, live-sync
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

  // ---- v1.5 conversational editor ----

  async function handleAiEdit() {
    const instruction = aiInstruction.trim();
    if (!instruction) return;
    setBusy(true);
    setError(null);
    setAiProposal(null);
    try {
      const result = await editPlan({
        plan: {
          id: plan.id,
          goals: plan.goals,
          weeks: plan.weeks,
          sessions_per_week: plan.sessions_per_week,
          workouts: workouts.map((w) => ({
            id: w.id,
            week: w.week,
            day: w.day,
            name: w.name,
            exercises: w.exercises
          }))
        },
        instruction,
        exercise_catalog: exerciseCatalog.map((e) => ({
          id: e.id,
          name: e.name,
          category: e.category,
          muscle_groups: e.muscle_groups,
          equipment: e.equipment,
          is_compound: e.is_compound
        }))
      });
      setAiProposal(result);
      setAiSelected(new Set((result.edits || []).map((_, i) => i)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleAiApply() {
    if (!aiProposal) return;
    const chosen = (aiProposal.edits || []).filter((_, i) => aiSelected.has(i));
    if (chosen.length === 0) {
      setAiProposal(null);
      setAiEditorOpen(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await applyEdits(chosen);
      const saved = await saveAdjustment(user.id, {
        plan_id: plan.id,
        triggered_by: 'user_edit',
        based_on_week: null,
        summary: '(AI edit) ' + aiProposal.summary,
        changes: chosen,
        applied: true
      });
      await markAdjustmentApplied(saved.id);
      setAiProposal(null);
      setAiEditorOpen(false);
      setAiInstruction('');
      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function closeAiEditor() {
    setAiEditorOpen(false);
    setAiInstruction('');
    setAiProposal(null);
    setAiSelected(new Set());
  }

  // ---- v1.5 manual editor ----

  function openManualEdit(workoutId, exerciseIdx) {
    const w = workouts.find((x) => x.id === workoutId);
    if (!w) return;
    const ex = (w.exercises || [])[exerciseIdx];
    if (!ex) return;
    // Convert suggested weight from kg to display unit for the form
    const suggestedDisplay = ex.suggested_weight_kg != null
      ? (() => {
          const v = kgToDisplay(ex.suggested_weight_kg, unit);
          return unit === 'lb' ? Math.round(v) : Math.round(v * 2) / 2;
        })()
      : '';
    setManualEdit({
      workoutId,
      exerciseIdx,
      isNew: false,
      form: {
        exercise_id: ex.exercise_id,
        sets: ex.sets ?? 3,
        reps: ex.reps ?? '10',
        rest_sec: ex.rest_sec ?? 90,
        notes: ex.notes ?? '',
        suggested_weight: suggestedDisplay === '' ? '' : String(suggestedDisplay)
      }
    });
  }

  function openAddExercise(workoutId) {
    // default to the first dumbbell exercise in the catalog, user picks the real one
    const defaultId = (exerciseCatalog[0] && exerciseCatalog[0].id) || '';
    setManualEdit({
      workoutId,
      exerciseIdx: null,
      isNew: true,
      form: {
        exercise_id: defaultId,
        sets: 3,
        reps: '10',
        rest_sec: 90,
        notes: '',
        suggested_weight: ''
      }
    });
  }

  async function handleManualSave() {
    if (!manualEdit) return;
    const f = manualEdit.form;
    if (!f.exercise_id) return;
    setBusy(true);
    setError(null);
    try {
      // Convert suggested weight back to kg
      let suggestedKg = null;
      if (f.suggested_weight !== '' && f.suggested_weight != null) {
        const n = Number(f.suggested_weight);
        if (Number.isFinite(n) && n > 0) suggestedKg = displayToKg(n, unit);
      }

      const np = {
        sets: Number(f.sets) || 3,
        reps: String(f.reps || '10'),
        rest_sec: Number(f.rest_sec) || 90,
        notes: f.notes || '',
        suggested_weight_kg: suggestedKg
      };

      let edit;
      if (manualEdit.isNew) {
        edit = {
          workout_id: manualEdit.workoutId,
          action: 'add_exercise',
          new_exercise: {
            exercise_id: f.exercise_id,
            sets: np.sets,
            reps: np.reps,
            rest_sec: np.rest_sec,
            notes: np.notes,
            suggested_weight_kg: np.suggested_weight_kg
          },
          reason: 'manual add'
        };
      } else {
        const w = workouts.find((x) => x.id === manualEdit.workoutId);
        const existing = (w.exercises || [])[manualEdit.exerciseIdx];
        // If user changed the exercise_id, this is a swap. Otherwise an update.
        if (existing && existing.exercise_id !== f.exercise_id) {
          edit = {
            workout_id: manualEdit.workoutId,
            exercise_id: existing.exercise_id,
            action: 'swap_exercise',
            swap_to_exercise_id: f.exercise_id,
            new_prescription: np,
            reason: 'manual edit'
          };
        } else {
          edit = {
            workout_id: manualEdit.workoutId,
            exercise_id: f.exercise_id,
            action: 'update_exercise',
            new_prescription: np,
            reason: 'manual edit'
          };
        }
      }

      await applyEdits([edit]);
      const saved = await saveAdjustment(user.id, {
        plan_id: plan.id,
        triggered_by: 'user_edit',
        based_on_week: null,
        summary: manualEdit.isNew
          ? '(manual) added exercise'
          : '(manual) edited exercise',
        changes: [edit],
        applied: true
      });
      await markAdjustmentApplied(saved.id);
      setManualEdit(null);
      await reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleManualRemove() {
    if (!manualEdit || manualEdit.isNew) return;
    const w = workouts.find((x) => x.id === manualEdit.workoutId);
    const existing = (w.exercises || [])[manualEdit.exerciseIdx];
    if (!existing) return;
    if (!confirm('Remove this exercise from ' + w.name + '?')) return;
    setBusy(true);
    setError(null);
    try {
      const edit = {
        workout_id: manualEdit.workoutId,
        exercise_id: existing.exercise_id,
        action: 'remove_exercise',
        reason: 'manual remove'
      };
      await applyEdits([edit]);
      const saved = await saveAdjustment(user.id, {
        plan_id: plan.id,
        triggered_by: 'user_edit',
        based_on_week: null,
        summary: '(manual) removed exercise',
        changes: [edit],
        applied: true
      });
      await markAdjustmentApplied(saved.id);
      setManualEdit(null);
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
        <header className="flex items-center justify-between gap-3 mb-6 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <Link to="/plans" className="text-text-muted hover:text-text">&larr;</Link>
            <div className="min-w-0">
              <div className="text-xs text-text-muted uppercase tracking-wider">Plan</div>
              <h1 className="text-2xl font-bold truncate">{plan.name}</h1>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <UnitToggle />
            {plan.is_active && <span className="text-xs text-accent font-medium uppercase tracking-wide">Active</span>}
          </div>
        </header>

        {plan.description && <p className="text-text-muted mb-6">{plan.description}</p>}

        {/* v1.5: Edit with AI entry point */}
        {!aiEditorOpen && !proposal && (
          <div className="flex items-center justify-end gap-2 mb-4">
            <button
              onClick={() => setAiEditorOpen(true)}
              className="btn-secondary text-sm"
              title="Tell Claude what to change about this plan"
            >
              ✨ Edit with AI
            </button>
          </div>
        )}

        {/* v1.5: AI editor panel */}
        {aiEditorOpen && (
          <div className="card p-5 mb-6 border-accent/40">
            <div className="flex items-center justify-between mb-3">
              <div>
                <div className="text-xs text-accent uppercase tracking-wider mb-1">AI plan editor</div>
                <h2 className="text-lg font-semibold">What would you like to change?</h2>
              </div>
              <button onClick={closeAiEditor} className="text-text-muted hover:text-text text-sm">
                Close
              </button>
            </div>

            {!aiProposal && (
              <>
                <textarea
                  value={aiInstruction}
                  onChange={(e) => setAiInstruction(e.target.value)}
                  rows={3}
                  className="input w-full text-sm"
                  placeholder={'e.g. "swap bulgarian split squats for reverse lunges in week 3", "I tweaked my shoulder — cut overhead pressing everywhere", "this feels too easy, add a set to the compound lifts"'}
                  disabled={busy}
                />
                <div className="flex items-center justify-end gap-2 mt-3">
                  <button
                    onClick={closeAiEditor}
                    className="btn-secondary"
                    disabled={busy}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleAiEdit}
                    className="btn-primary"
                    disabled={busy || !aiInstruction.trim()}
                  >
                    {busy ? 'Thinking...' : 'Propose edits'}
                  </button>
                </div>
              </>
            )}

            {aiProposal && (
              <>
                <p className="text-text-muted mb-4">{aiProposal.summary}</p>

                {(aiProposal.edits || []).length === 0 ? (
                  <div className="bg-bg-raised rounded-lg p-4 text-text-muted text-sm">
                    Claude didn't propose any concrete edits. Try rewording, or be more specific about what workouts or exercises to touch.
                  </div>
                ) : (
                  <div className="space-y-3 mb-4">
                    {aiProposal.edits.map((edit, i) => {
                      const chosen = aiSelected.has(i);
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
                                const next = new Set(aiSelected);
                                if (chosen) next.delete(i); else next.add(i);
                                setAiSelected(next);
                              }}
                              className="mt-1"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 text-xs text-text-muted uppercase tracking-wider mb-1 flex-wrap">
                                <span>{edit.workout_label}</span>
                                <span>·</span>
                                <span className={
                                  edit.action === 'swap_exercise' ? 'text-info' :
                                  edit.action === 'remove_exercise' ? 'text-danger' :
                                  edit.action === 'add_exercise' ? 'text-ok' : 'text-accent'
                                }>
                                  {edit.action.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <div className="font-semibold">
                                {edit.action === 'add_exercise'
                                  ? exerciseName(edit.new_exercise?.exercise_id)
                                  : exerciseName(edit.exercise_id)}
                                {edit.action === 'swap_exercise' && (
                                  <span className="text-text-muted"> &rarr; {exerciseName(edit.swap_to_exercise_id)}</span>
                                )}
                              </div>
                              {/* before / after prescription diff */}
                              {edit.action === 'update_exercise' && edit.new_prescription && edit.before && (
                                <div className="text-sm mt-1 tabular">
                                  <span className="text-text-dim line-through">
                                    {edit.before.sets}×{edit.before.reps}
                                    {edit.before.suggested_weight_kg != null ? ` · ${formatWeight(edit.before.suggested_weight_kg, unit)}` : ''}
                                  </span>
                                  <span className="text-text-muted"> → </span>
                                  <span className="font-semibold">
                                    {edit.new_prescription.sets || edit.before.sets}×{edit.new_prescription.reps || edit.before.reps}
                                    {edit.new_prescription.suggested_weight_kg != null
                                      ? ` · ${formatWeight(edit.new_prescription.suggested_weight_kg, unit)}`
                                      : edit.before.suggested_weight_kg != null
                                        ? ` · ${formatWeight(edit.before.suggested_weight_kg, unit)}`
                                        : ''}
                                  </span>
                                </div>
                              )}
                              {edit.action === 'add_exercise' && edit.new_exercise && (
                                <div className="text-sm mt-1 tabular text-text-muted">
                                  {edit.new_exercise.sets}×{edit.new_exercise.reps}
                                  {edit.new_exercise.suggested_weight_kg != null
                                    ? ` · ${formatWeight(edit.new_exercise.suggested_weight_kg, unit)}`
                                    : ''}
                                </div>
                              )}
                              {edit.reason && (
                                <div className="text-sm text-text-muted mt-1">{edit.reason}</div>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}

                {(aiProposal.dropped || []).length > 0 && (
                  <details className="mb-3 text-xs text-text-muted">
                    <summary className="cursor-pointer">
                      {aiProposal.dropped.length} suggestion{aiProposal.dropped.length === 1 ? '' : 's'} dropped (invalid refs)
                    </summary>
                    <pre className="mt-2 bg-bg p-2 rounded overflow-x-auto">
                      {JSON.stringify(aiProposal.dropped, null, 2)}
                    </pre>
                  </details>
                )}

                <div className="flex gap-2 pt-3 border-t border-border-subtle">
                  <button onClick={closeAiEditor} className="btn-secondary flex-1" disabled={busy}>
                    Discard
                  </button>
                  <button
                    onClick={handleAiApply}
                    className="btn-primary flex-1"
                    disabled={busy || aiSelected.size === 0}
                  >
                    {busy ? 'Applying...' : `Apply ${aiSelected.size} edit${aiSelected.size === 1 ? '' : 's'}`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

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
                <div className="space-y-2">
                  {weekWorkouts.map((w) => {
                    const done = completedWorkoutIds.has(w.id);
                    return (
                      <details key={w.id} className="group bg-bg-raised/50 rounded-lg border border-border-subtle">
                        <summary className="list-none flex items-center justify-between py-2 px-3 cursor-pointer hover:bg-bg-raised">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-2 h-2 rounded-full shrink-0 ${done ? 'bg-ok' : 'bg-border'}`} />
                            <span className="truncate">
                              <span className="text-text-muted text-sm">D{w.day}</span>{' '}
                              <span className="font-medium">{w.name}</span>
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <span className="text-text-muted text-sm tabular">
                              {(w.exercises || []).length} ex
                            </span>
                            <button
                              type="button"
                              onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate('/workout/' + w.id); }}
                              className="text-xs text-accent hover:underline"
                            >
                              Start →
                            </button>
                          </div>
                        </summary>
                        <div className="px-3 pb-3 pt-1 border-t border-border-subtle">
                          <div className="space-y-1 text-sm">
                            {(w.exercises || []).map((ex, idx) => (
                              <div key={idx} className="flex items-center justify-between py-1.5 gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="font-medium truncate">{exerciseName(ex.exercise_id)}</div>
                                  <div className="text-text-muted text-xs tabular">
                                    {ex.sets}×{ex.reps} · {ex.rest_sec || 90}s rest
                                    {ex.suggested_weight_kg != null && (
                                      <span className="text-ok ml-1">
                                        · {formatWeight(ex.suggested_weight_kg, unit)} suggested
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <button
                                  onClick={() => openManualEdit(w.id, idx)}
                                  className="text-xs text-text-muted hover:text-text px-2 py-1 rounded border border-border-subtle shrink-0"
                                  title="Edit this exercise"
                                  disabled={busy}
                                >
                                  Edit
                                </button>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2 pt-2 border-t border-border-subtle">
                            <button
                              onClick={() => openAddExercise(w.id)}
                              className="text-xs text-accent hover:underline"
                              disabled={busy}
                            >
                              + Add exercise
                            </button>
                          </div>
                        </div>
                      </details>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* v1.5: Manual edit dialog */}
        {manualEdit && (
          <ManualEditDialog
            edit={manualEdit}
            exerciseCatalog={exerciseCatalog}
            unit={unit}
            busy={busy}
            onChange={(patch) => setManualEdit((m) => ({ ...m, form: { ...m.form, ...patch } }))}
            onClose={() => setManualEdit(null)}
            onSave={handleManualSave}
            onRemove={manualEdit.isNew ? null : handleManualRemove}
            workoutLabel={(() => {
              const w = workouts.find((x) => x.id === manualEdit.workoutId);
              return w ? ('W' + w.week + 'D' + w.day + ' ' + w.name) : '';
            })()}
          />
        )}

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

/**
 * Manual per-exercise editor. Full-screen modal for mobile-friendliness.
 * Edits sets, reps, rest, suggested weight, and (optionally) swaps the
 * exercise to a different one from the catalog.
 */
function ManualEditDialog({ edit, exerciseCatalog, unit, busy, workoutLabel, onChange, onClose, onSave, onRemove }) {
  const f = edit.form;
  const isNew = edit.isNew;
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-start sm:items-center justify-center p-4 overflow-y-auto">
      <div className="card p-5 w-full max-w-lg my-6">
        <div className="flex items-center justify-between mb-3">
          <div>
            <div className="text-xs text-text-muted uppercase tracking-wider">{workoutLabel}</div>
            <h2 className="text-lg font-semibold">{isNew ? 'Add exercise' : 'Edit exercise'}</h2>
          </div>
          <button onClick={onClose} className="text-text-muted hover:text-text" disabled={busy}>
            Close
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="label">Exercise</label>
            <select
              value={f.exercise_id}
              onChange={(e) => onChange({ exercise_id: e.target.value })}
              className="input"
              disabled={busy}
            >
              {exerciseCatalog.map((ex) => (
                <option key={ex.id} value={ex.id}>{ex.name}</option>
              ))}
            </select>
            {!isNew && (
              <p className="text-text-dim text-xs mt-1">
                Changing this will swap the exercise while keeping your prescription.
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label">Sets</label>
              <input
                type="number"
                min="1"
                max="6"
                className="input tabular"
                value={f.sets}
                onChange={(e) => onChange({ sets: e.target.value })}
                disabled={busy}
              />
            </div>
            <div>
              <label className="label">Reps</label>
              <input
                type="text"
                className="input tabular"
                value={f.reps}
                onChange={(e) => onChange({ reps: e.target.value })}
                placeholder="e.g. 8-10"
                disabled={busy}
              />
            </div>
            <div>
              <label className="label">Rest (s)</label>
              <input
                type="number"
                min="30"
                max="240"
                step="15"
                className="input tabular"
                value={f.rest_sec}
                onChange={(e) => onChange({ rest_sec: e.target.value })}
                disabled={busy}
              />
            </div>
          </div>

          <div>
            <label className="label">Suggested weight ({unit}) — optional</label>
            <input
              type="number"
              inputMode="decimal"
              step={unit === 'lb' ? '2.5' : '0.5'}
              className="input tabular"
              value={f.suggested_weight}
              onChange={(e) => onChange({ suggested_weight: e.target.value })}
              placeholder={unit === 'lb' ? 'e.g. 50' : 'e.g. 22.5'}
              disabled={busy}
            />
            <p className="text-text-dim text-xs mt-1">
              Used to prefill the weight input on your first attempt. Leave empty for bodyweight or band work.
            </p>
          </div>

          <div>
            <label className="label">Notes (optional)</label>
            <input
              type="text"
              className="input"
              value={f.notes}
              onChange={(e) => onChange({ notes: e.target.value })}
              placeholder="e.g. slow eccentric, or a coaching cue"
              disabled={busy}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-4 mt-4 border-t border-border-subtle">
          {onRemove && (
            <button
              onClick={onRemove}
              className="text-sm text-danger hover:underline"
              disabled={busy}
            >
              Remove exercise
            </button>
          )}
          <div className="flex-1" />
          <button onClick={onClose} className="btn-secondary" disabled={busy}>
            Cancel
          </button>
          <button onClick={onSave} className="btn-primary" disabled={busy || !f.exercise_id}>
            {busy ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
