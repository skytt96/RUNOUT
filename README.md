# RUNOUT

**A private desktop app for tracking, scoring and ranking the music you listen to.**

**[⬇ Install](#download)** · **[Set up](#first-time-setup)** · [What it does](#what-it-does) · [Privacy](#privacy)

RUNOUT is named after the blank groove at the end of a vinyl record, where mastering
engineers etch private messages. Your library lives in one JSON file on your own PC.
There's no account, no server and no cloud. RUNOUT goes online to look up music and for
the features you switch on; [Privacy](#privacy) lists every service it contacts.

![Artists page](docs/artists.png)

## Download

Get the installer from the [latest release](https://github.com/skytt96/RUNOUT/releases/latest)
(Windows 10 or 11, 64-bit) and run it.

**Windows will warn you.** The installer isn't signed, because a certificate costs money
every year. Choose **More info → Run anyway**. If you'd rather check first, each release
lists a SHA-256 checksum, or you can build it yourself (see below).

RUNOUT tells you when there's a new version. Install it over the old one; your library stays.

| | |
|---|---|
| ![Artist page with the photo in the header](docs/artist.png) | ![Live: gigs and festivals in one timeline](docs/live.png) |
| ![A release with its comeback score](docs/release.png) | ![Year Recap, K-pop tab](docs/recap.png) |

<img src="docs/year-card.png" alt="Shareable year card" width="340">

*Names and covers are placeholders. K-pop features are switched on in these pictures; they're off until you turn them on.*

---

## What it does

| Area | What you get |
|---|---|
| **Library** | Artists, releases and tracks with decimal scores (1–10), standout tracks, tags, and a history of the scores you gave before |
| **Versions** | Remixes, language versions and special editions fold under the original, and a song keeps the same score on every release it's on |
| **Catalogue** | Artist search, cover art and discography sync from Deezer, or from Spotify if you add a key |
| **Now Playing** | Rate what's playing on Spotify |
| **Year Recap** | Awards limited to the year's music, with shareable year cards |
| **Discord** | Show the song, its score or your Album Run as your status |
| **Power Ranking** | Rank an artist's songs in head-to-head duels (Elo), with S–D tier lists |
| **Album Run** | Guided listen-and-rate of a release, with a wrap-up at the end |
| **Quick rate** | `Ctrl+Alt+R` rates the current Spotify track from anywhere in Windows |
| **Timeline** | Scores, gigs, duels, etchings and your favourite artists' releases in one stream, day by day |
| **Rating queue** | Everything unrated, one song at a time by keyboard: the songs you play most, releases you're almost done with, and releases that only miss their own score |
| **Etchings** | Leave a private line in the runout of a record. It stays hidden and comes back when you finish the record again |
| **Game overlay** | The playing song as a line of text on top of your game, with the opacity, size and position you choose. `Ctrl+Alt+O` hides it |
| **Releases** | Track upcoming singles, EPs, albums and rollouts. RUNOUT picks them up when they land on Spotify or Deezer |
| **Live** | Every gig and festival in one timeline: what's coming, what you thought, setlists. Festivals get a full planner for stages, clashes and playlists |
| **Last.fm** | Read-only scrobble stats and play counts next to your scores |
| **Lyrics** | Side panel for the playing song, with Korean romanization |
| **Sharing** | Score cards (PNG) and short review drafts for X |
| **Listening Sessions** | Plan a lineup to react to, with a clean stream view for OBS |
| **Stats** | Top lists, score distribution, per-artist and per-year views, and a to-do list |

### K-pop features

Off until you turn them on in Settings, so they stay out of the way if K-pop isn't your thing.

| Area | What you get |
|---|---|
| **Members** | The members of each group, with photos you can frame, your bias, and standout members on releases and tracks. Names and photos can be filled in from Wikidata |
| **Comebacks** | Releases scored as a whole: release, MV, pre-releases and performance, with weights you set. Concepts, album versions and merch are optional extras |
| **Bias Duel** | Rank members across the K-pop groups you choose, with a fancam search on YouTube for each |
| **K-pop recap** | A tab in Year Recap with its own awards and a month-by-month comeback calendar |

---

## First-time setup

Everything below is optional. Without any keys RUNOUT looks music up on Deezer, which needs no account.

### Spotify

Needed for Now Playing, Album Run, Quick rate, the game overlay and playlists. With a key, lookups use Spotify instead of Deezer.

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
| `runout.pre-v*.json` | A copy of your library from just before an update changed its format |
| `member-images\` | Member photos you picked yourself |
| `*-cache.json` | Caches. Safe to delete |

App updates never touch this folder.

---

## Privacy

RUNOUT has no server and collects nothing. It contacts these services directly from your PC:
Deezer or Spotify (music), GitHub (new versions, can be turned off), and, if you use those
features, Last.fm, LRCLIB, Wikidata and Wikimedia Commons, YouTube and your local Discord app.
Your API keys are stored as plain text in `settings.json` on your PC.

---

## Good to know

- **Closing the window** sends RUNOUT to the system tray. Use **Quit** in the sidebar or tray menu to exit. You can change this in **Settings → Window**.
- **`Ctrl+R`** saves and restarts the app.
- **RUNOUT only checks for new releases while it's open.** Anything released while it was closed shows up the next time you open it.
- **RUNOUT never controls Spotify playback.** It only reads what's playing.

---

## Development

You need [Node.js](https://nodejs.org) 22 or newer and Git.

```powershell
git clone https://github.com/skytt96/RUNOUT.git
cd RUNOUT
npm install
npm start        # run from source
npm test
npm run dist     # build dist\RUNOUT-Setup-<version>.exe
```

To release: raise `version` in `package.json`, push, and publish a release on GitHub with a
matching tag (`v1.2.0`). GitHub builds the installer and adds it a few minutes later.

Version numbers count releases, and the biggest change decides:

| Step | When |
|---|---|
| `1.4.0` → `1.4.1` | Only fixes and polish |
| `1.4.0` → `1.5.0` | At least one new thing you can do (`1.9.0` is followed by `1.10.0`) |
| `1.x` → `2.0.0` | RUNOUT becomes something bigger, or updating takes some care |

A published version is never changed; a fix gets the next number.

```
main.js          Window, tray, start-up and shutdown
main/            Everything else in the main process: library file and backups (store),
                 what the window can ask for (ipc), and one file per service
preload.js       Bridge between main process and UI
src/index.html   Page shell: the list of styles and scripts, in load order
src/app/         The app itself (core.js first, boot.js last)
src/*.js         Feature modules (*-core.js = logic without UI, the rest = UI)
src/css/         Styles, one file per area
src/vendor/      Bundled icon font
test/            npm test
build/           App icon
```

Scripts are plain `<script>` files that share globals, so a new file must be added to `src/index.html`.

**Pinned versions — don't change without testing:**

- `electron@39.8.10`. Electron 44+ changes the clipboard API and breaks copying share cards. **Don't run `npm audit fix --force`.** The remaining audit warnings only affect build tools, not the app.
- `electron-builder@26.15.3`
- `asar: false` keeps the installed files as plain files, so small fixes can be dropped into `resources\app\` without a full reinstall.

---

## About this project

I built RUNOUT for myself and share it as it is. Bug reports and ideas are welcome under
[Issues](https://github.com/skytt96/RUNOUT/issues), but I work on it when I feel like it, so
replies can take a while. The code is written with Claude, an AI assistant; the ideas,
decisions and complaints are mine.

RUNOUT isn't affiliated with Spotify, Deezer, Last.fm, Discord or any other service it uses.

## License

Copyright (C) 2026 skytt96. RUNOUT is free software under the [GNU General Public License v3.0](LICENSE):
use it, change it and share it. If you share a changed version, its source code has to be open under
the same licence. It comes without any warranty.

The bundled fonts (SIL Open Font License) and Tabler icons (MIT) keep their own licences, which are
next to their files.
