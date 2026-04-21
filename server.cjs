var express = require('express');
var path = require('path');
var cookieParser = require('cookie-parser');
var Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');
var pkg = require('./package.json');
var cfAccess = require('./cf-access.cjs');
var supaAdmin = require('./supabase-admin.cjs');

var app = express();
var PORT = process.env.PORT || 8080;
var MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';

app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// ---------------------------------------------------------------------------
// Health check - no auth required so Railway and uptime pings work
// ---------------------------------------------------------------------------
app.get('/api/health', function (req, res) {
  res.json({
    status: 'ok',
    version: pkg.version,
    name: pkg.name,
    model: MODEL,
    uptime: process.uptime(),
    anthropic_configured: Boolean(process.env.ANTHROPIC_API_KEY),
    cf_access_configured: Boolean(process.env.CF_ACCESS_TEAM_DOMAIN && process.env.CF_ACCESS_AUD),
    supabase_admin_configured: supaAdmin.isConfigured(),
    dev_bypass: Boolean(process.env.CF_ACCESS_DEV_BYPASS_EMAIL)
  });
});

// ---------------------------------------------------------------------------
// GET /api/me
// The client calls this on load. We validate the CF Access JWT, ensure
// a Supabase user exists for that email, mint a fresh session, return
// tokens the client feeds into supabase-js via setSession().
// ---------------------------------------------------------------------------
app.get('/api/me', cfAccess.requireCfAccess, async function (req, res) {
  try {
    if (!supaAdmin.isConfigured()) {
      return res.status(500).json({
        error: 'supabase_admin_not_configured',
        message: 'Set SUPABASE_SERVICE_ROLE_KEY (and VITE_SUPABASE_* vars) on the server'
      });
    }

    var email = req.cfAccess.email;
    var user = await supaAdmin.ensureUser(email);

    // Fire-and-forget profile upsert (doesn't block response)
    supaAdmin.upsertProfileIdentity(user.id, email).catch(function (err) {
      console.warn('[me] profile upsert failed', err.message);
    });

    var tokens = await supaAdmin.issueSessionTokens(email);

    res.json({
      user_id: user.id,
      email: email,
      supabase: {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_in: tokens.expires_in,
        expires_at: tokens.expires_at
      },
      app: {
        name: 'LiftCast',
        version: pkg.version
      }
    });
  } catch (err) {
    console.error('[me] error', err);
    res.status(500).json({
      error: 'me_error',
      message: err.message || 'Failed to establish session'
    });
  }
});

// ---------------------------------------------------------------------------
// Auth middleware for AI endpoints.
// v1.4: now requires CF Access + extracts Supabase user by email.
// ---------------------------------------------------------------------------
async function requireUser(req, res, next) {
  cfAccess.requireCfAccess(req, res, async function cfNext() {
    try {
      if (!supaAdmin.isConfigured()) {
        return res.status(500).json({
          error: 'server_misconfigured',
          message: 'Supabase admin not configured'
        });
      }
      var email = req.cfAccess.email;
      var user = await supaAdmin.ensureUser(email);
      req.user = { id: user.id, email: email };
      next();
    } catch (err) {
      console.error('[auth] user lookup failed', err);
      res.status(500).json({ error: 'auth_error', message: err.message });
    }
  });
}

