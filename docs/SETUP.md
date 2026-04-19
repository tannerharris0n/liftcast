# LiftCast — detailed setup

This is the long version with every click spelled out. For the short
version see `README.md`.

## 1. Create a Supabase project

1. Sign in at https://supabase.com and click **New project**.
2. Pick an org, give it a name (`liftcast`), set a strong database
   password (save it), and pick the region closest to you. `us-west-1`
   is the right pick for PNW.
3. Wait for the project to provision (~2 min).

## 2. Capture your keys

1. **Project Settings → API**.
2. Copy **Project URL** and **Project API keys → anon / public**.
3. Paste both into your local `.env`:
   ```
   VITE_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```

The anon key is safe to expose in the client bundle. RLS is what actually
protects the data.

## 3. Run the migration

1. Open **SQL Editor** in the Supabase dashboard.
2. Click **+ New query**.
3. Paste the full contents of `supabase/migrations/001_initial.sql`.
4. Click **Run**.
5. Confirm under **Table Editor** that `profiles` and `active_sessions`
   exist and that both show RLS enabled (the shield icon).
6. Under **Database → Publications → supabase_realtime**, confirm that
   `active_sessions` is listed. The migration adds it automatically, but
   it's worth verifying.

## 4. Configure auth

1. **Authentication → Providers**. Make sure **Email** is enabled.
   Magic-link signup works with the default settings.
2. **Authentication → URL Configuration**. Set:
   - **Site URL** = your deployed URL (e.g. `https://liftcast.tannerharrison.com`)
   - **Redirect URLs** = add both your local dev URL
     (`http://localhost:5173`) and your deployed URL.
3. (Optional, for production) **Authentication → Email Templates** → edit
   the confirmation and magic-link templates so they don't look like
   generic Supabase emails.

If you want to skip email entirely for quick testing:
- **Authentication → Providers → Email** → turn off "Confirm email".
  You can sign up with any email/password and immediately sign in, no
  inbox round-trip.

## 5. Local development

```powershell
cd C:\Projects\liftcast
npm install
cp .env.example .env
# paste your Supabase URL + anon key into .env
npm run dev
```

Vite starts on http://localhost:5173. Open it, create an account, sign
in. You should land on the Home page with **Controller** and **Display**
cards.

### Testing the sync locally

1. In one browser tab, go to `/controller`.
2. In another tab (or another browser, or another device on the same
   network), sign in with the same account and go to `/cast`.
3. In the controller, type "hello" and hit **Cast to display**.
4. The display should update immediately with "hello" in big text and a
   live "N seconds ago" counter.

If it doesn't update:
- Check the browser console on both tabs for Supabase errors.
- Under Supabase **Database → Publications**, confirm `active_sessions`
  is published.
- Confirm RLS policies exist on `active_sessions` (the migration adds
  them; if you ran it with errors, some may be missing).

## 6. Deploying to Railway

1. Commit and push:
   ```powershell
   git init
   git add .
   git commit -m "feat: LiftCast v1.0.0 scaffold"
   git branch -M main
   git remote add origin git@github.com:tannerharris0n/liftcast.git
   git push -u origin main
   ```
2. In Railway, **New Project → Deploy from GitHub repo → liftcast**.
3. Railway auto-detects `nixpacks.toml` and runs `npm ci && npm run build`.
4. **Variables**. Add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`

   These must be present at build time (Vite inlines them into the
   bundle). Setting them post-deploy and not redeploying is the #1
   source of "it works locally but not on Railway."
5. **Settings → Networking → Generate Domain** for a quick `*.up.railway.app`
   URL, or **Custom Domain** for `liftcast.tannerharrison.com` and CNAME
   it in Cloudflare (proxy off, DNS only, to match your existing pattern).
6. Redeploy from the Railway dashboard if you added env vars after the
   first deploy.
7. Go back to Supabase → **Authentication → URL Configuration** and add
   the Railway URL and your custom domain to the allowed redirect list.

## 7. Garage machine (Xubuntu)

See `scripts/kiosk/README.md`.

## Troubleshooting

**"Supabase not configured" on load.** The `VITE_SUPABASE_URL` or
`VITE_SUPABASE_ANON_KEY` env var wasn't present at build time. Set it
and redeploy.

**Display never updates when controller casts.** Most likely the
realtime publication doesn't include `active_sessions`. Run:
```sql
alter publication supabase_realtime add table public.active_sessions;
```

**Magic link emails not arriving.** Supabase's default SMTP is rate-limited
(4/hr per project). For heavier use, configure custom SMTP under
**Project Settings → Auth → SMTP**.

**Cursor keeps showing on the kiosk.** Make sure `unclutter` is running
(the installer starts it). Check: `pgrep unclutter`.

**Kiosk screen blanks after 10 min.** XFCE's power manager may be
overriding the DPMS settings. Open **Settings → Power Manager** and
confirm everything's set to "Never."
