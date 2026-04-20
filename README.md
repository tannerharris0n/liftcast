# LiftCast

Workout app with phone-to-monitor sync, AI plan adaptation, a weight-
loss progress dashboard, and transparent Cloudflare Access auth for
household multi-user.

**v1.4.0** is the integration milestone: LiftCast now lives behind
Cloudflare Access alongside the rest of the tools portal
(`tools.tannerharrison.com` and siblings). The Supabase sign-in
screen is gone. Identity comes from the CF Access JWT and each
household member gets their own isolated plans, workouts, weight log,
and dashboard automatically.

## What each version added

- **v1.0** - auth, Supabase realtime, phone->monitor cast
- **v1.1** - exercise library, AI plan generator, workout mode, rest
  timer, session history
- **v1.2** - "last time" per-exercise history, weekly plan adaptation
- **v1.3** - progress dashboard: weight trend, streak, volume, calories
- **v1.4** - Cloudflare Access integration, multi-user household,
  garage display user selector, no more Supabase sign-in screen

## Stack

- React 18 + Vite + Tailwind (Plus Jakarta Sans, dark theme)
- Supabase (Postgres, realtime, auth as data store only)
- Cloudflare Access (GitHub OAuth, per-app audience, policy allowlist)
- Anthropic Claude Sonnet 4.6 for generation + adaptation
- Express (CommonJS) serving the SPA + `/api/me` + AI endpoints
- Railway for deploy, one service per sibling app

## How auth works in v1.4

```
Browser -> Cloudflare Access gate -> LiftCast Express server -> Supabase
          (GitHub OAuth, JWT)       (validates JWT,            (RLS, realtime)
                                     mints Supabase session)
```

1. User loads `lift.tannerharrison.com`
2. Cloudflare Access intercepts, checks policy, redirects to GitHub
3. After GitHub OAuth, CF Access sets its cookie and sends them on
4. LiftCast browser calls `GET /api/me` (cookie sent automatically)
5. Server validates CF Access JWT, extracts email claim
6. Server calls Supabase admin API: find or create user with that email
7. Server mints a Supabase session (via magic-link hash exchange) and
   returns the tokens to the browser
8. Browser feeds tokens into `supabase.auth.setSession()` so all
   existing data-layer code works with correct RLS context

No Supabase login screen. No email/password. No magic-link emails.
The household member logs into GitHub once; everything else is
invisible.

## Multi-user

Each CF Access identity (email) becomes its own Supabase user on
first access. RLS policies that were already in place since v1.0
(`user_id = auth.uid()`) mean users can only see their own data.

Adding someone (like your wife):
1. Cloudflare Zero Trust -> Access -> Applications -> LiftCast ->
   Policies -> edit policy -> add her email to the include list
2. Have her go to `lift.tannerharrison.com` and sign in with GitHub
3. Her Supabase user and profile get provisioned automatically
4. She generates her own plan, logs her own sessions, sees her own
   dashboard

The AI endpoints scope to her `user_id`. Her weight, her goals, her
plan. You don't see her data. She doesn't see yours.

## Garage display with `?user=<slug>`

The garage kiosk shows one person's session at a time. By default,
`/cast` mirrors the signed-in user's session. To mirror someone
else's, add `?user=<slug>` to the URL.

Slugs live in `profiles.display_name_slug` - they auto-populate from
the email local-part on first login (e.g. `tanner@example.com` ->
`tanner`). You can override with SQL:

```sql
update profiles set display_name_slug = 'jane' where email = 'jane@example.com';
```

For a household kiosk, point the garage monitor at
`https://lift.tannerharrison.com/cast?user=tanner` for your sessions,
or set up two Chrome profiles and two kiosk shortcuts if you both
want to use it at different times.

## Upgrade from v1.3

This is a bigger upgrade than previous steps - new env vars, new
deps, new auth model. Do it in this order:

### 1. Cloudflare Access

Add the LiftCast app in Zero Trust:

- Zero Trust -> Access -> Applications -> Add application -> Self-hosted
- Name: LiftCast
- Session duration: 24 hours
- Application domain: `lift.tannerharrison.com` (or wherever you're
  deploying)
- Identity providers: keep only the shared tools-portal GitHub IdP
  (unselect One-Time PIN)
- Policy: use or clone the same "Tanner only" policy you use for
  `tools.tannerharrison.com`, `faz`, `pov`. Include both your email
  and anyone else you want to grant access to.