// ---------------------------------------------------------------------------
// POST /api/ai/generate-plan
// Same as v1.1 - generates a structured workout plan via Claude tool_use.
// ---------------------------------------------------------------------------
app.post('/api/ai/generate-plan', requireUser, async function (req, res) {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({
        error: 'anthropic_not_configured',
        message: 'ANTHROPIC_API_KEY is not set on the server'
      });
    }

    var body = req.body || {};
    var goals = body.goals || {};
    var baseline = body.baseline || {};
    var weeks = Math.max(1, Math.min(12, parseInt(body.weeks || 4, 10)));
    var sessionsPerWeek = Math.max(2, Math.min(6, parseInt(body.sessions_per_week || 4, 10)));
    var sessionMinutes = Math.max(20, Math.min(120, parseInt(body.session_minutes || 45, 10)));
    var equipment = Array.isArray(body.equipment) ? body.equipment : ['dumbbell', 'bench', 'band', 'bodyweight'];
    var exercises = Array.isArray(body.exercises) ? body.exercises : [];

    if (exercises.length < 5) {
      return res.status(400).json({
        error: 'not_enough_exercises',
        message: 'Client must send an exercise list with at least 5 entries'
      });
    }

    var exerciseSummary = exercises.map(function (ex) {
      return '- ' + ex.id + ' | ' + ex.name +
        ' | category:' + ex.category +
        ' | muscles:' + (ex.muscle_groups || []).join(',') +
        ' | equipment:' + (ex.equipment || []).join(',') +
        (ex.is_compound ? ' | compound' : '');
    }).join('\n');

    // --- Build baseline section only if provided ---
    var baselineText = '';
    if (baseline && Object.keys(baseline).length > 0) {
      var dbMax = baseline.dumbbell_max_kg;
      var dbMaxLb = dbMax ? Math.round(dbMax * 2.20462) : null;
      baselineText = '\nSTRENGTH BASELINE (tailor intensity to this):\n' +
        '- Overall lifting experience: ' + (baseline.experience || 'unspecified') + '\n' +
        '- Upper body strength: ' + (baseline.strength_upper || 'unspecified') + '\n' +
        '- Lower body strength: ' + (baseline.strength_lower || 'unspecified') + '\n' +
        '- Core strength: ' + (baseline.strength_core || 'unspecified') + '\n' +
        (dbMax ? '- Heaviest dumbbell pair available: ' + dbMax.toFixed(1) + ' kg (' + dbMaxLb + ' lb) each\n' : '') +
        (baseline.injuries ? '- Injuries / limitations: ' + baseline.injuries + '\n' : '') +
        'Use these to calibrate starting difficulty:\n' +
        '  * weak/returning/novice: lower volume (2-3 sets), higher reps (10-15), longer rest, bodyweight regressions where appropriate\n' +
        '  * beginner/intermediate: standard volume (3 sets), moderate reps (8-12)\n' +
        '  * strong/advanced: higher volume (3-4 sets), can include lower rep ranges (5-8) for compounds\n' +
        'If user reports injuries or a weak area, avoid aggressive exercises for that region.\n';
    }

    var prompt =
      'You are an experienced strength & conditioning coach designing a workout plan.\n\n' +
      'USER PROFILE:\n' +
      '- Current weight: ' + (goals.weight_kg || 'unspecified') + ' kg\n' +
      '- Goal weight: ' + (goals.goal_weight_kg || 'unspecified') + ' kg\n' +
      '- Primary goal: ' + (goals.primary || 'fat_loss') + '\n' +
      '- Secondary goal: ' + (goals.secondary || 'strength_retention') + '\n' +
      '- Equipment available: ' + equipment.join(', ') + '\n' +
      '- Sessions per week: ' + sessionsPerWeek + '\n' +
      '- Target session length: ~' + sessionMinutes + ' minutes\n' +
      '- Plan length: ' + weeks + ' weeks\n' +
      baselineText + '\n' +
      'AVAILABLE EXERCISES (use ONLY these exact IDs):\n' +
      exerciseSummary + '\n\n' +
      'Design a ' + weeks + '-week plan with ' + sessionsPerWeek + ' distinct workouts per week. ' +
      'Balance muscle groups across the week, leading with compound movements. ' +
      'Include progressive overload across weeks. Do NOT bake progression into suggested_weight_kg itself — keep the suggested weight the same across weeks so the user can ramp by reps/sets or override as they go. Instead, progress by adding reps or sets across weeks. ' +
      'Each workout should fit in the target session length assuming ~2 minutes per set including rest. ' +
      'For rep ranges, use strings like "8-10" or "12-15". Rest in seconds (60-180). ' +
      'STARTING WEIGHTS: if the baseline includes dumbbell_max and self-rated strength, propose a suggested_weight_kg for each weighted exercise. Follow these rules:\n' +
      '  * Omit suggested_weight_kg entirely for bodyweight, band-only, or time-based exercises.\n' +
      '  * For dumbbell exercises, propose a weight in kg that is realistic given the user\'s dumbbell_max and strength rating. Never exceed their dumbbell_max.\n' +
      '  * Compound lifts with two dumbbells (bench, row, goblet squat): start around 50-65% of their dumbbell_max for intermediate, 35-50% for beginner/weak, 65-80% for strong/advanced.\n' +
      '  * Isolation / accessory lifts (curls, lateral raises, etc.): start meaningfully lighter — typically 25-40% of dumbbell_max.\n' +
      '  * Round to realistic increments: kg should be a multiple of 2.5 (i.e. 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5...).\n' +
      '  * Be conservative on novice/returning users. It is far better to suggest a weight that feels too easy for one session than to injure someone on day one.\n' +
      '  * If baseline is not provided, omit all suggested_weight_kg values.\n' +
      'Call the create_workout_plan tool with your plan.';

    var client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    var planTool = {
      name: 'create_workout_plan',
      description: 'Submit the structured workout plan for the user',
      input_schema: {
        type: 'object',
        required: ['plan_name', 'description', 'workouts'],
        properties: {
          plan_name: { type: 'string', description: 'A short, descriptive name for the plan (under 40 chars)' },
          description: { type: 'string', description: 'One or two sentences describing the plan focus' },
          workouts: {
            type: 'array',
            items: {
              type: 'object',
              required: ['week', 'day', 'name', 'exercises'],
              properties: {
                week: { type: 'integer', minimum: 1 },
                day: { type: 'integer', minimum: 1, maximum: 7 },
                name: { type: 'string', description: 'Workout name, e.g. "Upper Body A"' },
                estimated_minutes: { type: 'integer' },
                exercises: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['exercise_id', 'sets', 'reps', 'rest_sec'],
                    properties: {
                      exercise_id: { type: 'string', description: 'Must match one of the provided exercise IDs exactly' },
                      sets: { type: 'integer', minimum: 1, maximum: 6 },
                      reps: { type: 'string', description: 'Rep range like "8-10" or time like "30s"' },
                      rest_sec: { type: 'integer', minimum: 30, maximum: 240 },
                      notes: { type: 'string' },
                      suggested_weight_kg: {
                        type: 'number',
                        description: 'Optional starting weight in kilograms for this exercise. Based on user baseline. Omit for bodyweight or band exercises, or when uncertain.'
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    };

    var response = await client.messages.create({
      model: MODEL,
      max_tokens: 32000,
      tools: [planTool],
      tool_choice: { type: 'tool', name: 'create_workout_plan' },
      messages: [{ role: 'user', content: prompt }]
    });

    var toolUse = (response.content || []).find(function (b) {
      return b.type === 'tool_use' && b.name === 'create_workout_plan';
    });

    if (!toolUse) {
      console.error('[ai] no tool_use block in response');
      return res.status(502).json({ error: 'ai_parse_failed', message: 'Model did not return a tool_use block' });
    }

    var plan = toolUse.input;

    // Detect truncated responses. If the AI hit max_tokens mid-generation,
    // the tool_use input is parsed up to the last complete field. For a
    // large plan with many workouts, that commonly drops the workouts array
    // entirely. Fail loud rather than saving an empty plan.
    var workoutCount = Array.isArray(plan.workouts) ? plan.workouts.length : 0;
    var stopReason = response.stop_reason || '';
    if (workoutCount === 0) {
      console.error('[ai] plan returned with zero workouts; stop_reason=' + stopReason +
        ' output_tokens=' + (response.usage && response.usage.output_tokens));
      return res.status(502).json({
        error: 'ai_empty_plan',
        message: 'The AI response completed but contained no workouts. ' +
          (stopReason === 'max_tokens'
            ? 'The plan was too large for the token budget. Try fewer weeks or sessions per week.'
            : 'Try again, or reduce plan size (weeks × sessions per week).'),
        stop_reason: stopReason,
        usage: response.usage
      });
    }
    if (stopReason === 'max_tokens') {
      console.warn('[ai] plan hit max_tokens; may be truncated. workouts=' + workoutCount);
    }

    var validIds = {};
    exercises.forEach(function (ex) { validIds[ex.id] = true; });
    var invalidIds = [];
    (plan.workouts || []).forEach(function (w) {
      (w.exercises || []).forEach(function (e) {
        if (!validIds[e.exercise_id]) invalidIds.push(e.exercise_id);
      });
    });

    res.json({
      plan: plan,
      invalid_exercise_ids: invalidIds,
      stop_reason: stopReason,
      workout_count: workoutCount,
      model: MODEL,
      usage: response.usage
    });
  } catch (err) {
    console.error('[ai] generate-plan error', err);
    res.status(500).json({ error: 'ai_error', message: err.message || 'Plan generation failed' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/ai/adapt-plan
// Reviews performance from a completed window and proposes adjustments to
// UPCOMING workouts. (Unchanged from v1.2 except the auth middleware.)
// ---------------------------------------------------------------------------
app.post('/api/ai/adapt-plan', requireUser, async function (req, res) {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({
        error: 'anthropic_not_configured',
        message: 'ANTHROPIC_API_KEY is not set on the server'
      });
    }

    var body = req.body || {};
    var plan = body.plan || {};
    var upcoming = Array.isArray(body.upcoming_workouts) ? body.upcoming_workouts : [];
    var report = body.weekly_report || null;
    var catalog = Array.isArray(body.exercise_catalog) ? body.exercise_catalog : [];

    if (upcoming.length === 0) {
      return res.status(400).json({
        error: 'no_upcoming_workouts',
        message: 'Nothing left to adjust - plan is complete'
      });
    }
    if (!report) {
      return res.status(400).json({
        error: 'no_performance_data',
        message: 'Need at least one completed week of sessions before adapting'
      });
    }

    var goals = plan.goals || {};
    var upcomingText = upcoming.map(function (w) {
      var lines = '  W' + w.week + 'D' + w.day + ' ' + w.name + ' (workout_id=' + w.id + '):\n';
      (w.exercises || []).forEach(function (e) {
        lines += '    - [' + e.exercise_id + '] ' + e.sets + ' x ' + e.reps +
          ' @ ' + (e.rest_sec || 90) + 's rest' +
          (e.notes ? ' (' + e.notes + ')' : '') + '\n';
      });
      return lines;
    }).join('\n');

    var reportText = 'Week ' + report.week + ' (' + report.sessions_completed + '/' + report.workouts_in_week + ' sessions done):\n';
    (report.exercises || []).forEach(function (entry) {
      var s = entry.summary || {};
      reportText += '  [' + entry.exercise_id + '] target ' + entry.target_sets + ' x ' + entry.target_reps;
      if (s.completed_sets > 0) {
        reportText += '\n    actual: ' + s.completed_sets + ' sets, reps [' + (s.reps || []).join(', ') + ']';
        if (s.avg_weight_kg != null) {
          reportText += ' @ avg ' + s.avg_weight_kg + 'kg (last ' + s.last_weight_kg + 'kg)';
        }
        var activeBreakdown = Object.keys(s.breakdown || {}).filter(function (k) { return s.breakdown[k] > 0; });
        if (activeBreakdown.length > 0) {
          reportText += '\n    breakdown: ' + activeBreakdown.map(function (k) { return k + ':' + s.breakdown[k]; }).join(', ');
        }
      } else {
        reportText += '\n    actual: NOT DONE';
      }
      reportText += '\n';
    });

    var catalogText = catalog.slice(0, 200).map(function (ex) {
      return '- ' + ex.id + ' | ' + ex.name +
        ' | ' + ex.category +
        ' | muscles:' + (ex.muscle_groups || []).join(',') +
        (ex.is_compound ? ' | compound' : '');
    }).join('\n');

    var prompt =
      'You are an experienced strength coach adjusting a workout plan based on the user\'s actual performance.\n\n' +
      'USER PROFILE:\n' +
      '- Weight: ' + (goals.weight_kg || 'unspecified') + ' kg, goal ' + (goals.goal_weight_kg || 'unspecified') + ' kg\n' +
      '- Primary: ' + (goals.primary || 'fat_loss') + ', secondary: ' + (goals.secondary || 'strength_retention') + '\n\n' +
      'PERFORMANCE FROM LAST COMPLETED WEEK:\n' + reportText + '\n\n' +
      'UPCOMING WORKOUTS (adjust these):\n' + upcomingText + '\n\n' +
      'AVAILABLE EXERCISES (for swaps - use exact IDs):\n' + catalogText + '\n\n' +
      'Apply PROGRESSIVE OVERLOAD where the data supports it. Guiding rules:\n' +
      '- "crushed" consistently (reps beat top+2): bump top of rep range by 2, or add a set on isolation work\n' +
      '- "hit" top of range consistently: bump rep range up by 1 (e.g. 8-10 becomes 9-11)\n' +
      '- "close" but inside range: keep prescription, maybe tighten lower bound\n' +
      '- "struggled" or "missed" multiple times: keep same prescription (they need another week) OR swap to an easier variant from the catalog\n' +
      '- "NOT DONE" (skipped): consider swapping to a simpler movement or removing it\n' +
      '- Only change rest times when there is a clear reason; otherwise leave alone\n' +
      '- Be conservative. Change 3-6 exercises total, not everything.\n' +
      '- Only propose changes backed by the data. If something looks on-track, leave it.\n\n' +
      'Call the propose_adjustments tool with your changes. Each change must reference a real workout_id from the upcoming list and a real exercise_id from that workout.';

    var client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    var adjustTool = {
      name: 'propose_adjustments',
      description: 'Submit proposed plan adjustments based on user performance',
      input_schema: {
        type: 'object',
        required: ['summary', 'adjustments'],
        properties: {
          summary: { type: 'string' },
          adjustments: {
            type: 'array',
            items: {
              type: 'object',
              required: ['workout_id', 'exercise_id', 'action', 'reason'],
              properties: {
                workout_id: { type: 'string' },
                exercise_id: { type: 'string' },
                action: {
                  type: 'string',
                  enum: ['update_prescription', 'swap_exercise', 'remove']
                },
                new_prescription: {
                  type: 'object',
                  properties: {
                    sets: { type: 'integer', minimum: 1, maximum: 6 },
                    reps: { type: 'string' },
                    rest_sec: { type: 'integer', minimum: 30, maximum: 240 },
                    notes: { type: 'string' }
                  }
                },
                swap_to_exercise_id: { type: 'string' },
                reason: { type: 'string' }
              }
            }
          }
        }
      }
    };

    var response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      tools: [adjustTool],
      tool_choice: { type: 'tool', name: 'propose_adjustments' },
      messages: [{ role: 'user', content: prompt }]
    });

    var toolUse = (response.content || []).find(function (b) {
      return b.type === 'tool_use' && b.name === 'propose_adjustments';
    });
    if (!toolUse) {
      return res.status(502).json({ error: 'ai_parse_failed', message: 'Model did not return a tool_use block' });
    }

    var upcomingById = {};
    upcoming.forEach(function (w) { upcomingById[w.id] = w; });
    var catalogIds = {};
    catalog.forEach(function (ex) { catalogIds[ex.id] = true; });

    var validated = [];
    var dropped = [];
    (toolUse.input.adjustments || []).forEach(function (adj) {
      var w = upcomingById[adj.workout_id];
      if (!w) { dropped.push({ adj: adj, reason: 'unknown workout_id' }); return; }
      var found = (w.exercises || []).find(function (e) { return e.exercise_id === adj.exercise_id; });
      if (!found) { dropped.push({ adj: adj, reason: 'exercise not in workout' }); return; }
      if (adj.action === 'swap_exercise' && !catalogIds[adj.swap_to_exercise_id]) {
        dropped.push({ adj: adj, reason: 'swap target not in catalog' });
        return;
      }
      adj.before = {
        sets: found.sets,
        reps: found.reps,
        rest_sec: found.rest_sec,
        notes: found.notes || ''
      };
      adj.workout_label = 'W' + w.week + 'D' + w.day + ' ' + w.name;
      validated.push(adj);
    });

    res.json({
      summary: toolUse.input.summary,
      adjustments: validated,
      dropped: dropped,
      model: MODEL,
      usage: response.usage
    });
  } catch (err) {
    console.error('[ai] adapt-plan error', err);
    res.status(500).json({ error: 'ai_error', message: err.message || 'Adaptation failed' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/ai/edit-plan   (v1.5)
// Conversational plan editor. User describes what they want changed in free
// text; AI returns a revised plan. Unlike adapt-plan which nudges upcoming
// workouts from performance data, this is direct user intent — "swap
// bulgarian split squats for reverse lunges in week 3", "cut volume 20%",
// "I injured my shoulder, replace anything overhead".
// ---------------------------------------------------------------------------
app.post('/api/ai/edit-plan', requireUser, async function (req, res) {
  try {
    if (!process.env.ANTHROPIC_API_KEY) {
      return res.status(503).json({
        error: 'anthropic_not_configured',
        message: 'ANTHROPIC_API_KEY is not set on the server'
      });
    }

    var body = req.body || {};
    var plan = body.plan || {};
    var instruction = (body.instruction || '').trim();
    var catalog = Array.isArray(body.exercise_catalog) ? body.exercise_catalog : [];

    if (!instruction) {
      return res.status(400).json({
        error: 'missing_instruction',
        message: 'Tell us what you want changed'
      });
    }
    if (!plan || !plan.id || !Array.isArray(plan.workouts)) {
      return res.status(400).json({
        error: 'missing_plan',
        message: 'A valid plan payload with workouts is required'
      });
    }
    if (catalog.length < 5) {
      return res.status(400).json({
        error: 'missing_catalog',
        message: 'Need the exercise catalog for swaps'
      });
    }

    var goals = plan.goals || {};

    // Compact the current plan down so the model can rewrite it.
    var planText = (plan.workouts || []).map(function (w) {
      var header = '  W' + w.week + 'D' + w.day + ' "' + w.name + '" (workout_id=' + w.id + ')';
      var exLines = (w.exercises || []).map(function (e) {
        var suggested = (e.suggested_weight_kg != null) ? ' suggested ' + e.suggested_weight_kg + 'kg' : '';
        return '    - [' + e.exercise_id + '] ' + e.sets + 'x' + e.reps + ' @ ' + (e.rest_sec || 90) + 's' + suggested +
          (e.notes ? ' (' + e.notes + ')' : '');
      });
      return header + '\n' + exLines.join('\n');
    }).join('\n\n');

    var catalogText = catalog.slice(0, 200).map(function (ex) {
      return '- ' + ex.id + ' | ' + ex.name +
        ' | ' + ex.category +
        ' | muscles:' + (ex.muscle_groups || []).join(',') +
        ' | equipment:' + (ex.equipment || []).join(',') +
        (ex.is_compound ? ' | compound' : '');
    }).join('\n');

    var prompt =
      'You are an experienced strength coach editing a user\'s workout plan based on their direct request.\n\n' +
      'USER PROFILE:\n' +
      '- Weight: ' + (goals.weight_kg || 'unspecified') + ' kg, goal ' + (goals.goal_weight_kg || 'unspecified') + ' kg\n' +
      '- Primary: ' + (goals.primary || 'fat_loss') + ', secondary: ' + (goals.secondary || 'strength_retention') + '\n\n' +
      'CURRENT PLAN:\n' + planText + '\n\n' +
      'AVAILABLE EXERCISES (for swaps - use exact IDs):\n' + catalogText + '\n\n' +
      'USER REQUEST:\n"' + instruction + '"\n\n' +
      'Interpret the request, then propose specific changes. Follow these rules:\n' +
      '- Only change what the user asked about. If they said "week 3", only touch week 3. If they said "swap X for Y", only change X.\n' +
      '- If the user asks to change weights, adjust suggested_weight_kg on the affected exercises. Round kg to multiples of 2.5.\n' +
      '- If the user describes an injury or limitation, remove or swap any exercise that would aggravate it across the WHOLE plan, not just one week.\n' +
      '- If the user asks for "less volume", "easier", or "lighter": reduce sets, reps, or weights but preserve overall shape.\n' +
      '- If the user asks for "more volume", "harder", or "heavier": increase sets or weights but stay realistic.\n' +
      '- If the request is ambiguous or would require you to guess heavily, explain what you assumed in summary.\n' +
      '- Do not rewrite the whole plan. Propose targeted edits.\n' +
      'Call the propose_edits tool with your changes. Each edit must reference a real workout_id and (for exercise-level edits) a real exercise_id in that workout.';

    var client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

    var editTool = {
      name: 'propose_edits',
      description: 'Submit targeted edits to the user\'s plan',
      input_schema: {
        type: 'object',
        required: ['summary', 'edits'],
        properties: {
          summary: {
            type: 'string',
            description: 'Plain-English summary of what you changed and why. 1-3 sentences. Also mention anything you chose to leave alone if unclear.'
          },
          edits: {
            type: 'array',
            items: {
              type: 'object',
              required: ['workout_id', 'action'],
              properties: {
                workout_id: { type: 'string' },
                exercise_id: {
                  type: 'string',
                  description: 'Required for update_exercise, swap_exercise, remove_exercise. Omit for add_exercise.'
                },
                action: {
                  type: 'string',
                  enum: ['update_exercise', 'swap_exercise', 'remove_exercise', 'add_exercise']
                },
                new_prescription: {
                  type: 'object',
                  description: 'For update_exercise or add_exercise. Provide the final state you want.',
                  properties: {
                    sets: { type: 'integer', minimum: 1, maximum: 6 },
                    reps: { type: 'string' },
                    rest_sec: { type: 'integer', minimum: 30, maximum: 240 },
                    notes: { type: 'string' },
                    suggested_weight_kg: { type: 'number' }
                  }
                },
                swap_to_exercise_id: {
                  type: 'string',
                  description: 'For swap_exercise only. Must be a valid ID from the catalog.'
                },
                new_exercise: {
                  type: 'object',
                  description: 'For add_exercise only. Must reference a valid exercise_id from catalog.',
                  properties: {
                    exercise_id: { type: 'string' },
                    sets: { type: 'integer', minimum: 1, maximum: 6 },
                    reps: { type: 'string' },
                    rest_sec: { type: 'integer', minimum: 30, maximum: 240 },
                    notes: { type: 'string' },
                    suggested_weight_kg: { type: 'number' }
                  }
                },
                reason: { type: 'string' }
              }
            }
          }
        }
      }
    };

    var response = await client.messages.create({
      model: MODEL,
      max_tokens: 16000,
      tools: [editTool],
      tool_choice: { type: 'tool', name: 'propose_edits' },
      messages: [{ role: 'user', content: prompt }]
    });

    var toolUse = (response.content || []).find(function (c) { return c.type === 'tool_use'; });
    if (!toolUse || !toolUse.input) {
      return res.status(502).json({
        error: 'ai_empty_response',
        message: 'AI did not return any edits',
        stop_reason: response.stop_reason
      });
    }

    // Validate: every edit references a real workout_id, and exercise-level
    // edits reference a real exercise_id within that workout. Drop invalid.
    var edits = Array.isArray(toolUse.input.edits) ? toolUse.input.edits : [];
    var validated = [];
    var dropped = [];
    var catalogIds = new Set(catalog.map(function (c) { return c.id; }));

    edits.forEach(function (edit) {
      var w = (plan.workouts || []).find(function (x) { return x.id === edit.workout_id; });
      if (!w) {
        dropped.push({ edit: edit, reason: 'workout_id not in plan' });
        return;
      }
      if (edit.action === 'swap_exercise' && !catalogIds.has(edit.swap_to_exercise_id)) {
        dropped.push({ edit: edit, reason: 'swap_to_exercise_id not in catalog' });
        return;
      }
      if (edit.action === 'add_exercise') {
        if (!edit.new_exercise || !catalogIds.has(edit.new_exercise.exercise_id)) {
          dropped.push({ edit: edit, reason: 'new_exercise.exercise_id not in catalog' });
          return;
        }
      } else if (edit.action !== 'add_exercise') {
        // update/swap/remove all need a real exercise_id on the workout
        var ex = (w.exercises || []).find(function (e) { return e.exercise_id === edit.exercise_id; });
        if (!ex) {
          dropped.push({ edit: edit, reason: 'exercise_id not in workout' });
          return;
        }
        edit.before = {
          sets: ex.sets,
          reps: ex.reps,
          rest_sec: ex.rest_sec,
          notes: ex.notes || '',
          suggested_weight_kg: ex.suggested_weight_kg || null
        };
      }
      edit.workout_label = 'W' + w.week + 'D' + w.day + ' ' + w.name;
      validated.push(edit);
    });

    res.json({
      summary: toolUse.input.summary,
      edits: validated,
      dropped: dropped,
      model: MODEL,
      usage: response.usage
    });
  } catch (err) {
    console.error('[ai] edit-plan error', err);
    res.status(500).json({ error: 'ai_error', message: err.message || 'Edit failed' });
  }
});

// ---------------------------------------------------------------------------
// Public config endpoint (client still needs the Supabase URL + anon key
// to construct its supabase-js client; those are safe to expose).
// ---------------------------------------------------------------------------
app.get('/api/config', function (req, res) {
  res.json({
    supabaseUrl: process.env.VITE_SUPABASE_URL || '',
    supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY || '',
    appName: 'LiftCast',
    version: pkg.version
  });
});

// ---------------------------------------------------------------------------
// Static frontend
// ---------------------------------------------------------------------------
var DIST_DIR = path.join(__dirname, 'dist');
app.use(express.static(DIST_DIR, {
  maxAge: '1h',
  setHeaders: function (res, filePath) {
    if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.get(/^\/(?!api\/).*/, function (req, res) {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

app.listen(PORT, function () {
  console.log('LiftCast v' + pkg.version + ' listening on port ' + PORT);
  console.log('Anthropic: ' + (process.env.ANTHROPIC_API_KEY ? 'configured (' + MODEL + ')' : 'NOT configured'));
  console.log('CF Access: ' + (process.env.CF_ACCESS_TEAM_DOMAIN && process.env.CF_ACCESS_AUD ? 'configured' : 'NOT configured'));
  if (process.env.CF_ACCESS_DEV_BYPASS_EMAIL) {
    console.log('!! DEV BYPASS ACTIVE: simulating user ' + process.env.CF_ACCESS_DEV_BYPASS_EMAIL);
  }
  console.log('Supabase admin: ' + (supaAdmin.isConfigured() ? 'configured' : 'NOT configured'));
});
