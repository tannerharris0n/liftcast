var express = require('express');
var path = require('path');
var Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');
var SupabaseClient = require('@supabase/supabase-js');
var pkg = require('./package.json');

var app = express();
var PORT = process.env.PORT || 8080;
var MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6';

app.use(express.json({ limit: '1mb' }));

// ---------------------------------------------------------------------------
// health
// ---------------------------------------------------------------------------
app.get('/api/health', function (req, res) {
  res.json({
    status: 'ok',
    version: pkg.version,
    name: pkg.name,
    model: MODEL,
    uptime: process.uptime(),
    anthropic_configured: Boolean(process.env.ANTHROPIC_API_KEY)
  });
});

// ---------------------------------------------------------------------------
// JWT verification middleware
// Verifies the Supabase access token in Authorization: Bearer <token>
// and attaches req.user = { id, email }.
// ---------------------------------------------------------------------------
function createSupabaseForVerification() {
  var url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  var anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return SupabaseClient.createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

var verifier = createSupabaseForVerification();

async function requireUser(req, res, next) {
  try {
    if (!verifier) {
      return res.status(500).json({ error: 'server_misconfigured', message: 'Supabase env vars missing on server' });
    }
    var auth = req.headers.authorization || '';
    var token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) {
      return res.status(401).json({ error: 'missing_token' });
    }
    var result = await verifier.auth.getUser(token);
    if (result.error || !result.data || !result.data.user) {
      return res.status(401).json({ error: 'invalid_token' });
    }
    req.user = { id: result.data.user.id, email: result.data.user.email };
    next();
  } catch (err) {
    console.error('[auth] verification failed', err);
    res.status(500).json({ error: 'auth_error' });
  }
}

// ---------------------------------------------------------------------------
// POST /api/ai/generate-plan
// Generates a structured workout plan using Claude. The client sends the
// user's profile and the filtered exercise list; the server calls Anthropic
// and returns the structured JSON. The CLIENT writes to Supabase using its
// own auth session, so RLS works as expected.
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
      '- Plan length: ' + weeks + ' weeks\n\n' +
      'AVAILABLE EXERCISES (use ONLY these exact IDs):\n' +
      exerciseSummary + '\n\n' +
      'Design a ' + weeks + '-week plan with ' + sessionsPerWeek + ' distinct workouts per week. ' +
      'Balance muscle groups across the week, leading with compound movements. ' +
      'Include progressive overload across weeks - typically more reps or added sets (not weight, since we don\'t know the user\'s exact numbers). ' +
      'Each workout should fit in the target session length assuming ~2 minutes per set including rest. ' +
      'For rep ranges, use strings like "8-10" or "12-15". Rest in seconds (60-180). ' +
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
                      notes: { type: 'string' }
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
      max_tokens: 8000,
      tools: [planTool],
      tool_choice: { type: 'tool', name: 'create_workout_plan' },
      messages: [{ role: 'user', content: prompt }]
    });

    var toolUse = (response.content || []).find(function (b) {
      return b.type === 'tool_use' && b.name === 'create_workout_plan';
    });

    if (!toolUse) {
      console.error('[ai] no tool_use block in response', JSON.stringify(response, null, 2));
      return res.status(502).json({ error: 'ai_parse_failed', message: 'Model did not return a tool_use block' });
    }

    var plan = toolUse.input;
    var validIds = {};
    exercises.forEach(function (ex) { validIds[ex.id] = true; });
    var invalidIds = [];
    (plan.workouts || []).forEach(function (w) {
      (w.exercises || []).forEach(function (e) {
        if (!validIds[e.exercise_id]) invalidIds.push(e.exercise_id);
      });
    });

    if (invalidIds.length > 0) {
      console.warn('[ai] plan references unknown exercise ids:', invalidIds);
    }

    res.json({
      plan: plan,
      invalid_exercise_ids: invalidIds,
      model: MODEL,
      usage: response.usage
    });
  } catch (err) {
    console.error('[ai] generate-plan error', err);
    res.status(500).json({
      error: 'ai_error',
      message: err.message || 'Plan generation failed'
    });
  }
});

// ---------------------------------------------------------------------------
// POST /api/ai/adapt-plan
// Reviews performance from a completed window and proposes adjustments to
// UPCOMING workouts. Client sends the plan, upcoming workouts, a performance
// report, and the filtered exercise catalog. Server returns validated
// adjustments which the client previews and optionally applies.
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
          summary: {
            type: 'string',
            description: 'One to three sentences describing the overall theme of the adjustments.'
          },
          adjustments: {
            type: 'array',
            items: {
              type: 'object',
              required: ['workout_id', 'exercise_id', 'action', 'reason'],
              properties: {
                workout_id: { type: 'string', description: 'Must exactly match an upcoming workout id' },
                exercise_id: { type: 'string', description: 'The exercise in that workout being adjusted' },
                action: {
                  type: 'string',
                  enum: ['update_prescription', 'swap_exercise', 'remove'],
                  description: 'update_prescription changes sets/reps/rest; swap_exercise replaces the exercise; remove takes it out'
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
                swap_to_exercise_id: { type: 'string', description: 'Required if action is swap_exercise' },
                reason: { type: 'string', description: 'Short reason the user will see in the preview' }
              }
            }
          }
        }
      }
    };

    var response = await client.messages.create({
      model: MODEL,
      max_tokens: 6000,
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

    // Validate references and annotate with "before" state for diff display.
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

// expose safe public config to the SPA (unchanged from v1.0)
app.get('/api/config', function (req, res) {
  res.json({
    supabaseUrl: process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '',
    supabaseAnonKey: process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '',
    appName: 'LiftCast',
    version: pkg.version
  });
});

// ---------------------------------------------------------------------------
// static frontend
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
});
