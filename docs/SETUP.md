# LiftCast - detailed setup

## v1.4 prerequisites

If you're coming from v1.3, migrations 001-004 already ran. You only
need 005 for v1.4. If you're setting up fresh, run all five.

## Migrations (run in order in Supabase SQL editor)

1. `supabase/migrations/001_initial.sql`
2. `supabase/migrations/002_exercises_plans_sessions.sql`
3. `supabase/migrations/003_plan_adjustments.sql`
4. `supabase/migrations/004_body_weights.sql`
5. `supabase/migrations/005_cf_access_integration.sql` (new in v1.4)

Verify after 005:
- `profiles` has new columns `email`, `display_name_slug`
- Running `select upsert_profile_identity('00000000-0000-0000-0000-000000000000'::uuid, 'test@test.com');`
  returns an error about foreign key constraint (good - that means
  the function exists; it just refuses to insert without a real user)

## Cloudflare Access setup

### Create the application

1. Cloudflare Zero Trust -> **Access** -> **Applications**
2. **Add an application** -> **Self-hosted**
3. Fill in:
   - **Application name**: LiftCast
   - **Session duration**: 24 hours (or longer if the kiosk annoys you)
   - **Application domain**: `lift.tannerharrison.com` (or your chosen
     subdomain)
4. **Identity providers** tab: keep only your existing shared GitHub
   IdP (the same one used for tools, faz, pov). Unselect One-Time PIN
5. **Policies** tab: add a policy
   - **Action**: Allow
   - **Include**: Emails - list every household member's email
   - Save
6. Back in the application Overview, copy the **Application Audience
   (AUD) Tag** - you'll paste this into Railway

### Add household members

Any time you want to give someone new access:

1. Access -> Applications -> LiftCast -> Policies -> edit policy
2. Add their email to the Include list
3. Save

They don't need any setup on the LiftCast side. When they hit
`lift.tannerharrison.com` for the first time:
- Cloudflare prompts them to sign into GitHub (or auto-signs-in if
  they're already authenticated there)
- If their GitHub email is in the allowlist, they pass through
- LiftCast auto-provisions their Supabase user and profile
- They land on an empty home screen ready to generate their first plan

If someone tries to access and isn't on the list, CF Access blocks
them with a "Your email isn't allowed to access" page. They never
reach the Express server.

## DNS

Add a CNAME in Cloudflare DNS:

- **Name**: lift
- **Target**: your Railway app hostname (e.g.
  `liftcast-production-abc123.up.railway.app`)
- **Proxy status**: DNS only (gray cloud)

CF Access does the proxying at the Zero Trust layer - running the
Cloudflare proxy in front as well can cause double-proxy headaches.

In Railway -> Settings -> Networking -> Custom Domain, add
`lift.tannerharrison.com`. Railway will confirm the CNAME resolves.

## Supabase service role key

LiftCast v1.4 needs the service role key for the `/api/me` endpoint
(minting sessions on demand). **This key has admin power over your
entire Supabase project - never commit it or expose it to the client.**

1. Supabase -> **Project Settings** -> **API**
2. Under **Project API keys**, copy the `service_role` key (not the
   `anon` key - different key)
3. Paste into Railway as `SUPABASE_SERVICE_ROLE_KEY`

## Railway environment variables

Full list for v1.4:

| Name | Scope | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Build time | Vite inlines into bundle |
| `VITE_SUPABASE_ANON_KEY` | Build time | Vite inlines into bundle |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime, server only | Admin key, keep secret |
| `CF_ACCESS_TEAM_DOMAIN` | Runtime | Just `tannerharrison` |
| `CF_ACCESS_AUD` | Runtime | From Zero Trust -> App Overview |
| `ANTHROPIC_API_KEY` | Runtime | Sonnet 4.6 default |
| `ANTHROPIC_MODEL` | Runtime, optional | Override default model |
| `PORT` | Runtime | Railway injects its own |

If you add the three new v1.4 vars (`SUPABASE_SERVICE_ROLE_KEY`,
`CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`) to an existing Railway
deployment, Railway auto-redeploys.

## Local development

CF Access doesn't work on localhost. Use the dev bypass env var:

```bash
# .env
CF_ACCESS_DEV_BYPASS_EMAIL=you@example.com
```

This makes the server accept any request as if it came from a
CF Access-authenticated user with that email. Run normally:

```powershell
npm install
npm run server    # terminal 1
npm run dev       # terminal 2
```

Open http://localhost:5173. You'll be immediately "signed in" as
`you@example.com`. Change the env var value to simulate different
household members during development.

Verify the bypass is off in production by hitting
`https://lift.tannerharrison.com/api/health` - the response includes
`"dev_bypass": false`. If that ever shows `true` in prod, immediately
remove the env var from Railway.

## Testing the multi-user flow

1. Sign in locally with `CF_ACCESS_DEV_BYPASS_EMAIL=tanner@example.com`
2. Generate a plan, log a session, weigh in
3. Switch: `CF_ACCESS_DEV_BYPASS_EMAIL=jane@example.com`, restart server
4. Refresh browser - should see empty home screen, no plans, no weight
5. Generate a different plan
6. Confirm in Supabase: `select id, email, display_name, display_name_slug from profiles;`
   - Two rows, two different IDs, different slugs
7. `select count(*) from plans group by user_id;` - should show one
   plan per user, isolated by `user_id`

## Testing the garage display slug

With two users set up:

```
http://localhost:5173/cast?user=tanner
```

The display should show "tanner" in the status pill and mirror his
session. Start a workout as tanner -> the `/cast?user=tanner` tab
updates. Switch to `?user=jane` -> empty idle screen (no active
workout). If you also have jane start a workout, her `/cast?user=jane`
tab updates.

## Anthropic usage and cost (unchanged)

- Plan generation: ~$0.06 per plan
- Plan adaptation: ~$0.02 per adaptation
- All other features are client-side, no API calls

Multi-user doesn't multiply cost linearly - each user just makes
their own occasional calls. For a household of two generating a plan
each + weekly adaptations, you're at maybe $0.50/month.

## Troubleshooting

**Health endpoint shows `cf_access_configured: false` but you set
the env vars.** Either the values are empty or Railway didn't
redeploy. Restart the service manually.

**`me_error: auth error updating user`.** The service role key is
wrong. In Supabase API settings, confirm it starts with
`eyJhbGciOi...` and matches your project.

**Two users exist in auth.users but only one profile row.** The
trigger from migration 001 should create the profile automatically.
Check `select * from pg_trigger where tgname = 'on_auth_user_created';`
- if it's missing, re-run migration 001's trigger creation block.

**Plan generation returns `auth_error`.** The AI endpoints use the
same CF Access middleware as `/api/me`. If `/api/me` works but
`/api/ai/generate-plan` doesn't, check the Railway logs - probably a
Supabase admin issue.

**`listUsers` paging runs slow.** The `findUserByEmail` helper pages
through admin users. Fast for small households, slower if you've
somehow accumulated hundreds. For our scale (~2-5 users) this is a
non-issue.

**I want to rotate the service role key.** Supabase supports
rotating it in Project Settings. Rotate it, update Railway, redeploy.
Existing sessions stay valid since they were minted before rotation.

## Future direction (v1.5 candidates)

- Shared plans / household leaderboard ("partner crushed their
  session today")
- Plan templates that can be cloned between users
- Weight-trend-aware plan adaptation (Claude sees stalled loss and
  adjusts cardio/deficit)
- Auto-adapt toggle (applies AI changes silently without preview)

None in scope for v1.4.
