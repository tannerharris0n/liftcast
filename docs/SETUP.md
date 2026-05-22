# LiftCast — detailed setup

This guide covers a fresh deployment: database migrations, Cloudflare
Access, DNS, Railway env vars, and local development.

## Migrations (run in order in the Supabase SQL editor)

1. `supabase/migrations/001_initial.sql`
2. `supabase/migrations/002_exercises_plans_sessions.sql`
3. `supabase/migrations/003_plan_adjustments.sql`
4. `supabase/migrations/004_body_weights.sql`
5. `supabase/migrations/005_cf_access_integration.sql`
6. `supabase/migrations/006_suggested_weights.sql`

Verify after 005:

- `profiles` has new columns `email`, `display_name_slug`
- Running `select upsert_profile_identity('00000000-0000-0000-0000-000000000000'::uuid, 'test@test.com');`
  returns a foreign-key error (good — that means the function exists; it just
  refuses to insert without a real user)

## Cloudflare Access setup

### Create the application

1. Cloudflare Zero Trust → **Access** → **Applications**
2. **Add an application** → **Self-hosted**
3. Fill in:
   - **Application name**: LiftCast
   - **Session duration**: 24 hours (longer if a kiosk display will sit idle)
   - **Application domain**: the subdomain you'll deploy at
     (e.g. `liftcast.example.com`)
4. **Identity providers** tab: select your GitHub IdP (or whichever IdP you
   want users to sign in with). Unselect One-Time PIN unless you specifically
   want it.
5. **Policies** tab: add a policy
   - **Action**: Allow
   - **Include**: Emails — list every user who should have access
   - Save
6. Back in the application **Overview**, copy the **Application Audience
   (AUD) Tag** — you'll paste this into Railway.

### Adding users

To grant someone new access:

1. Access → Applications → LiftCast → Policies → edit policy
2. Add their email to the Include list
3. Save

No LiftCast-side setup is needed. When the new user visits the app domain:

- Cloudflare prompts them to sign into your IdP
- If their email is in the allowlist they pass through
- LiftCast auto-provisions their Supabase user and profile
- They land on an empty home screen ready to generate their first plan

Anyone not on the list is blocked at the Cloudflare layer with an "Email isn't
allowed" page and never reaches the Express server.

## DNS

Add a CNAME in Cloudflare DNS:

- **Name**: your chosen subdomain (e.g. `liftcast`)
- **Target**: your Railway app hostname (e.g.
  `liftcast-production-abc123.up.railway.app`)
- **Proxy status**: **DNS only** (gray cloud)

CF Access proxies at the Zero Trust layer — running the Cloudflare proxy in
front as well can cause double-proxy headaches.

In Railway → Settings → Networking → Custom Domain, add your subdomain.
Railway will confirm the CNAME resolves.

## Supabase service role key

LiftCast needs the service role key for the `/api/me` endpoint (minting
sessions on demand). **This key has admin power over your entire Supabase
project — never commit it or expose it to the client.**

1. Supabase → **Project Settings** → **API**
2. Under **Project API keys**, copy the `service_role` key (not the `anon`
   key — different key)
3. Paste into Railway as `SUPABASE_SERVICE_ROLE_KEY`

## Railway environment variables

| Name                          | Scope                | Notes                              |
|-------------------------------|----------------------|------------------------------------|
| `VITE_SUPABASE_URL`           | Build time           | Vite inlines into bundle           |
| `VITE_SUPABASE_ANON_KEY`      | Build time           | Vite inlines into bundle           |
| `SUPABASE_SERVICE_ROLE_KEY`   | Runtime, server only | Admin key, keep secret             |
| `CF_ACCESS_TEAM_DOMAIN`       | Runtime              | Your CF team subdomain             |
| `CF_ACCESS_AUD`               | Runtime              | From Zero Trust → App Overview     |
| `ANTHROPIC_API_KEY`           | Runtime              | Server-side AI calls               |
| `ANTHROPIC_MODEL`             | Runtime, optional    | Override the default model         |
| `PORT`                        | Runtime              | Railway injects its own            |

Updating env vars in an existing Railway deployment triggers an auto-redeploy.

## Local development

CF Access doesn't work on localhost. Use the dev bypass env var:

```bash
# .env
CF_ACCESS_DEV_BYPASS_EMAIL=you@example.com
```

This makes the server accept any request as if it came from a CF Access-
authenticated user with that email. Run normally:

```powershell
npm install
npm run server    # terminal 1
npm run dev       # terminal 2
```

Open http://localhost:5173. You'll be immediately "signed in" as
`you@example.com`. Change the env var to simulate different users during
development.

Verify the bypass is off in production by hitting
`https://<your-domain>/api/health` — the response includes
`"dev_bypass": false`. If that ever shows `true` in prod, remove the env
var from Railway immediately.

## Testing the multi-user flow

1. Sign in locally with `CF_ACCESS_DEV_BYPASS_EMAIL=alice@example.com`
2. Generate a plan, log a session, weigh in
3. Switch to `CF_ACCESS_DEV_BYPASS_EMAIL=bob@example.com`, restart the server
4. Refresh the browser — should see an empty home screen, no plans, no weight
5. Generate a different plan
6. Confirm in Supabase:
   `select id, email, display_name, display_name_slug from profiles;`
   — two rows, two different IDs, different slugs
7. `select count(*) from plans group by user_id;` — one plan per user, isolated
   by `user_id`

## Testing the garage display slug

With two users set up:

```
http://localhost:5173/cast?user=alice
```

The display shows "alice" in the status pill and mirrors her session. Start a
workout as alice → the `/cast?user=alice` tab updates. Switch to `?user=bob`
→ empty idle screen (no active workout). If bob also starts a workout, his
`/cast?user=bob` tab updates.

## Anthropic usage and cost

- Plan generation: roughly $0.05–$0.10 per plan, depending on length
- Plan adaptation: roughly $0.01–$0.03 per adaptation
- All other features are client-side, no API calls

Costs scale with usage, not user count — a few users generating plans and
weekly adaptations is well under a dollar a month.

## Troubleshooting

**Health endpoint shows `cf_access_configured: false` but you set the env
vars.** Either the values are empty or Railway didn't redeploy. Restart the
service manually.

**`me_error: auth error updating user`.** The service role key is wrong. In
Supabase API settings, confirm it starts with `eyJhbGciOi...` and matches
your project.

**Two users exist in `auth.users` but only one profile row.** The trigger from
migration 001 should create the profile automatically. Check
`select * from pg_trigger where tgname = 'on_auth_user_created';` — if it's
missing, re-run migration 001's trigger creation block.

**Plan generation returns `auth_error`.** The AI endpoints use the same CF
Access middleware as `/api/me`. If `/api/me` works but `/api/ai/generate-plan`
doesn't, check the Railway logs — usually a Supabase admin issue.

**`listUsers` paging runs slow.** The `findUserByEmail` helper pages through
admin users. Fast for small user counts, slower if you've accumulated
hundreds. Fine for small/family-scale deployments.

**Rotating the service role key.** Supabase supports rotating in Project
Settings. Rotate, update Railway, redeploy. Existing sessions stay valid
since they were minted before rotation.
