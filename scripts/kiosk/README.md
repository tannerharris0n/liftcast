# LiftCast garage kiosk (v1.4)

Turn an old machine into a wall display that boots straight into the
LiftCast display, gated by Cloudflare Access.

## Recommended distro

**Xubuntu 24.04 LTS.** XFCE idles around 400-500MB so the 2GB box has
room for Chromium. Fresh Xubuntu install is cleanest; if you already
run plain Ubuntu you can convert in place with
`sudo apt install xubuntu-desktop`.

## Auth flow (new in v1.4)

v1.4 removed the Supabase sign-in screen entirely. Auth is now:

1. Kiosk loads `https://lift.tannerharrison.com/cast?user=tanner`
2. Cloudflare Access intercepts, redirects to GitHub for OAuth
3. After GitHub auth, CF Access sets a cookie (~24h lifetime, renews)
4. LiftCast's backend reads the CF Access JWT, finds/creates the
   Supabase user for that email, and establishes a session
5. The display mirrors the user named in the `?user=` query param

The cookie persists in the dedicated profile dir
(`~/.config/liftcast-kiosk`), so signing in once covers many reboots.

## Install

On the garage machine, logged into your user account:

```bash
cd liftcast/scripts/kiosk
chmod +x install-kiosk.sh

# Set the URL with the slug of whose session the display should mirror.
# "tanner" and "jane" are slugs derived from the email local-part; see
# the profiles table if you need to check.
LIFTCAST_URL="https://lift.tannerharrison.com/cast?user=tanner" ./install-kiosk.sh
```

The installer:
- Installs Chromium, unclutter, xdotool
- Disables screensaver, screen blanking, DPMS
- Drops a launcher at `~/.local/bin/liftcast-kiosk`
- Adds an XFCE autostart entry

## First boot

**You need a keyboard attached for the first boot** to complete the
GitHub OAuth flow. After that, the Cloudflare Access cookie persists
and the kiosk boots silently.

If the GitHub login prompt is a popup instead of a redirect, Chromium
may not handle it well in kiosk mode. In that case: plug in a
keyboard, press `F11` to exit fullscreen temporarily, complete the
sign-in, press `F11` again.

## Switching whose session is shown

Edit `~/.local/bin/liftcast-kiosk`, change the `URL=` line, then:

```bash
pkill chromium
~/.local/bin/liftcast-kiosk
```

Slugs come from `profiles.display_name_slug` in Supabase. By default
they're derived from the email local-part (everything before the @).
If you want a cleaner slug you can update it directly:

```sql
update profiles set display_name_slug = 'tanner' where email = 'tanner@example.com';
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

**Kiosk shows "Not signed in" or the Cloudflare login page won't let
you through.** The GitHub email you're signing in with isn't in the
CF Access policy allowlist. Add it in Zero Trust -> Access ->
Applications -> LiftCast -> Policies.

**Kiosk shows "No user found with slug ..."** The slug in the URL
doesn't match any `profiles.display_name_slug` in Supabase. Check
the profiles table; the slug auto-populates from the email on first
login but you can override it in SQL.

**Cookie keeps expiring and I have to re-auth daily.** That's CF
Access's session duration. You can bump it in Zero Trust -> Access ->
Applications -> LiftCast -> Session Duration. 24 hours is the default.

**Wake lock warnings in the console.** Wake Lock API only works on
HTTPS. Deploying LiftCast behind your custom domain gets you HTTPS
for free via Cloudflare.
