<div align="center">

# LiftCast

**A workout app that casts your phone to a wall-mounted monitor, generates
adaptive training plans with Claude, and tracks weight-loss progress —
all behind a zero-config Cloudflare Access SSO gate.**

![Garage display view](docs/images/garage-display.svg)

</div>

---

## What it does

- **Phone-to-monitor cast.** Drive your workout from your phone; a wall-mounted
  display in your gym/garage mirrors the current exercise, set, reps, and rest
  timer in real time via Supabase Realtime.
- **AI plan generation.** Describe your goals; Claude Sonnet generates a
  multi-week strength program with progressive overload baked in.
- **Adaptive weekly review.** After each completed week, Claude reviews actual
  performance and rewrites the next week's loads, reps, and substitutions.
- **Progress dashboard.** Weight trend with goal projection, weekly volume,
  estimated calorie burn, top lifts by estimated 1RM, and streak tracking.
- **Multi-user household.** Identity comes from a Cloudflare Access JWT — each
  authenticated email becomes an isolated Supabase user with their own plans,
  sessions, and dashboard. RLS enforces tenancy at the database layer.
- **Kiosk mode.** A garage display can mirror any household member's session
  via `?user=<slug>`; designed for a Pi running Chromium in fullscreen.

## Screenshots

<table>
  <tr>
    <td width="40%" valign="top">
      <img src="docs/images/home-mobile.svg" alt="Phone home view" />
      <p align="center"><sub>Phone — home & next workout</sub></p>
    </td>
    <td width="60%" valign="top">
      <img src="docs/images/dashboard.svg" alt="Progress dashboard" />
      <p align="center"><sub>Progress dashboard — weight, volume, PRs</sub></p>
    </td>
  </tr>
</table>

## Stack

| Layer    | Choice                                                          |
|----------|-----------------------------------------------------------------|
| Frontend | React 18, Vite, Tailwind CSS, Plus Jakarta Sans, dark theme     |
| Backend  | Express (CommonJS), serves the SPA + a thin API surface         |
| Database | Supabase (Postgres + Realtime + Auth as a data store only)      |
| AI       | Anthropic Claude Sonnet via `@anthropic-ai/sdk` with tool use   |
| Auth     | Cloudflare Access (GitHub OAuth) + server-minted Supabase sessions |
| Deploy   | Railway (one service), Nixpacks build                           |

## How it works

```
Browser → Cloudflare Access gate → Express server → Supabase
          (GitHub OAuth, JWT)     (validates JWT,   (RLS, realtime)
                                   mints session)
```

1. User loads the app domain.
2. Cloudflare Access intercepts, checks policy, redirects to GitHub OAuth.
3. After OAuth, Cloudflare sets its cookie and proxies the request through.
4. Browser calls `GET /api/me`; the cookie rides along automatically.
5. Server validates the CF Access JWT against the team's JWKS, extracts the
   email claim.
6. Server uses the Supabase service role to find-or-create that user, then
   mints a Supabase session via the magic-link hashed-token exchange.
7. Tokens come back to the browser; `supabase.auth.setSession()` hydrates the
   client so all RLS-aware queries work transparently.

No password screen. No magic-link emails. Each user signs into GitHub once and
the rest is invisible. Add or remove household members by editing the
Cloudflare Access policy allowlist.

## Routes

| Path                    | Purpose                                          |
|-------------------------|--------------------------------------------------|
| `/`                     | Home — next workout, quick stats, navigation     |
| `/dashboard`            | Progress dashboard — weight, volume, PRs, kcal   |
| `/plans`, `/plans/:id`  | Plan list, plan detail, AI adaptation           |
| `/workout/:id`          | Active workout — phone controller view           |
| `/history`              | Completed sessions                               |
| `/cast`                 | Garage display (signed-in user)                  |
| `/cast?user=<slug>`     | Garage display mirroring a specific user         |

## API

All endpoints require a valid CF Access JWT except `/api/health`:

