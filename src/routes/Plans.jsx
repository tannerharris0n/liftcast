import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { listPlans, savePlan, setActivePlan, deletePlan, listExercises } from '../lib/data.js';
import { generatePlan } from '../lib/api.js';
import { getWeightUnit, displayToKg } from '../lib/units.js';

function PlanRow({ plan, onActivate, onDelete, onOpen }) {
  return (
    <div className={`card p-4 flex items-center justify-between gap-4 ${plan.is_active ? 'border-accent/50' : ''}`}>
      <button onClick={() => onOpen(plan.id)} className="flex-1 min-w-0 text-left">
        <div className="flex items-center gap-2 mb-1">
          <div className="font-semibold truncate">{plan.name}</div>
          {plan.is_active && <span className="text-xs text-accent font-medium uppercase tracking-wide">Active</span>}
        </div>
        <div className="text-text-muted text-sm truncate">{plan.description}</div>
        <div className="text-text-dim text-xs mt-1">
          {plan.weeks}w · {plan.sessions_per_week}x/wk · {plan.generated_by}
        </div>
      </button>
      <div className="flex items-center gap-2 shrink-0">
        {!plan.is_active && (
          <button className="btn-secondary text-sm py-1.5" onClick={() => onActivate(plan.id)}>
            Activate
          </button>
        )}
        <button className="text-text-muted hover:text-danger text-sm" onClick={() => onDelete(plan)}>
          Delete
        </button>
      </div>
    </div>
  );
}

