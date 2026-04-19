# LiftCast garage kiosk

Turn an old machine into a single-purpose wall display that boots straight
into LiftCast's `/cast` page in fullscreen Chromium.

## Recommended distro

**Xubuntu 24.04 LTS.** Same Ubuntu package base you already know, but XFCE
idles around 400–500MB so the 2GB box has room for Chromium. GNOME Ubuntu
would work but spends most of your RAM on desktop shell effects you can't
see.

If you already have regular Ubuntu installed, you have two options:

1. Fresh Xubuntu install (cleanest). Grab the ISO from
   https://xubuntu.org/download and flash it.
2. Convert in place: `sudo apt install xubuntu-desktop`, log out, pick
   "Xubuntu session" at the login screen.

## Install

On the garage machine, after logging into your user account:

```bash
# Clone or scp this project over
cd liftcast/scripts/kiosk
chmod +x install-kiosk.sh

# Set the URL your display should load (the /cast route of your deploy)
LIFTCAST_URL="https://liftcast.tannerharrison.com/cast" ./install-kiosk.sh
```

The script will:
- install Chromium, unclutter, xdotool
- disable the screensaver, screen blanking, and DPMS
- drop a launcher at `~/.local/bin/liftcast-kiosk`
- add an XFCE autostart entry so it runs on login

## Auto-login

For a true kiosk, the machine should boot past the login screen automatically.

Easiest path:
```bash
sudo nano /etc/lightdm/lightdm.conf.d/50-autologin.conf
```

Paste:
```ini
[Seat:*]
autologin-user=YOUR_USERNAME
autologin-user-timeout=0
```

Replace `YOUR_USERNAME` and reboot.

## Signing into Supabase on the display

The first time the kiosk boots, you'll see the LiftCast sign-in page.
Plug in a keyboard, sign in with the same account you use on your phone,
and tick "remember me." Supabase persists the session in the dedicated
user-data dir (`~/.config/liftcast-kiosk`), so you only do this once.

## Exiting kiosk mode

If you need to get out of fullscreen Chromium without a keyboard:
- `Ctrl+Alt+F2` to switch to a TTY
- log in
- `pkill chromium`
- `Ctrl+Alt+F7` to return

Or just power-cycle — nothing persistent breaks.

## Updating the URL later

Edit the line `URL="..."` in `~/.local/bin/liftcast-kiosk`, then either
reboot or `pkill chromium` to relaunch.