| Endpoint                   | Purpose                                       |
|----------------------------|-----------------------------------------------|
| `GET  /api/health`         | Status flags; no auth                         |
| `GET  /api/me`             | Resolve user + mint Supabase session tokens   |
| `GET  /api/config`         | Public Supabase URL + anon key                |
| `POST /api/ai/generate-plan` | Claude tool-use to generate a full program  |
| `POST /api/ai/adapt-plan`  | Propose adjustments for upcoming workouts     |

## Quick start

> Detailed setup with Cloudflare Access, Supabase migrations, and Railway
> deployment lives in [`docs/SETUP.md`](docs/SETUP.md).

```bash
npm install
cp .env.example .env
# fill in VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY,
# SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY
# for local dev, also set CF_ACCESS_DEV_BYPASS_EMAIL

npm run dev        # Vite dev server
npm run server     # Express server (auth + API)
```

For local development the server skips CF Access JWT verification when
`CF_ACCESS_DEV_BYPASS_EMAIL` is set, treating that email as the authenticated
user. The `/api/health` endpoint surfaces a `dev_bypass` flag so you can verify
it's off in production.

## Environment variables

| Variable                       | Where    | Notes                              |
|--------------------------------|----------|------------------------------------|
| `VITE_SUPABASE_URL`            | Build    | Public, baked into the bundle      |
| `VITE_SUPABASE_ANON_KEY`       | Build    | Public, RLS protects data          |
| `SUPABASE_SERVICE_ROLE_KEY`    | Runtime  | **Secret.** Admin key, server only |
| `CF_ACCESS_TEAM_DOMAIN`        | Runtime  | Your Cloudflare team subdomain     |
| `CF_ACCESS_AUD`                | Runtime  | Per-application AUD tag            |
| `ANTHROPIC_API_KEY`            | Runtime  | Server-side AI calls               |
| `ANTHROPIC_MODEL`              | Runtime  | Optional model override            |
| `CF_ACCESS_DEV_BYPASS_EMAIL`   | Local    | **Never set in production**        |
| `PORT`                         | Runtime  | Defaults to 8080                   |

## Database

Migrations live under `supabase/migrations/`. Run them in order against your
Supabase project (SQL editor or CLI). They install:

1. Profiles, RLS, base auth scaffolding
2. Exercises, plans, sessions
3. Plan adjustments (AI adaptation history)
4. Body weights
5. CF Access integration (email + slug + upsert RPC)
6. Suggested-weights index

All user data is scoped by `auth.uid()` in RLS policies, so multi-user
isolation is enforced at the database, not the app.

## Repo layout

```
src/
  routes/         Page-level React components
  components/     Reusable UI
  contexts/       Auth provider
  lib/            Data, stats, audio, session sync, units
server.cjs        Express entrypoint
cf-access.cjs     CF Access JWT verification middleware
supabase-admin.cjs  Service-role helpers (find-or-create + session mint)
supabase/migrations/  SQL migrations
scripts/kiosk/    Raspberry Pi kiosk install helper
docs/             Setup guide + image assets
```

## Version history

| Version | Highlights                                                       |
|---------|------------------------------------------------------------------|
| 1.5     | Migration 006: suggested-weights index                           |
| 1.4     | Cloudflare Access integration, multi-user household, slug routing |
| 1.3     | Progress dashboard: weight trend, streak, volume, calories        |
| 1.2     | "Last time" per-exercise history, weekly plan adaptation          |
| 1.1     | Exercise library, AI plan generator, workout mode, rest timer     |
| 1.0     | Auth, Supabase realtime, phone → monitor cast                     |

See `RELEASE-NOTES-*.md` for detailed change notes.

## License

No license file is included yet — add one (MIT, Apache 2.0, etc.) before
relying on this in another project.

---

### Topics

`workout-tracker` `fitness-app` `strength-training` `react` `vite` `tailwindcss`
`supabase` `supabase-realtime` `claude-api` `anthropic` `ai-agent` `tool-use`
`cloudflare-access` `zero-trust` `sso` `express` `postgres` `rls`
`progressive-overload` `home-gym` `kiosk` `raspberry-pi` `chromecast-alternative`
`self-hosted` `railway`

> Apply these as GitHub repository topics under **About → ⚙ → Topics** for
> discoverability.
