# LiftCast

Workout app with phone-to-monitor sync. Your phone is the controller, a
monitor in the garage is the display, and they stay in lockstep over
Supabase realtime.

**v1.0.0** ships the plumbing: auth, the realtime session channel, a cast
test that proves end-to-end sync, and the kiosk installer for the garage
machine. Plan generator, exercise library, and workout tracking land in
v1.1.

## Stack

- React 18 + Vite + Tailwind (Plus Jakarta Sans, dark theme)
- Supabase (auth, realtime, Postgres)
- Express (CommonJS) serving the built SPA
- Railway-ready via `nixpacks.toml`

## Quick setup

### 1. Supabase project

Go to https://supabase.com, create a new project, then:

- **Project Settings → API** → copy the project URL and the `anon` key.
- **SQL Editor** → paste `supabase/migrations/001_initial.sql` and run it.
  This creates `profiles` and `active_sessions`, enables RLS, and adds
  `active_sessions` to the `supabase_realtime` publication.
- **Authentication → Providers** → make sure Email is enabled. If you want
  magic links to hit your deployed URL, set the Site URL and redirect URLs
  under **Authentication → URL Configuration**.

### 2. Local install

```powershell
npm install
cp .env.example .env
# edit .env and paste in VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
```

### 3. Run it

Two terminals:

```powershell
# Terminal 1 - frontend
npm run dev
```

```powershell
# Terminal 2 - backend (only needed for API routes; dev works without it)
npm run server
```

Open http://localhost:5173, sign up, sign in. In one tab open
`/controller`, in another open `/cast`, type a message, hit **Cast to
display**, and watch the other tab update in real time.

### 4. Deploy (Railway)

```powershell
git init
git add .
git commit -m "feat: LiftCast v1.0.0 scaffold"
git branch -M main
git remote add origin git@github.com:tannerharris0n/liftcast.git
git push -u origin main
```

In Railway:
- **New Project → Deploy from GitHub** → pick `tannerharris0n/liftcast`
- **Variables** → set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
  (these need to be present at build time, not just runtime)
- **Settings → Networking** → generate a domain, or add your custom
  domain (e.g. `liftcast.tannerharrison.com`) and CNAME it in Cloudflare
- **Deploy**

Health check lives at `/api/health`.

### 5. Garage kiosk

On the old 2GB machine running Xubuntu 24.04:

```bash
cd scripts/kiosk
chmod +x install-kiosk.sh
LIFTCAST_URL="https://liftcast.tannerharrison.com/cast" ./install-kiosk.sh
```

See `scripts/kiosk/README.md` for auto-login setup and troubleshooting.

## Project layout

```
liftcast/
├── server.cjs              Express server (prod)
├── src/
│   ├── App.jsx             Routes: /login, /, /controller, /cast
│   ├── contexts/           AuthContext
│   ├── lib/                Supabase client + session helpers
│   ├── routes/             Page components
│   └── index.css           Tailwind base + component classes
├── supabase/migrations/    SQL migrations (run in SQL editor)
├── scripts/kiosk/          Xubuntu kiosk installer
├── nixpacks.toml           Railway build config
└── docs/SETUP.md           Longer setup notes
```

## How the sync works

1. Both clients (controller + display) are signed into the same Supabase
   account.
2. `active_sessions` is a single row per user, holding a JSONB `state`
   blob. RLS makes sure you can only see your own row.
3. The display subscribes to `postgres_changes` on that row via
   `supabase.channel(...).on('postgres_changes', ...)`.
4. The controller writes the full `state` blob via `upsert`. The
   postgres change event fires; the display re-renders.

The state shape is defined in `src/lib/session.js`. For v1.0.0 it only
carries `mode: 'test'` and a `message` string; v1.1 fills in the
workout/exercise/timer fields.

## What's next

- v1.1: exercise library (wger), plan generator (Anthropic API), workout
  mode on both sides, rest timer, session history
- v1.2: weight loss dashboard, streak, estimated calorie burn
- v1.3: polish pass — transitions, haptics, ambient dashboard

## Version

1.0.0
