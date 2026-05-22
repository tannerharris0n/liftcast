# LiftCast garage kiosk

Turn a spare machine into a wall display that boots straight into the
LiftCast display, gated by Cloudflare Access.

## Recommended distro

**Xubuntu 24.04 LTS.** XFCE idles around 400–500 MB so a 2 GB box has room
for Chromium. A fresh Xubuntu install is cleanest; if you already run plain
Ubuntu you can convert in place with `sudo apt install xubuntu-desktop`.

## Auth flow

Auth is via Cloudflare Access — no LiftCast sign-in screen. From the
kiosk's perspective:

1. Kiosk loads `https://<your-domain>/cast?user=<slug>`
2. Cloudflare Access intercepts, redirects to your IdP (e.g. GitHub) for OAuth
3. After auth, CF Access sets a cookie (~24h lifetime, renews)
4. LiftCast's backend reads the CF Access JWT, finds/creates the Supabase
   user for that email, and establishes a session
5. The display mirrors the user named in the `?user=` query param

The cookie persists in a dedicated profile dir (`~/.config/liftcast-kiosk`),
so signing in once covers many reboots.

## Install

On the kiosk machine, logged into your user account:

```bash
cd liftcast/scripts/kiosk
chmod +x install-kiosk.sh

# Set the URL with the slug of whose session the display should mirror.
# Slugs are derived from the email local-part; check the profiles table
# in Supabase if you need to confirm.
LIFTCAST_URL="https://<your-domain>/cast?user=<slug>" ./install-kiosk.sh
```

The installer:

- Installs Chromium, unclutter, xdotool
- Disables screensaver, screen blanking, and DPMS
- Drops a launcher at `~/.local/bin/liftcast-kiosk`
- Adds an XFCE autostart entry

## First boot

**Attach a keyboard for the first boot** to complete the OAuth flow. After
that, the Cloudflare Access cookie persists and the kiosk boots silently.

If the IdP login is a popup instead of a redirect, Chromium may not handle
it well in kiosk mode. Workaround: plug in a keyboard, press `F11` to exit
fullscreen temporarily, complete the sign-in, then press `F11` again.

## Switching whose session is shown

Edit `~/.local/bin/liftcast-kiosk`, change the `URL=` line, then:

```bash
pkill chromium
~/.local/bin/liftcast-kiosk
```

Slugs come from `profiles.display_name_slug` in Supabase. By default they're
derived from the email local-part (everything before the `@`). To override:

```sql
update profiles set display_name_slug = 'desired-slug'
where email = 'user@example.com';
```

## Auto-login

For a true kiosk, the machine should bypass the XFCE login screen:

```bash
sudo nano /etc/lightdm/lightdm.conf.d/50-autologin.conf
```

Paste:

```ini
[Seat:*]
autologin-user=YOUR_USERNAME
autologin-user-timeout=0
```

Then reboot.

## Exiting kiosk mode

If you need to get out of fullscreen without a keyboard:

- `Ctrl+Alt+F2` to switch to a TTY
- Log in, `pkill chromium`
- `Ctrl+Alt+F7` to return

Or just power-cycle.

## Troubleshooting

**Kiosk shows "Not signed in" or the Cloudflare login page won't let you
through.** The email you're signing in with isn't in the CF Access policy
allowlist. Add it in Zero Trust → Access → Applications → LiftCast →
Policies.

**Kiosk shows "No user found with slug ...".** The slug in the URL doesn't
match any `profiles.display_name_slug` in Supabase. Check the profiles
table; the slug auto-populates from the email on first login but can be
overridden in SQL.

**Cookie keeps expiring and I have to re-auth daily.** That's the CF Access
session duration. Bump it in Zero Trust → Access → Applications → LiftCast
→ Session Duration. 24 hours is the default.

**Wake lock warnings in the console.** The Wake Lock API only works on
HTTPS. Deploying behind your custom domain gives you HTTPS via Cloudflare.