export default function Plans() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showWizard, setShowWizard] = useState(false);

  const reload = async () => {
    const p = await listPlans(user.id);
    setPlans(p);
  };

  useEffect(() => {
    if (!user) return;
    reload().finally(() => setLoading(false));
  }, [user]);

  async function handleActivate(id) {
    await setActivePlan(user.id, id);
    reload();
  }
  async function handleDelete(plan) {
    if (!confirm('Delete "' + plan.name + '"? This also removes its workouts.')) return;
    await deletePlan(plan.id);
    reload();
  }
  function handleOpen(id) {
    navigate('/plans/' + id);
  }

  return (
    <div className="min-h-screen p-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-text-muted hover:text-text">&larr;</Link>
            <div>
              <div className="text-xs text-text-muted uppercase tracking-wider">Plans</div>
              <h1 className="text-2xl font-bold tracking-tight">Your workout plans</h1>
            </div>
          </div>
          {!showWizard && (
            <button onClick={() => setShowWizard(true)} className="btn-primary">
              Generate new
            </button>
          )}
        </header>

        {showWizard && (
          <GeneratorWizard
            onClose={() => setShowWizard(false)}
            onSaved={() => { setShowWizard(false); reload(); }}
          />
        )}

        {!showWizard && (
          <>
            {loading ? (
              <div className="text-text-muted text-sm">Loading...</div>
            ) : plans.length === 0 ? (
              <div className="card p-8 text-center">
                <p className="text-text-muted mb-4">No plans yet. Generate your first one above.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {plans.map((p) => (
                  <PlanRow key={p.id} plan={p} onActivate={handleActivate} onDelete={handleDelete} onOpen={handleOpen} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function GeneratorWizard({ onClose, onSaved }) {
  const { user } = useAuth();
  const [unit] = useState(() => getWeightUnit());
  const [form, setForm] = useState({
    // Display values in user's preferred unit; converted to kg on submit
    weight: '',
    goal_weight: '',
    primary: 'fat_loss',
    secondary: 'strength_retention',
    weeks: 4,
    sessions_per_week: 4,
    session_minutes: 45,
    equipment: { dumbbell: true, bench: true, band: true, bodyweight: true },
    // Strength baseline - the "how strong are you right now" self-assessment
    experience: 'novice',
    dumbbell_max: '', // heaviest pair of dumbbells user owns, in their display unit
    strength_upper: 'intermediate',
    strength_lower: 'intermediate',
    strength_core: 'intermediate',
    injuries: ''
  });
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);

  function update(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }
  function toggleEquipment(key) {
    setForm((f) => ({ ...f, equipment: { ...f.equipment, [key]: !f.equipment[key] } }));
  }

  async function handleGenerate() {
    setBusy(true);
    setError(null);
    try {
      const equipment = Object.keys(form.equipment).filter((k) => form.equipment[k]);
      const exercises = await listExercises({ equipment });
      if (exercises.length < 10) {
        throw new Error('Not enough exercises match the selected equipment. Add more equipment options.');
      }
      // Convert display values to kg for storage
      const weightKg = displayToKg(form.weight, unit);
      const goalKg = displayToKg(form.goal_weight, unit);
      const dbMaxKg = displayToKg(form.dumbbell_max, unit);
      const payload = {
        goals: {
          weight_kg: weightKg,
          goal_weight_kg: goalKg,
          primary: form.primary,
          secondary: form.secondary
        },
        weeks: Number(form.weeks),
        sessions_per_week: Number(form.sessions_per_week),
        session_minutes: Number(form.session_minutes),
        equipment,
        baseline: {
          experience: form.experience,
          dumbbell_max_kg: dbMaxKg,
          strength_upper: form.strength_upper,
          strength_lower: form.strength_lower,
          strength_core: form.strength_core,
          injuries: form.injuries.trim() || null,
          unit_preference: unit
        },
        exercises: exercises.map((e) => ({
          id: e.id,
          name: e.name,
          category: e.category,
          muscle_groups: e.muscle_groups,
          equipment: e.equipment,
          is_compound: e.is_compound
        }))
      };
      const result = await generatePlan(payload);
      setPreview({ ...result, goals: payload.goals, weeks: payload.weeks, sessions_per_week: payload.sessions_per_week, session_minutes: payload.session_minutes });
    } catch (err) {
      setError(err.message || 'Generation failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleSave() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await savePlan(
        user.id,
        {
          name: preview.plan.plan_name,
          description: preview.plan.description,
          weeks: preview.weeks,
          sessions_per_week: preview.sessions_per_week,
          session_minutes: preview.session_minutes,
          goals: preview.goals,
          generated_by: 'ai'
        },
        preview.plan.workouts || []
      );
      onSaved();
    } catch (err) {
      setError(err.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  if (preview) {
    return (
      <div className="card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs text-text-muted uppercase tracking-wider">Preview</div>
            <h2 className="text-2xl font-bold">{preview.plan.plan_name}</h2>
          </div>
          <button className="text-text-muted hover:text-text" onClick={() => setPreview(null)}>
            Discard
          </button>
        </div>
        <p className="text-text-muted">{preview.plan.description}</p>

        <div className="space-y-3 max-h-96 overflow-y-auto">
          {(preview.plan.workouts || []).length === 0 && (
            <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-3 text-sm text-danger">
              <div className="font-semibold mb-1">No workouts returned</div>
              <div>
                The AI generated a plan description but no actual workouts. This usually means
                the plan was too large for one generation.
                {preview.stop_reason === 'max_tokens' && ' (The response hit the token limit.)'}{' '}
                Try a smaller plan: fewer weeks or fewer sessions per week, then regenerate.
              </div>
            </div>
          )}
          {(preview.plan.workouts || []).map((w, i) => (
            <div key={i} className="bg-bg-raised rounded-lg p-3 border border-border-subtle">
              <div className="font-semibold mb-2">
                <span className="text-text-muted">W{w.week}D{w.day}</span> — {w.name}
              </div>
              <div className="space-y-1 text-sm">
                {(w.exercises || []).map((e, j) => (
                  <div key={j} className="flex justify-between text-text-muted">
                    <span className="truncate">{e.exercise_id}</span>
                    <span className="tabular">
                      {e.sets}×{e.reps} <span className="text-text-dim">· {e.rest_sec}s</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {preview.invalid_exercise_ids && preview.invalid_exercise_ids.length > 0 && (
          <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">
            Plan references unknown exercise IDs: {preview.invalid_exercise_ids.join(', ')}
          </div>
        )}

        {error && <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">{error}</div>}

        <div className="flex gap-2 pt-2 border-t border-border-subtle">
          <button className="btn-secondary flex-1" onClick={() => setPreview(null)} disabled={busy}>Regenerate</button>
          <button
            className="btn-primary flex-1"
            onClick={handleSave}
            disabled={busy || (preview.plan.workouts || []).length === 0}
          >
            {busy ? 'Saving...' : 'Save and activate'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold">Generate a plan</h2>
        <button onClick={onClose} className="text-text-muted hover:text-text">Close</button>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Current weight ({unit})</label>
          <input type="number" inputMode="decimal" className="input" value={form.weight} onChange={(e) => update('weight', e.target.value)} placeholder={unit === 'lb' ? 'e.g. 210' : 'e.g. 95'} />
        </div>
        <div>
          <label className="label">Goal weight ({unit})</label>
          <input type="number" inputMode="decimal" className="input" value={form.goal_weight} onChange={(e) => update('goal_weight', e.target.value)} placeholder={unit === 'lb' ? 'e.g. 185' : 'e.g. 85'} />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">Primary goal</label>
          <select className="input" value={form.primary} onChange={(e) => update('primary', e.target.value)}>
            <option value="fat_loss">Fat loss</option>
            <option value="strength">Strength</option>
            <option value="hypertrophy">Muscle growth</option>
            <option value="maintenance">Maintenance</option>
          </select>
        </div>
        <div>
          <label className="label">Secondary goal</label>
          <select className="input" value={form.secondary} onChange={(e) => update('secondary', e.target.value)}>
            <option value="strength_retention">Keep strength</option>
            <option value="hypertrophy">Build muscle</option>
            <option value="conditioning">Conditioning</option>
            <option value="mobility">Mobility</option>
          </select>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div>
          <label className="label">Weeks</label>
          <input type="number" min="2" max="12" className="input tabular" value={form.weeks} onChange={(e) => update('weeks', e.target.value)} />
        </div>
        <div>
          <label className="label">Sessions/week</label>
          <input type="number" min="2" max="6" className="input tabular" value={form.sessions_per_week} onChange={(e) => update('sessions_per_week', e.target.value)} />
        </div>
        <div>
          <label className="label">Minutes/session</label>
          <input type="number" min="20" max="120" step="5" className="input tabular" value={form.session_minutes} onChange={(e) => update('session_minutes', e.target.value)} />
        </div>
      </div>

      <div>
        <label className="label">Equipment available</label>
        <div className="flex flex-wrap gap-2">
          {['dumbbell', 'bench', 'band', 'bodyweight'].map((key) => (
            <button
              type="button"
              key={key}
              onClick={() => toggleEquipment(key)}
              className={`px-3 py-1.5 rounded-lg text-sm border ${
                form.equipment[key]
                  ? 'bg-accent text-bg border-accent font-semibold'
                  : 'bg-bg-alt text-text-muted border-border'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {/* --- Strength baseline section --- */}
      <div className="pt-4 border-t border-border-subtle">
        <div className="mb-3">
          <h3 className="font-semibold">Strength baseline</h3>
          <p className="text-text-muted text-xs mt-1">
            Helps the AI match the starting intensity to where you are. Be honest — easier to push harder later than back off week 1.
          </p>
        </div>

        <div className="mb-4">
          <label className="label">Overall experience lifting</label>
          <select className="input" value={form.experience} onChange={(e) => update('experience', e.target.value)}>
            <option value="returning">Returning after a break (months/years off)</option>
            <option value="novice">Novice — less than 6 months of consistent training</option>
            <option value="intermediate">Intermediate — 6 months to 2 years of consistent training</option>
            <option value="advanced">Advanced — 2+ years of consistent training</option>
          </select>
        </div>

        {form.equipment.dumbbell && (
          <div className="mb-4">
            <label className="label">Heaviest pair of dumbbells you own ({unit})</label>
            <input
              type="number"
              inputMode="decimal"
              className="input"
              value={form.dumbbell_max}
              onChange={(e) => update('dumbbell_max', e.target.value)}
              placeholder={unit === 'lb' ? 'e.g. 50 (lbs each)' : 'e.g. 22.5 (kg each)'}
            />
            <p className="text-text-dim text-xs mt-1">
              Tells the AI what your ceiling is — so it won't prescribe weights you can't load.
            </p>
          </div>
        )}

        <div className="grid sm:grid-cols-3 gap-3 mb-4">
          <div>
            <label className="label text-xs">Upper body</label>
            <select className="input text-sm" value={form.strength_upper} onChange={(e) => update('strength_upper', e.target.value)}>
              <option value="weak">Weak</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="strong">Strong</option>
            </select>
          </div>
          <div>
            <label className="label text-xs">Lower body</label>
            <select className="input text-sm" value={form.strength_lower} onChange={(e) => update('strength_lower', e.target.value)}>
              <option value="weak">Weak</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="strong">Strong</option>
            </select>
          </div>
          <div>
            <label className="label text-xs">Core</label>
            <select className="input text-sm" value={form.strength_core} onChange={(e) => update('strength_core', e.target.value)}>
              <option value="weak">Weak</option>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="strong">Strong</option>
            </select>
          </div>
        </div>

        <div>
          <label className="label">Injuries or limitations (optional)</label>
          <input
            type="text"
            className="input"
            value={form.injuries}
            onChange={(e) => update('injuries', e.target.value)}
            placeholder="e.g. bad left shoulder, avoid overhead pressing"
          />
        </div>
      </div>

      {error && <div className="rounded-lg bg-danger/10 border border-danger/30 px-3 py-2 text-sm text-danger">{error}</div>}

      <div className="pt-2 border-t border-border-subtle">
        <button onClick={handleGenerate} disabled={busy} className="btn-primary w-full">
          {busy ? 'Generating...' : 'Generate plan'}
        </button>
        <p className="text-text-dim text-xs mt-2 text-center">
          Generation typically takes 10-30 seconds.
        </p>
      </div>
    </div>
  );
}
