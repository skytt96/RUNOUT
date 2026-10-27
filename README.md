# RUNOUT

**A private desktop app for tracking, scoring and ranking the music you listen to.**

RUNOUT is named after the blank groove at the end of a vinyl record, where mastering
engineers etch private messages. Your library lives in one JSON file on your own PC.
There's no account, no server and no cloud. RUNOUT only goes online to talk to
Spotify, Last.fm and LRCLIB on your behalf.

Windows only for now. Built with Electron.

---

## What it does

| Area | What you get |
|---|---|
| **Library** | Artists, releases and tracks with decimal scores (1–10), standout tracks, members and tags |
| **Spotify** | Artist search, cover art, discography sync, and a Now Playing bar where you rate what's playing |
| **Power Ranking** | Rank an artist's songs in head-to-head duels (Elo), with S–D tier lists |
| **Album Run** | Guided listen-and-rate of a release, with a wrap-up at the end |
| **Quick rate** | `Ctrl+Alt+R` rates the current Spotify track from anywhere in Windows |
| **Releases** | Track upcoming singles, EPs, albums and rollouts. RUNOUT picks them up when they land on Spotify |
| **Festivals** | Plan multi-stage schedules, export to calendar or Spotify, review sets afterwards |
| **Last.fm** | Read-only scrobble stats and play counts next to your scores |
| **Lyrics** | Side panel for the playing song, with Korean romanization |
| **Sharing** | Score cards (PNG) and short review drafts for X |
| **Listening Sessions** | Plan a lineup to react to, with a clean stream view for OBS |
| **Stats** | Top lists, score distribution, per-artist and per-year views, and a to-do list |

---

## Install

You need [Node.js](https://nodejs.org) (LTS) and Git.

```powershell
git clone https://github.com/skytt96/RUNOUT.git
cd RUNOUT
npm install
npm run dist
```

This produces `dist\RUNOUT Setup <version>.exe`. Run it to install. To run straight
from source without installing, use `npm start`.

---

## First-time setup

Everything below is optional. Without it RUNOUT works with manual entry only.

### Spotify

1. Create an app at [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard).
2. Add this exact Redirect URI: `http://127.0.0.1:43117/callback`
3. In RUNOUT, go to **Settings → Spotify**, paste the Client ID and Client Secret, and press **Test connection**.
4. Press **Log in to Spotify** under **Spotify account**. This unlocks Now Playing, playlists and recent plays.

### Last.fm

1. Get a free API key at [last.fm/api/account/create](https://www.last.fm/api/account/create). You can leave the callback empty.
2. Go to **Settings → Last.fm**, enter your username and the key, and press **Test**.

---

## Your data

Everything lives in `Documents\RUNOUT\`. **Settings → Open folder** takes you there.

| File | What it is |
|---|---|
| `runout.json` | Your library |
| `settings.json` | API keys and preferences. Keep this one private |
| `backups\` | Rolling backups: the last 7 days plus 4 weekly copies. Restore from **Settings** |
| `lastfm-cache.json`, `lyrics-cache.json` | Caches. Safe to delete |

App updates never touch this folder.

---

## Good to know

- **Closing the window** sends RUNOUT to the system tray. Use **Quit** in the sidebar or tray menu to exit. You can change this in **Settings → Window**.
- **`Ctrl+R`** saves and restarts the app.
- **RUNOUT only checks for new releases while it's open.** Anything released while it was closed shows up the next time you open it.
- **RUNOUT never controls Spotify playback.** It only reads what's playing.

---

## Development

```
main.js          Electron main process: data, Spotify/Last.fm calls, backups, hotkeys
preload.js       Bridge between main process and UI
src/index.html   App shell and core UI
src/*.js         Feature modules (*-core.js = logic, the rest = UI)
build/           App icon
```

**Pinned versions — don't change without testing:**

- `electron@39.8.10`. Electron 44+ changes the clipboard API and breaks copying share cards. **Don't run `npm audit fix --force`.** The remaining audit warnings only affect build tools, not the app.
- `electron-builder@26.15.3`
- `asar: false` keeps the installed files as plain files, so small fixes can be dropped into `resources\app\` without a full reinstall.

---

## License

Not decided yet. All rights reserved until a license is added.
