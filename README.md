# RUNOUT — Desktop App

A private, offline Windows app for tracking and scoring music you listen to.
No browser, no local server, no terminal window once it's installed —
just a normal Windows app with a taskbar icon.

Your library is a plain JSON file in `Documents\RUNOUT\runout.json`. Nothing
leaves your PC except direct calls to Spotify's API for metadata and cover art.

**Includes:** artist/discography tracking, decimal scoring with track-level
averages, member/bias tagging, Spotify search and discography sync, and a
Power Ranking duels with Elo ratings, and a Share card generator (album view → Share, or Power Ranking → Share top 10) that renders a clean summary
image you can copy to the clipboard or save as PNG.

---

## One-time build (do this once, on your Windows PC)

You need [Node.js](https://nodejs.org) installed (the LTS version). If
`node -v` works in a terminal, you already have it.

1. Put this whole folder somewhere on your PC (anywhere is fine, it's only
   needed for building — not where the app runs from afterward).
2. Open a terminal (PowerShell or Command Prompt) in this folder.
3. Run:

   ```
   npm install
   npm run dist
   ```

4. This produces an installer in the `dist` folder — something like
   `RUNOUT Setup 1.0.0.exe`.
5. Double-click that installer. It adds RUNOUT to your Start Menu and
   optionally puts a desktop shortcut down.
6. Once installed, you can delete this build folder — the installed app
   is fully self-contained.

Building takes a minute or two the first time (it's downloading Electron).

---

## Bringing your existing library across

If you've been using the browser/localhost version of this app before:

1. Find your old `mychart.json` or `runout.json` file (wherever your old
   `server.js` was running from).
2. Copy it into `Documents\RUNOUT\` **before** opening the app for the
   first time — name it `runout.json` (or `mychart.json`, either works,
   see below).
3. Launch RUNOUT from the Start Menu. It reads that file on first launch,
   migrates it if needed, and you're right back where you left off.

If a file named `mychart.json` is found and no `runout.json` exists yet,
it's automatically copied over and adopted — you don't have to rename
anything yourself.

If you skip this step, the app just starts with an empty library in the
same folder, and you can import a backup later from Settings → Export/Import.

---

## First launch — Spotify setup

The app works without Spotify (manual entry only), but linking it unlocks
search, cover art, discography sync, and app deep-links.

1. Open **Settings** in the app sidebar.
2. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard),
   log in, create an app.
3. Add exactly `http://127.0.0.1:43117/callback` as a Redirect URI. Spotify
   login (used for festival playlists) fails with "redirect_uri: Not matching
   configuration" without it.
4. Copy the Client ID and Client Secret into Settings in RUNOUT, hit Save,
   then Test Connection.

---

## Where everything lives

| Path | What it is |
|---|---|
| `Documents\RUNOUT\runout.json` | Your library. |
| `Documents\RUNOUT\runout.backup.json` | Auto-copy made on every app start. |
| `Documents\RUNOUT\runout.pre-v2.json` | One-time backup from schema migration, if it ran. |
| `Documents\RUNOUT\runout.pre-v4.json` | One-time backup made before the festival planner update. |
| `Documents\RUNOUT\runout.pre-v5.json` | One-time backup made before the release tracker update. |
| `Documents\RUNOUT\settings.json` | Spotify credentials + theme preference. |

Back up `runout.json` occasionally, or use Settings → Export for a dated copy.
"Open folder" in Settings jumps straight to this directory in Explorer.

---

## Updating the app later

If I hand you an updated version of this project:

1. Repeat the one-time build steps above with the new files.
2. Install the new version the same way (it installs over the old one).
3. Your data is untouched — it lives in Documents, completely separate
   from the installed app files.

---

## Power Ranking (Song Duels)

Rank every song by an artist against each other, two at a time. Open an artist
→ **Power Ranking** tab. The artist must be linked to Spotify.

1. **Build duel pool** pulls every track from the artist's main releases
   (albums, singles, compilations — never "appears on").
2. Alternate versions (remixes, sped up, instrumentals, live, acoustic,
   language versions, "ver." re-recordings) are unticked by default and
   labelled with why. Tick any you want in. The same song on a single, an
   album and a repackage is merged into one entry (same title, duration
   within 3 seconds); pick which release represents it from the dropdown.
3. **Lock pool** (minimum 4 songs), then **Duel**.

| Key | Action |
| --- | --- |
| ← / → | Left / right song wins |
| ↓ | Can't decide (counts as a draw) |
| Space | Skip, no rating change |
| Ctrl+Z | Undo last duel |
| Esc | Back to the ranking |

Ratings use chess Elo: every song starts at 1500, new songs move fast for
their first 10 duels, then settle. A song is "settled" after 8 duels; a pool
of N songs settles around N × 4 duels. Every duel is saved instantly, so stop
and resume whenever you like.

**Edit pool** adds new releases without touching existing ratings (new
songs start at 1500 and get paired first) and remembers songs you rejected.
**Reset ratings** clears all duels but keeps the song list.

**Tiers (S–D).** Songs are graded on a curve against the pool's own
ratings: S is 1.5 spreads above the average or more, A from 0.5, B within
0.5 of the average, C down to −1.5, D below. Tiers unlock once the pool
averages 3 duels per song (provisional, faded) and turn final at 6. Songs
near a boundary can still swap with their neighbours — that's inherent to
cutting a continuous scale into five bands. Switch with **List / Tiers**.

**Share** offers Top 10, Top & bottom 10, Full list and Tier list.
Provisional tier lists ask before sharing.

Duels never change your manual 1–10 scores. Where a pool song matches a
track in your library, its manual score shows next to its rating, and ⚡
flags songs whose duel rank and score rank are 10+ places apart.

---

## Releases

Track upcoming singles, EPs and albums from any artist — in your library or
not — and add them to your library the moment they're on Spotify.

- **Quick add** (top of the Releases page): artist, title, type, date. Dates
  can be exact (2026-11-03, 3/11/2026), a month (Nov 2026) or TBA. The
  Spotify icon next to the artist links a new artist to Spotify.
- **Paste** many at once, one per line: `2026-11-03 Artist - Title (EP)`.
- **Spotify check** runs when RUNOUT opens and on **Check now**. Releases due
  (dated up to tomorrow, month started, or TBA) are matched against the
  artist's newest Spotify releases. Matches appear under **Ready to add**;
  unsure matches ask "Is this it?" — RUNOUT never adds on a guess.
- **Spotify links:** paste an album or track link into the Artist box (or the link field) and artist, title, type and date fill in. A release that's already out goes straight to *Ready to add*.
- **Add to library** opens the same short form as Now Playing. Release type is
  taken from what you tracked, and a new artist's details are filled from
  Spotify (you pick the kind). It then adds the release with all its tracks,
  marked not listened so it shows in your Backlog.
- **Not this one** rejects a wrong match; **Dismiss** hides a release for good.
- **Watch** an artist (artist page or Releases → Watching) to see new
  Spotify releases you never typed in. Checked at most every 6 hours.
- Artist pages show an **Upcoming** strip with that artist's tracked releases.

RUNOUT only checks while it's open; anything released while it's closed
shows up next time you open it.

---

## Last.fm (Scrobbles)

Read-only: RUNOUT shows what you've scrobbled and never scrobbles anything itself.

**Setup:** get a free API key at last.fm/api/account/create (leave the callback URL empty; the shared secret isn't used). In **Settings → Last.fm**, enter your username and the key, then press **Test**.

- **Scrobbles page:** total scrobbles, since when, per day, top artists/albums/tracks for 7 days to all time, and your 50 most recent scrobbles. Each row shows your own score; track rows have a score box. Rating a track that isn't in your library finds it on Spotify and adds its release, the same way Listening Sessions do.
- **Play counts in the library:** artist pages, album headers and track rows show your all-time scrobble count.
- **Stats → To do → Played a lot, never rated:** your most-played tracks that have no score yet.

Last.fm data is cached for 6 hours in `lastfm-cache.json` next to your library, never inside `runout.json`. Use **Refresh** on the Scrobbles page for the latest recent list. Matching is by name, so a song Spotify scrobbled under a different spelling than your library (for example a Korean title vs. a romanized one) won't get a count.

## Listening Sessions

**Now Playing → Session** plans what you're about to react to: a single, an album, or a custom mix from several artists. Only one session exists at a time, and it's kept until you end it, including across restarts.

- **Build the lineup:** paste a Spotify track, album or playlist link (playlists: first 100 tracks; needs your Spotify login), or search for songs. You can also press **React** on a release in Releases or on an album page. Drag to reorder and give the session a title.
- **Follow along:** **Send to Spotify** creates or updates a private playlist in lineup order; play it and the session follows. The playing track is highlighted, with "Track 3 of 8" and your running average. RUNOUT never controls playback.
- **Rate live:** scores go straight into your library. Rating a track that isn't in your library adds its release (unlistened) without a dialog, so nothing pops up on stream. New artists get their Spotify image; check their kind afterwards (the wrap-up lists them).
- **Stream view:** a clean full-screen layout for capturing in OBS, sized for 1080p and 1440p. **Esc** leaves it.
- **Finish:** your lineup ranked, the average, and the best and lowest tracks. **Save image** exports a share card; **End session** clears the lineup. Your scores stay.

## Lyrics

The **lyrics button** on the Now Playing bar opens a side panel with the plain lyrics of the playing song, on any page. The page shrinks to make room, so nothing is covered (on screens under 1400 px wide the panel overlays instead).

- **Source:** lyrics come from LRCLIB (lrclib.net), a free, open lyrics database that needs no key. Coverage is crowd-sourced: popular songs are usually there, smaller acts may not be.
- **Korean:** Korean lyrics get an **Original / Romanized** switch. Romanization is done offline with Revised Romanization and the main pronunciation rules. English in the same line is kept as it is. It's an approximation, not an official transcription.
- **Cache:** lyrics are kept in `lyrics-cache.json` next to your library, never inside `runout.json`. Delete that file any time to clear it. Songs with no lyrics are re-checked after 7 days, or right away with **Refresh**.
- **Network:** LRCLIB is only contacted while the panel is open.

## Release scores and Stats

- **Release score on the album page:** click the big number to type a new score, then press Enter. *Use track avg* copies the current track average into the release score once. The two stay separate numbers, so things like coherence can still move the release score.
- **Stats tabs** (the artist, tag and year filters apply to all three):
  - **Top:** top 10 releases and tracks, with *Show all*.
  - **All releases:** every release with year, track average and score. Filter to Listened or Rated, and sort by score, track average, score-vs-average gap, year, artist or title. Scores can be typed in place.
  - **Artists:** ranked by average release score, with release count, % rated, track average and best release.
  - **Years:** average release score and best release per year, plus your strongest year.
  - **Distribution:** how your release or track scores spread from 1 to 10, with average, median and the share that are 9 or higher.
  - **To do:** listened releases without a score (rate them in place), releases you haven't listened to yet, and releases that are only partly rated.

## Small Spotify helpers

- **Clean up tags** (Settings → Library data, or the banner in *Tags from Spotify*): merges tags that only differ in spelling (kpop / k-pop / K-Pop) into one, using Spotify's spelling where Spotify has one. You review each merge first. Tags you type afterwards take the spelling already in your library.
- **Tags from Spotify** (Artists page): adds Spotify's genres as tags to artists already in your library. It starts with untagged artists; switch to *All linked* to top up the rest. You review per artist and can click a genre to leave it out. Tags are only ever added, never removed or renamed, and a genre you already have in another spelling (k-pop / kpop) is skipped. Only artists linked to Spotify can be checked.
- **Listened suggestion:** when every track on a release is heard or rated, RUNOUT offers to mark it as listened, either in a pop-up (after rating from Now Playing) or as a banner on the album page. *Not now* hides the suggestion for that release for good. Nothing is ever marked automatically.
- **New artists:** the debut year is suggested from their earliest release on Spotify, and the label from the release you're adding. Spotify's label is often the distributor, so check it.
- **Add artist dialog:** typing the name searches Spotify as you type. Picking a result links the artist, fills the image, and suggests the debut year.
- **Festivals → Lineup → Paste lineup:** paste an announcement, one act per line or comma-separated. Every name is matched against your library and Spotify on one review screen. Acts already in the lineup are skipped; anything ambiguous is flagged; unmatched names are added as plain names. Names that contain a comma, such as "Tyler, The Creator", need their own line.

## Linking artists to Spotify in bulk

When some artists aren't linked yet, the Artists page shows **Link N to Spotify**. It searches Spotify for each unlinked artist and shows the best match next to it:

- Exact name matches are ticked for you.
- When several Spotify artists share the name, or the name isn't an exact match, the row is left unticked. Pick the right one from the dropdown, or choose *don't link*.

Only the Spotify link is saved. Your names, images, kinds and scores stay as they are (an artist with no image gets Spotify's). Linked artists can be watched for new releases, synced, and matched exactly in Now Playing.

## Now Playing

A bar along the bottom shows what Spotify is playing on any of your devices, next to your RUNOUT score.

- **Rated tracks** show their score.
- **Unrated tracks** show *Unrated*. Type a score in the box to rate them.
- **Tracks not in your library** get *Add album to rate*. It opens a short form first: release type and year, plus kind, image (fetched from Spotify), debut, label, country and tags if the artist is new. Kind has no default, so you always choose it. *Add & rate* then adds the album (unlistened, unscored) and puts the cursor in the score box.
- **Heard flag:** the ear icon marks a track as heard without rating it. Rating a track also marks it heard. Album pages have the same toggle per track. An album's own *listened* flag is never changed by any of this.
- **Album in your library, track missing** (e.g. a synced release without tracks): RUNOUT fetches the album's tracks automatically, so you can rate straight away.
- **Matching other releases:** the single version of a song you rated on its album shows that score. Remixes, instrumentals and live versions count as different tracks.
- **The Now Playing page** (sidebar) adds your last 50 plays from Spotify, so you can catch up on what played on your phone. Use the *Not rated* filter to see what still needs a score.

Now Playing is read-only and never controls playback. It checks Spotify every 5 s while something plays and every 15 s while paused. It stops checking entirely while RUNOUT is hidden in the tray or minimised.

**One-time step:** log in to Spotify again from Settings (or from the Now Playing page) to grant the two new read-only permissions.

## Festivals

Plan festival days ahead, take the plan to your phone, review sets at home.
Sidebar → **Festivals** → **New festival**: dates, which days have music,
up to 10 stages in column order, walking time between stages (plus longer
walks for stages far apart), and when the festival day starts (default 06:00,
so a 01:30 set stays on the night before).

- **Lineup** — add acts as they're announced: Spotify search, a library
  artist, or a plain name. Set Must / Want / Maybe / Skip. Linked acts show
  your album average.
- **Timetable** — add sets one by one, or **Paste timetable**: one set per
  line (`Fri 21:30-23:00 Orange Artist`), a day name on its own line applies
  to the lines below, CSV works too. You see a preview before anything saves.
- **Planner** — stages as columns. Click a set to plan it. Clashes and tight
  stage changes (gap shorter than the walk) are labelled; free gaps of 45 min
  or more are shaded with a button to add a food/drinks break. The scissors
  icon lets you see only part of a set. **Suggest plan** fills the day by
  priority without clashes (undo in one click).
- **Export** — calendar file (.ics) with reminders, a phone wallpaper per
  day with "leave by" times, and a Spotify prep playlist (Must + Want acts in
  running order). Re-exporting updates the same calendar events and playlist.
- **Review** — each evening: Attended / Partial / Skipped / Missed, set
  score, review, moments and setlist. Reviewed sets show on the artist's
  **Live** tab (they never change album averages). **Recap** makes a share
  card of the festival's best sets.

**Spotify playlist login:** in your app at developer.spotify.com/dashboard,
add `http://127.0.0.1:43117/callback` as a Redirect URI, then Settings →
Spotify account → Log in. Without login, Export → Copy track links and paste
them into a Spotify desktop playlist (Ctrl+V).

---

## Tray and quitting

Clicking the window's X hides RUNOUT to the system tray, and it keeps running there. To bring it back, click the tray icon, choose **Open RUNOUT** from the tray menu, or launch RUNOUT again. Only one copy runs at a time.

To close RUNOUT completely, use **Quit** at the bottom of the sidebar or **Quit RUNOUT** in the tray menu. Both save first. If you'd rather the X close the app, set **Settings → Window → Close to tray** to Off.

**Ctrl+R** saves and restarts RUNOUT completely, the same as quitting and opening it again. Use it after copying in an update.

**Settings → Window → Start with Windows** opens RUNOUT when you log in. With Close to tray on, it starts quietly in the tray. The setting points at the RUNOUT.exe you turned it on from, so if you move or rebuild the app folder, switch it off and on again.

## About the `npm audit` warnings

If you saw `npm install` flag ~10 vulnerabilities (including one critical),
here's what that actually was and what I did about it:

Every flagged package was a dependency of **`electron`** or **`electron-builder`**
— both listed only as `devDependencies`. None of that code ships inside the
installed RUNOUT app; it's exclusively used on your PC while running
`npm run dist`. Real-world exposure for a personal, local-only app was
already close to zero.

That said, I pinned `electron` to `39.8.10` and `electron-builder` to
`26.15.3` (up from `31.0.0`/`24.13.3`), which resolves 9 of the 10 findings,
including the critical one. I deliberately did **not** jump to the version
`npm audit fix --force` suggests (`electron@44.2.0`) — Electron 44 tears out
the classic `clipboard` module API in favor of an async, `ClipboardItem`-based
one, which would have silently broken the Share card's copy-to-clipboard
button. 39.8.10 patches every advisory that had a fix below that line.

The one remaining flag (`extract-zip`, high severity) has no newer version
published on npm at all — it's a dependency of `electron` itself, used only
to unzip Electron's own prebuilt binary during install. It never runs as
part of the app you actually use.

`package-lock.json` is included in this project so `npm install` reproduces
exactly this dependency tree rather than drifting to something untested.

---

## Getting future updates without a full reinstall

Once you've rebuilt with this version of `package.json` (the one that has
`"asar": false`), the installed app's files sit on disk as plain files
instead of being sealed into a single archive. That means most future
changes — new features, bug fixes, UI tweaks — can be applied by just
swapping a file, no reinstall needed.

**Where the installed files live:**

```
%LOCALAPPDATA%\Programs\RUNOUT\resources\app\
```

(Paste that path into File Explorer's address bar — `%LOCALAPPDATA%` expands
automatically. Inside you'll find `main.js`, `preload.js`, and `src\index.html`,
same as this project folder.)

**The patch workflow, going forward:**

1. Ask for the change here, same as always.
2. I'll hand you the specific file(s) that changed — usually just
   `src/index.html`, sometimes `main.js` too if it's a backend-side feature.
3. Close RUNOUT completely (check it's not sitting in the system tray).
4. Replace the matching file(s) in the path above with the new ones.
5. Reopen RUNOUT. Done — no terminal, no rebuild, no reinstall.

**When you DO still need a full rebuild:**
- I add a new npm package to `main.js` (e.g. a new library for some feature)
- The Electron version itself needs bumping
- You want the Start Menu entry / version number to reflect a new release

For those cases it's back to `npm install` + `npm run dist` + reinstall,
same as the first time — but that should be rare. The vast majority of
feature requests are pure `index.html` (and occasionally `main.js`) changes.

---



**Build fails on `npm install`** — make sure Node.js is actually installed
(`node -v` in a terminal should print a version).

**App opens but Spotify features don't work** — check Settings, make sure
Client ID/Secret are saved, and hit Test Connection to see the exact error.

**Want to see the raw data file** — Settings → Open folder.