Copy the **Application AUD Tag** from the Overview tab - you'll
paste this into Railway in step 3.

### 2. Supabase - run migration 005

```sql
-- supabase/migrations/005_cf_access_integration.sql
```

This adds `email` + `display_name_slug` to profiles, creates a
unique index on each, and installs the `upsert_profile_identity` RPC
used by the server.

### 3. Railway env vars

Add these to the LiftCast Railway service:

| Name | Value | Notes |
|---|---|---|
| `CF_ACCESS_TEAM_DOMAIN` | `tannerharrison` | Just the subdomain part |
| `CF_ACCESS_AUD` | `abc123...` | From Zero Trust -> Applications -> LiftCast -> Overview |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJhbGci...` | Supabase -> Project Settings -> API -> service_role (secret) |

Keep the existing `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and
`ANTHROPIC_API_KEY`.

### 4. Deploy

```powershell
cd C:\Projects\liftcast
```

Copy v1.4 files over your existing checkout, then:

```powershell
npm install
git add .
git commit -m "feat: v1.4.0 - CF Access multi-user"
git push
```

### 5. DNS

Add a CNAME in Cloudflare pointing `lift.tannerharrison.com` at the
Railway hostname. DNS only (gray cloud), not proxied - CF Access
handles the proxying itself.

In Railway Settings -> Networking, add the custom domain
`lift.tannerharrison.com`.

### 6. Add LiftCast to the adhd-tools portal

In the adhd-tools tile grid, add an entry:

```jsx
{
  title: 'LiftCast',
  href: 'https://lift.tannerharrison.com',
  description: 'Workout app with garage monitor sync',
  icon: <SomeIcon />
}
```

External link. It opens in the same tab. CF Access cookies are
shared across `*.tannerharrison.com` apps in the same team, so
tapping through from the portal doesn't re-prompt for auth.

## Running locally

CF Access doesn't exist on localhost. Use the dev bypass:

```bash
# .env
CF_ACCESS_DEV_BYPASS_EMAIL=you@example.com
```

This makes the server behave as if the CF Access JWT validated with
that email. **Never set this in Railway.** The health endpoint
(`/api/health`) exposes a `dev_bypass` flag so you can verify it's
off in production.

## Routes

- `/` - home (authenticated)
- `/dashboard` - progress dashboard
- `/plans` / `/plans/:id` - plan list, plan detail + adapt
- `/workout/:id` - active workout (phone controller)
- `/history` - session list
- `/cast` / `/cast?user=slug` - garage display
- `/controller` - legacy cast-test panel

The `/login` route from v1.3 is gone. Any links to it now bounce to
`/`.

## API

All endpoints require a valid CF Access JWT (except `/api/health`):

- `GET /api/health` - status flags, no auth
- `GET /api/me` - returns user_id + email + Supabase session tokens
- `POST /api/ai/generate-plan` - generates a plan via Claude tool_use
- `POST /api/ai/adapt-plan` - proposes adjustments for upcoming workouts
- `GET /api/config` - public Supabase URL + anon key

## Troubleshooting

**Kiosk stuck on Cloudflare login page.** The GitHub email you're
using isn't in the policy allowlist. Add it in Zero Trust -> Access
-> Applications -> LiftCast -> Policies.

**`cf_access_token_missing` on API calls.** The CF Access cookie
isn't being sent. Check that you're on the CF Access-gated domain
(`lift.tannerharrison.com`), not the raw Railway URL.

**`supabase_admin_not_configured` in health.** `SUPABASE_SERVICE_ROLE_KEY`
is missing or wrong. Double-check it matches the service_role key in
Supabase Project Settings -> API (NOT the anon key).

**`me_error: could not extract hashed token from magic link`.** Your
Supabase project might have an older auth version that doesn't
return `hashed_token` in the admin generateLink response. Upgrade
Supabase or ping me.

**Multi-user data bleeding.** Shouldn't happen - every table has RLS
scoped to `auth.uid()`. If you see it, check the SQL migrations ran
cleanly with `select polname, polcmd from pg_policies where schemaname = 'public';`

**Wife's `?user=jane` slug doesn't work but her session does show
when she signs in.** She hasn't hit `/api/me` yet - slug only
populates on first login. Have her sign in once, then try the slug
URL.

## Version

1.4.0
