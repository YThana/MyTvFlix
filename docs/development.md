# Developing MyTvFlix

This is for working on MyTvFlix itself: running it from the source, how its parts work, the HTTP API, the tests, and releasing. To use MyTvFlix, start with the [README](../README.md); to send a change, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## The repository

- `server/`: the **Server** (Node.js + TypeScript), which runs on the home computer and streams the Library. It is also the `mytvflix` command.
- `tv-app/`: the **TV App** (Kotlin, Jetpack Compose for TV, Media3) for Google TV.
- [`GLOSSARY.md`](../GLOSSARY.md): the words used everywhere (Library, Title, Version, Match, Watch Progress, …), in the code too.
- [`docs/adr/`](adr/): the main decisions and why they were made.
- `website/`: the help website for users, [ythana.github.io/MyTvFlix](https://ythana.github.io/MyTvFlix/). Plain HTML and CSS with no build step: open `website/index.html` in a browser to preview it. `.github/workflows/pages.yml` publishes it to GitHub Pages when it changes on `main`. Its screenshots are in `website/assets/screens/`; take settings page screenshots from a Server with a demo Library, never your own.
- `.github/workflows/`: continuous integration, releases and the website.

## Server

Requires Node.js 22.13 or newer.

```sh
cd server
npm install
npm start
```

`npm start -- <command>` runs the `mytvflix` command from the repository (`npm start` alone is `mytvflix start`); the [command reference](https://ythana.github.io/MyTvFlix/commands.html) lists them.

In a terminal, `npm start` shows the live monitor (`server/src/monitor.ts`), and the other commands use colours (`server/src/cli-look.ts`). Add `-- --plain` for the log line by line. When the output isn't a terminal, every command prints plain text: tests, scripts and the examples in these docs rely on it, so keep the two apart. The monitor draws from a thread of its own (`server/src/terminal-writer.ts`), because a paused terminal must not stop the Server from streaming.

### Ports, settings and the data folder

The settings are kept in the Server's database (`library.db` in the data folder, below). They can also be given at start-up, which saves them in the settings: `--media-folder <path>` (repeat it for several, or set `MYTVFLIX_MEDIA_FOLDER`) and `--tmdb-key <key>` (or `MYTVFLIX_TMDB_KEY`), for example `npm start -- --media-folder ~/Documents/movies`. The settings page port is 8800 (change it with `--settings-port` or `MYTVFLIX_SETTINGS_PORT`).

The Server listens on the local network on port 8801 (change it with `--port` or `MYTVFLIX_PORT`) and prints the address the TV App can use, for example `TV App address: http://192.168.1.8:8801`. It only answers this computer and devices on the home network (private, link-local and loopback addresses); anything else gets 403.

The Server also announces itself on the home Wi-Fi (mDNS/DNS-SD, service type `_mytvflix._tcp`) with its name, API port and a Server id, so the TV App finds it without typing an address. The announcement follows the computer's IP address when it changes. The Server id is created once and kept in the Server's data folder (macOS `~/Library/Application Support/MyTvFlix`, Windows `%APPDATA%\MyTvFlix`; change it with `--data-folder` or `MYTVFLIX_DATA_FOLDER`), so the TV App recognises the Server after a restart. To see the announcement on the Mac: `dns-sd -B _mytvflix._tcp`. On Windows, the firewall must allow UDP port 5353 in, and the Wi-Fi network must be set to **Private**.

### The settings page

The settings page, **http://localhost:8800**,, opens in the computer's browser (the Server prints this address, and reminds you when there are no Media Folders yet). The page only opens on the Server computer itself: it listens on 127.0.0.1 only, and refuses any request that does not come from this computer for this page (so other devices on the Wi-Fi, and other web sites open in the browser, can't change the settings). On it you can:

- add **Media Folders** (type or paste the full path, for example `D:\Movies` or `/Users/you/Movies`; Windows' "Copy as path" quotes are fine) and remove them. Movies and Series from every Media Folder are merged into one **Library**. A new Media Folder is scanned and watched at once; a removed one stops being watched and its Titles leave the Library (no files are deleted). A Media Folder that can't be read (say an unplugged drive) is marked on the page and its Titles are hidden from the TV App until it can be read again; their Matches and Watch Progress are kept, so they come back as they were.
- paste the **TMDB key** (see below). It is saved, never shown again (only its last 4 characters) and never logged; matching starts as soon as it is saved.
- see the **Server**: its name, version, the **TV App address** and its process;
- see the **TVs** that reached the Server since it started, most recent first, with when they were last seen. The TV App names itself in its User-Agent (`MyTvFlix/<version> (<TV name>)`, the name set in the TV's settings), so the page shows the TV's name and TV App version, and marks a TV App older than the Server **Out of date**, with an **Update** button that installs the TV App again (see Installing on the TV), or **Newer than this Server**; other devices show their address only. This list is kept in memory only;
- see when a newer MyTvFlix is out (a banner at the top), and turn the daily check off under **Updates** (see [Updates](#updates));
- turn on **Only approved TVs**, and allow or deny the TVs that ask to watch (below);
- see the **Library status**: how many Movies, Series and Episodes, how many Titles have no Match, whether a scan is running (with how many files have been read), and the files that couldn't be read or have no Match, with their paths, so you can rename them.
- see the **Log**: the last 200 lines the Server logged, also when it runs in the background.

### Only approved TVs

Off by default: any device on the home network can browse and stream. With **Only approved TVs** on (settings page, see `server/src/approved-tvs.ts`), the TV App port answers only Approved TVs:

- A TV that isn't approved gets `401 { "error": "approval-needed" }` on every route except `GET /v1/server` and pairing. The TV App then asks to be approved (`POST /v1/pairing`) and shows **Allow this TV on <Server>** with a 4-digit code. The settings page lists the request with the same code and the TV's name (from its User-Agent), with **Allow** and **Deny**. Only the settings page can answer a request: it opens on the Server computer alone.
- The TV App checks its request (`GET /v1/pairing/:id`, with the id only it was given) every 2 seconds. Once allowed it gets a random token, once, keeps it by Server id, and sends it as `Authorization: Bearer <token>` on every request: the API, Artwork, subtitles and streams (a header on the player's requests, never in a URL). Only the token's SHA-256 is stored, in `library.db`, and tokens are never logged.
- A request waits 5 minutes at most (the TV then asks again, with a new code), and 5 at most wait at once (more get 429).
- **Remove** next to an Approved TV takes its token away at once: its open streams are cut, its next request gets 401, and the TV App goes back to its pairing screen.
- Other apps (such as VLC) can't watch while it is on. The Web App (below) has its own rule. Turning it off lets every device watch again; the Approved TVs are kept for the next time it is on.

`mytvflix doctor` reports whether it is on, and the TVs waiting to be allowed.

### The Web App (phones and tablets)

`http://mytvflix.local/` is the Library in a phone's or tablet's browser (`server/src/web-app.ts`; its page is in `web-app-page.ts`, and the player in `web-app-player.ts`). The page uses the same `/v1` API as the TV App, so Watch Progress is shared. [ADR 7](adr/0007-web-app-as-hls-over-http.md) says why it works as it does.

**Its address.** The Server announces the name `mytvflix.local` (`announce.ts`) and also listens on port 80, so there is no port to type. When port 80 can't be used (another web server, or Linux without the right to), the address is `http://mytvflix.local:8801`; when another device on the Wi-Fi has the name, it is the computer's own name. Port 80 answers just as the API's port does. A Server started with `--port 0` leaves the short address alone.

**Who can use it.** Every browser is approved once, whether or not Only approved TVs is on: with a QR code from the settings page (**Phones and tablets**), `mytvflix qr` or `p` in the live monitor, or with a 4-digit code allowed on the settings page. The QR code is the address with a random secret after the `#`; it works once, for 10 minutes, and is kept in memory only. Its token is an `HttpOnly`, `SameSite=Strict` cookie, which also opens `/v1` while Only approved TVs is on. Removing the browser ends what it is playing.

| Request | Answer |
| --- | --- |
| `POST /web/pairing` `{ touch }` | Ask to be approved: `201 { code, name, server, settingsPort }`; the request's id is in a cookie |
| `GET /web/pairing` | `{ status: "waiting" \| "denied" \| "allowed" }`; on `allowed` it sets the token cookie. `404` once the code has run out |
| `POST /web/invitation` `{ invitation, touch }` | What a scanned QR code sends: `{ status: "allowed" }` and the token cookie, or `404` when it was used or ran out |
| `GET /web/session` | `{ server, browser }`, or `401` when the browser isn't approved |
| `POST /web/play` `{ versionId, audio, startSeconds, hevc }` | `201 { playlistUrl, subtitles: [{ url, language, label }] }`. `422` with an `error` for the viewer when the file can't be played |
| `GET /web/play/:id/index.m3u8`, `init.mp4`, `<n>.m4s`, `subtitles/<key>.vtt` | The playback as HLS, with subtitles as WebVTT (`?offset=<ms>` for another timing than the saved one) |
| `GET /web/play/:id/pictures/<seconds>.jpg` | A small picture of that moment, for the time line |

**Playing** (`server/src/playback.ts`). The pieces are cut at the file's own keyframes, by one `ffmpeg` per playback, which starts again wherever the browser seeks to. H.264 and HEVC pictures are copied; anything else becomes H.264. The sound becomes stereo AAC. Nothing is written to disk: `ffmpeg` waits once it is a minute ahead, and stops after 90 seconds without a request.

The player has its own controls, and draws the subtitles itself, so they can look and move as the viewer likes. The browser's own player, with its own subtitles, is only used where a page can't draw: full screen on an iPhone, and picture in picture.

### The Library: scanning and watching

On start the Server scans every Media Folder and its subfolders, cleans up each video's file name into a **Movie** (title and year, for example `www.1TamilMV.fr - Black Gold (2026) Tamil HQ HDRip - 1080p - HEVC …` becomes *Black Gold (2026)*) or an **Episode** of a **Series** (from `S01E02`, `s1e2` or `1x02` codes, or a `Series Name/Season 1/` folder layout), probes it with the bundled ffmpeg (duration, resolution, audio and subtitle tracks) and saves the **Library** in a database file, `library.db`, in the same data folder. Unchanged files are not probed again on the next start.

While it runs, the Server watches the Media Folders: a video copied in appears in the Library (and on the TV) within about 10–15 seconds of the copy finishing, a deleted one disappears, and a Season or Series left without Episodes goes with it. A file still being copied is only picked up once it has stopped growing, its end has been written (Windows Explorer gives a new file its full size, filled with zeros, before copying into it) and no other program holds it open for writing. Moving or renaming a file keeps its Movie or Episode id, because ids come from the cleaned-up name, not the path. Changes made while the Server was stopped are picked up by the full rescan on the next start.

### Updates

The Server asks GitHub's API for the project's latest release (`GET https://api.github.com/repos/YThana/MyTvFlix/releases/latest`, so pre-releases are left out; `MYTVFLIX_LATEST_RELEASE_URL` points elsewhere, as the tests do) when it starts and then at most once a day, an hour later after a failed try (`server/src/updates.ts`). It sends nothing but that request, with the User-Agent `mytvflix/<version>`. What it found is kept in the settings (`library.db`), so a restart doesn't ask again. The **Check for new versions** switch on the settings page turns it off (`update_check` = `off`). Versions compare by number, a pre-release before its release (`0.10.0` is newer than `0.9.2`; `0.3.0-rc.1` is older than `0.3.0`).

A newer version shows on the settings page (a banner, and the **Updates** section with **Check now**), in `mytvflix status` (`Update: …`), in the Doctor (**Updates**) and, on Windows, on the tray icon (a notification, and **Update to MyTvFlix <version>** on its menu). How to update depends on how the Server was installed:

- **npm** (Mac, Linux): `mytvflix update` runs `npm install -g --allow-scripts=ffmpeg-static mytvflix@<version>`, then, if the Server was running, stops it and starts the new one in the background with the same data folder and ports. Start at login runs the same paths, so it keeps working.
- **The Windows installer** (`MyTvFlix.exe`): **Update now** on the settings page (or the tray's Update) downloads `MyTvFlix-Setup-<version>.exe` into the data folder's `updates` folder, checks it against the release's `SHA256SUMS` (a file that doesn't match is never run or kept), and runs it with `/SILENT /SUPPRESSMSGBOXES /NORESTART`. The installer stops the Server, keeps the start at sign-in choice, and its postinstall step starts the new Server and opens the settings page, which reloads.
- **From the repository:** `git pull`, then restart.

The TV App and the Server share one version number and must match. The TV App asks `GET /v1/server` for the Server's version when Home opens: when the Server is newer, Home offers an **Update** button right under the top bar (no Wireless debugging needed). Selecting **Update** asks once for Android's **Install unknown apps** permission if needed, downloads `MyTvFlix-<version>.apk` from the Server (`GET /v1/tv-app`, behind Only approved TVs — the Server checks it against the release's `SHA256SUMS` and caches it in its `tv-app` folder), verifies the `X-MyTvFlix-SHA256` checksum and APK header on the TV (never installing a file that doesn't match), and installs it with Android's `PackageInstaller`. When the TV App is newer than the Server, Home says to update MyTvFlix on the computer. The Doctor's **TV Apps** check names TVs whose TV App differs.

### Start at login

`mytvflix autostart on` (or the **Start at login** switch on the settings page) starts the Server in the background whenever you log in, so the TV finds it without anyone opening a Terminal. It changes the next login only: the Server running now keeps running, and `off` doesn't stop it. A data folder or ports other than the defaults are kept in what it starts.

- **macOS:** a LaunchAgent, `~/Library/LaunchAgents/com.mytvflix.server.plist`. macOS may show a "Background item added" notice; it is listed under System Settings → General → Login Items. The Server logs to `server.log` in its data folder.
- **Windows:** the sign-in entry the installer's **Start MyTvFlix when I sign in** option makes (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, value `MyTvFlix`), so the installer, the command and Task Manager → Startup apps all show the same setting.
- **Linux:** a systemd user service, `~/.config/systemd/user/mytvflix.service`. User services start when you log in; to start it at boot without logging in, run `loginctl enable-linger` once.

It runs the Server with the absolute paths in use when it was turned on (Node and the Server's script, or `MyTvFlix.exe`). After upgrading Node or moving MyTvFlix, `mytvflix autostart status` says it is broken: run `mytvflix autostart on` again.

### Keep awake

While the TV is playing, and for 5 minutes after the last stream (so a pause, seeking or the next Episode don't count as stopping), the Server keeps the computer from going to sleep by itself: macOS `caffeinate -i`, Windows `SetThreadExecutionState` (from a hidden PowerShell, like the tray icon) and Linux `systemd-inhibit`. On macOS, `pmset -g assertions` lists it while the TV plays. Each ends by itself if the Server stops, however it stops. It is on by default; turn it off with the **Keep awake** switch on the settings page, or start with `--no-keep-awake` (saved; `--keep-awake` turns it back on).

### Intros and Credits (Skip intro and Next episode)

After each scan, the Server looks for the Intro and Credits of every Episode file it hasn't checked yet (`server/src/intros.ts`), in the background and one file at a time, so it never holds up the Library or streaming; a file is checked again only if it changes. A chapter in the file named like an Intro ("Intro", "Opening", "OP", "Opening Credits", "Main Title", "Theme Song"; 5 s to 5 minutes long) or Credits ("Credits", "End Credits", "Ending", "ED", "Outro", "Closing Credits"; 5 s to 10 minutes long, in the second half of the Episode) is used first. Otherwise its first 10 minutes (at most half the Episode) for the Intro, and its last 10 minutes (at most a third of the Episode) for the Credits, are compared with up to four other Episodes of the same Season, nearest first (`server/src/intro-audio.ts`): each is turned into an audio fingerprint, the two are compared at every time shift, and the longest stretch they share (10 s to 2.5 minutes for Intros, 10 s to 5 minutes for Credits) is kept. Of what the partners give, the span most of them agree on is kept. If at least 15 s of unique, non-silent sound follow the Credits (or at least 15 s follow a Credits chapter), the Episode is marked as having a **Post-credits scene**. No AI and nothing online: it is the same method as Chromaprint, about a second or two per Episode. An Episode alone in its Season (and with no matching chapter) is checked once another Episode of the Season arrives. While it works, the TV App's Series page says "Finding intros and credits… 12 of 24 Episodes" (or "Finding credits…" when backfilling) for the Season shown (asking again every 10 s until done), Episode rows say "Finding intro and credits…" or "Intro and credits need another Episode of this Season", and an Episode that starts playing before its Intro or Credits are found gets them once found (the player asks again every 30 s). The results are kept in the `intros` and `credits` tables of `library.db`; when finding by sound improves (`INTRO_FINDER_VERSION`, `CREDITS_FINDER_VERSION`), Episodes where none was found are checked again.

### Matches and Artwork (TMDB)

The TMDB notice ("This product uses the TMDB API but is not endorsed or certified by TMDB", with TMDB's logo) is in the README, on the settings page and on the TV App's **Settings** screen.

With a free TMDB key (themoviedb.org → Settings → API: the v3 API key or the API Read Access Token both work), the Server looks up each Title in TMDB: Movies by clean title and year, Series by title, plus Season and Episode details of matched Series. The **Match** supplies the English title, description, year, rating, running time, genres and **Artwork** (poster, background image, episode thumbnails). Artwork is downloaded once into the `artwork` folder inside the data folder and served from there, so browsing works while the internet is down. A matched Title's id comes from its TMDB id, so differently named files of the same film become one Movie; to fix a wrong Match, rename the file. A Title with no Match (or with no key) still appears, with a frame grabbed from its video by the bundled ffmpeg as its picture (and each of its Episodes, a frame from its own video as its thumbnail). Lookups that fail because TMDB can't be reached are tried again on the next scan; a Title TMDB doesn't know is looked up again after a week.

When several TMDB entries fit the name and year equally well, the one whose **Original language** the file points to wins (`server/src/language-hints.ts`). The hint comes from the language tags in the file's name (`Tamil`, `Tam + Tel`; not `English Subs`), then its folders and Media Folder (`Tamil/`, `Hindi Movies/`), then its audio tracks. Each can narrow down the ones before it but not contradict them: `Kannada/X [Tamil + Kannada].mkv` is Kannada. English audio is no hint (it is the most common dub, and what many tools write by default), and neither is any language of a file or folder that says *Dubbed*. Files with the same name settle it together, so a Movie's Versions and a Series' Episodes stay on one Match. A better title or year always beats the language, and when no entry is in that language the best fit is still the Match. Lookups are remembered by name and languages. A Library matched before this keeps its Matches until each is looked up again, once, on the next scan with internet.

Paste the key on the settings page. It can also be given at start-up, which saves it in the settings; either way it is never printed or logged:

```sh
MYTVFLIX_TMDB_KEY=<your key> npm start
# or: npm start -- --tmdb-key <your key>
```

### Windows package

Each release's Windows installer is built on GitHub's Windows machine (see [Releasing](#releasing)). To build it yourself: the build runs on Windows, because `MyTvFlix.exe` is made from the Windows `node.exe` that runs it and `npm ci` downloads the Windows ffmpeg there. On the laptop itself (or any Windows 10/11 x64 PC), in PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS        # Node.js 24 (the exe gets this Node version)
winget install JRSoftware.InnoSetup     # Inno Setup 6, which makes the installer
git clone https://github.com/YThana/MyTvFlix.git
cd MyTvFlix\server
npm ci                                  # also fetches ffmpeg.exe (ffmpeg-static)
npm run package:windows                 # runs scripts/build-windows-package.ts (steps in scripts/windows-package-steps.ts)
```

This makes `server\dist\windows\MyTvFlix-Setup-0.1.0.exe` (and `server\dist\windows\app\`, the same program as a plain folder that runs as is). The steps: the Server is bundled into one file (esbuild), injected into a copy of `node.exe` as a Node single executable application (postject), made a windowless program (no console window at sign-in), and packed with `ffmpeg.exe` by Inno Setup (`server/packaging/windows/MyTvFlix.iss`). `MyTvFlix.exe` is not signed, so Windows SmartScreen may warn on first run: **More info → Run anyway**.

### HTTP API (v1)

| Endpoint | What it returns |
| --- | --- |
| `GET /` and `/web/…` | The Web App, for phones and tablets: see [The Web App](#the-web-app-phones-and-tablets) |
| `GET /v1/server` | Server info: `{ id, name, version }` (`id` is the same id the Server announces on the Wi-Fi). Always open, even with Only approved TVs on |
| `POST /v1/pairing` | Ask to be approved (Only approved TVs, above): `201 { id, code, name, expiresInSeconds }`, or `{ status: "not-needed" }` when the switch is off; `429` when 5 requests are already waiting |
| `GET /v1/pairing/:id` | The request's status: `{ status: "waiting" }`, `{ status: "denied" }`, `{ status: "allowed", token }` (given once), or `{ status: "not-needed" }`; `404` once it has run out |
| `GET /v1/home` | The Home screen: `{ featured, rows: [{ id, title, items: [TitleSummary] }] }`. `featured` is the most recently added Title that has a catalogue background image (else the most recently added one), with the Title-detail fields (no `versions`/`seasons`), or `null` for an empty Library. Rows, in order: `continue-watching` (see below), `recently-added` (newest first; a Series counts as added when its newest Episode was), `movies` and `series` (A–Z), up to 30 Titles each; empty rows are left out |
| `GET /v1/movies?sort=title&genre=Drama&offset=0&limit=50` | Browse Movies: `{ items: [{ id, kind: "movie", title, year, posterUrl, watched }], offset, limit, total }` (`limit` 1–200). `watched`: a Watched Movie, or a Series whose every Episode is Watched. `sort` is `title` (A–Z, the default; a leading "The"/"A"/"An", case and accents ignored) or `added` (newest first, as in Recently Added). `genre` (optional) is a name from `/v1/genres`: only Titles whose Match has that genre |
| `GET /v1/series?sort=title&genre=Drama&offset=0&limit=50` | Browse Series, same options and shape with `kind: "series"`; a Series counts as added when its newest Episode was |
| `GET /v1/search?q=gold&offset=0&limit=50` | Search Movies and Series by title, ignoring case, accents and punctuation: `{ query, items: [TitleSummary], offset, limit, total }`. Titles that start with the query come first, then the rest, each A–Z. An empty query finds nothing |
| `GET /v1/titles/:id` | Title detail: `{ id, kind, title, year, posterUrl, backgroundUrl, description, rating, runtimeMinutes, genres }` plus, for a Movie, `watched, progress, streamUrl, versions: [Version]`, and for a Series, `seasons: [{ number, episodeCount, name, posterUrl }]` |
| `GET /v1/titles/:id/seasons/:number` | Season detail: `{ seriesId, seriesTitle, number, name, description, posterUrl, episodes: [{ id, season, episode, name, description, runtimeMinutes, thumbnailUrl, watched, progress, streamUrl, versions: [Version] }] }` |
| `GET /v1/artwork/:id` | An Artwork image (or grabbed frame) from the Server's cache, with its image content type |
| `GET /v1/genres` | Genres of the Library's Titles: `{ items: [{ name, movieCount, seriesCount }] }` (A–Z) |
| `PUT /v1/titles/:id/progress` | Report Watch Progress of a Movie: body `{ positionSeconds, durationSeconds? }` (without a duration, the best Version's is used). Answers `{ watched, progress }`. At 90% of the duration the Movie becomes Watched and its progress is cleared (`progress: null`). `progress` is `{ positionSeconds, durationSeconds }` or `null`; it belongs to the Movie, so renaming or moving its file keeps it |
| `PUT /v1/episodes/:id/progress` | Report Watch Progress of an Episode, the same way — reaching the Episode's Credits also marks it Watched even below 90% |
| `GET /v1/episodes/:id/next` | The Episode that plays when this one ends: `{ next: { seriesId, ...Episode } }` in Season and Episode order (the first Episode of the next Season after a Season's last), or `{ next: null }` after the last Episode of the last Season |
| `GET /v1/titles/:id/stream` | Play a Movie: streams its best Version (ranges as below) |
| `GET /v1/episodes/:id/stream` | Play an Episode: streams its best Version |
| `GET /v1/versions` | Every video file (`.mkv`, `.mp4`, `.avi`, `.m4v`, `.mov`) in the Library: `{ items: [Version] }` |
| `GET /v1/versions/:id/stream` | The file as it is, with HTTP range requests (`206 Partial Content`) so players can seek |
| `GET /v1/versions/:id/subtitles/:number` | A sidecar subtitle of the Version, as UTF-8 SubRip (`application/x-subrip`); files in UTF-16 or Windows-1252 are re-encoded |
| `GET`/`PUT /v1/versions/:id/subtitle-timing` | The Version's subtitle timing, `{ "offsetMs": 800 }`: the TV App shows its subtitles that much later (negative: earlier), up to 10 s either way. `0` (the default) resets it. Every Version in the API also has it as `subtitleOffsetMs` |
| `GET /v1/intros` | How far the Server has got finding Intros: `{ checking: { episodeId, seriesTitle, season, episode } | null, queued, done, waiting }` (counts of Episode Versions). The settings page's Library status shows it too |
| `GET /v1/tv-app` | The checked TV App APK matching this Server's version (`MyTvFlix-<version>.apk`), from the `tv-app` cache or GitHub Releases (checked against `SHA256SUMS`), with `X-MyTvFlix-Version` and `X-MyTvFlix-SHA256` headers. Behind Only approved TVs |

The `continue-watching` row (first on Home, left out when empty, up to 30 entries, most recent first; the rules are in `server/src/watch-progress.ts`) holds every Movie with unfinished Watch Progress and one Episode per Series: its most recently played Episode if unfinished, else the next unwatched Episode after its most recently Watched one (across Seasons). Each entry is the Movie's or Series' TitleSummary plus `progress` (where to resume; `null` for a next Episode not started yet) and `episode` (`null` for a Movie; for a Series, the Episode as in Season detail).

A Version is `{ id, fileName, path, size, durationSeconds, width, height, audioTracks: [{ language, codec, channels }], subtitleTracks: [{ language, codec }], sidecarSubtitles: [{ number, language, fileName, url }], streamUrl, subtitleOffsetMs, intro, introStatus, credits, creditsStatus, postCreditsScene }` (`path` is inside its Media Folder; the `id` comes from the file's full path, so the same file name in two Media Folders is two Versions); the probe fields are `null` (or empty) when the file could not be read. A sidecar subtitle is a `.srt` file in the same folder with the same base name: `Movie.srt`, or `Movie.en.srt` / `Movie.eng.srt`, whose suffix gives its `language` (otherwise `null`). Subtitles built into the file are the `subtitleTracks`. `intro` is where an Episode's Intro is, `{ startSeconds, endSeconds }`, for Skip intro; it is `null` for a Movie, and for an Episode until the Server has found its Intro or if it has none it can find (see Intros and Credits above). `introStatus` says how far the Server has got: `found`, `none` (checked, none found), `checking` (now), `queued` (not reached yet) or `waiting` (alone in its Season with no Intro chapter, checked once another Episode arrives); `null` for a Movie. `credits` (`{ startSeconds, endSeconds }` or `null`) and `creditsStatus` (the same values as `introStatus`, or `null` for a Movie) give where an Episode's Credits are; `postCreditsScene` (`boolean`) is `true` when a Post-credits scene follows them. Artwork URLs (`posterUrl`, `backgroundUrl`, `thumbnailUrl`) are paths on the Server, or `null` when there is none (yet); match details are `null` (and `genres` empty) for a Title with no Match, whose `posterUrl` and `backgroundUrl` are a frame from its video; an Episode with no catalogue thumbnail (every Episode of a Series with no Match) has a frame from its own video as its `thumbnailUrl`. Title and Episode ids come from the identity rule in `server/src/identity.ts` (the TMDB id once matched, else normalised title and year; an Episode is its Series plus season and episode), not from file paths, so several files with the same identity (say a 720p and a 1080p copy in different folders) are one Movie or Episode with several Versions. `versions` are listed best first (highest resolution, then highest average bitrate; see `server/src/best-version.ts`), and the Movie or Episode `streamUrl` plays the first one; its response's `Content-Location` header names the Version served.

The settings page uses a small JSON API of its own, on the settings port only (never on the TV App's port): `GET /api/settings` → `{ mediaFolders: [{ path, available }], tmdbKey: { set, ending } }`; `GET /api/status` → `{ movies, series, episodes, titlesWithoutMatch, scanning, scanProgress: { filesRead, filesFound } | null, unreadableFiles: [{ path }], unmatchedFiles: [{ path, title }] }`; `POST` / `DELETE /api/media-folders` with `{ path }` (400 with an `error` explaining a refused path); `PUT /api/tmdb-key` with `{ key }` (an empty key removes it); `GET /api/approved-tvs` → `{ on, pending: [{ id, kind, code, name, appVersion, expiresAt }], approved: [{ id, kind, name, appVersion, approvedAt, lastSeen }] }`, `PUT /api/approved-tvs` with `{ on }`, `POST /api/approved-tvs/requests/:id` with `{ allow }`, and `DELETE /api/approved-tvs/:id` (Remove), each answering the same shape; `POST /api/web-app/invitation` → `201 { url, address, svg, expiresAt }`, the QR code that lets one phone or tablet in; `GET /api/update` → `{ on, current, latest: { version, url } | null, available, checkedAt, error, how: "installer" | "npm" | "source", instructions, canInstall }` (also in `/api/status` as `update`), `PUT /api/update` with `{ on }`, `POST /api/update/check` (check now) and, where `canInstall`, `POST /api/update/install` (`202 { message }` once the installer runs). Changes must be sent as `application/json`, and from the page itself when the browser sends an `Origin`.

To try a stream without the TV App, open `http://<TV App address>/v1/versions`, copy a `streamUrl`, and play `http://<TV App address><streamUrl>` in VLC (Media > Open Network Stream) on another device on the same Wi-Fi.

### Tests

```sh
cd server
npm test
```

Tests start the real Server on a random port, pointed at a temporary Media Folder of tiny sample videos generated with the bundled ffmpeg (`ffmpeg-static`), and only use the HTTP API. TMDB is replaced by an in-memory fake catalogue (`server/test/fake-catalogue.ts`), so tests never use the network or a key.

## TV App

Kotlin, Jetpack Compose for TV and Media3 ExoPlayer. It needs JDK 17 and the Android SDK (platform `android-37`, build-tools 36 or newer). Dependency versions live in `tv-app/gradle/libs.versions.toml`. The app runs on Android 8.0 (API 26) and newer; every Google TV runs Android TV 10 or newer.

### What it does

The TV App finds the Server on the Wi-Fi by itself (typing its address stays as a backup) and opens on **Home**: a large featured banner (the newest Title with a background image, with **Play** and **More info**), then sideways-scrolling rows of posters: **Continue Watching** (when there is something to continue), **Recently Added**, **Movies** and **Series**. Home is fetched again each time you come back to it, so new and deleted videos show up, and focus returns to the poster you left from. A Movie opens its **Movie page** (background image, title, year, rating, running time, genres, description and **Play**); a Series opens a list of its Episodes by Season (its genres and description fold away while you move down the Episodes, so more of them fit, and come back on the first Episode or the Season picker). Playback is full screen. Any arrow key shows the player controls: play/pause, back 10 s and forward 10 s buttons and a progress bar you can move along with left and right. The remote's media keys (play/pause, rewind, fast-forward) work too.

The top bar has **Home**, **Search**, **Movies** and **Series**, and on the right **Settings** (on Home, the Server's name with a gear). Movies and Series show the whole Library as a grid of posters, **A–Z** or **Recently added**, with a row of genres to show only one (genres come from the Matches); the grid loads more as you scroll down. Search has an on-screen keyboard worked with the D-pad: the matching Movies and Series appear beside it as you type, ignoring capitals and accents (`amelie` finds *Amélie*).

In the player, **Left** and **Right** on the remote skip back or forward 10 seconds, even with the controls hidden; holding one scrubs along the timeline, faster the longer it is held, and playback carries on from where you let go. **Back** with the controls on screen hides them; with them hidden, Back leaves the player. While an Episode's Intro plays, **Skip intro** shows in the bottom corner: with the controls hidden, OK plays on from the end of the Intro (with the controls shown, OK works them as usual); it goes by itself once the Intro is over. The player controls also have **Start over** (play from the beginning), **Episodes** (while an Episode plays), **Subtitles** and **Audio** buttons. Episodes opens the Series' Episodes beside the picture, which keeps playing: a Season picker, then the Season's Episodes with ✓ Watched, Watch Progress and the playing one marked. Picking another Episode saves where this one got to and plays it from its own Watch Progress; Back closes the panel. Subtitles lists Off, the subtitles built into the file and the `.srt` files next to it. Subtitles start off; the last choice (off, a language, or on with a track that has no language, such as a plain `Movie.srt`) is remembered on the TV and applied to the next Movie or Episode (a track with no language, else the first track, for the last case). While subtitles are on, the Subtitles panel also has **Timing** for a file whose subtitles come before (or after) the words are said: **Earlier** and **Later** move them 0.1 s a press, up to 10 s either way, while the video plays on (it pauses for a moment as the subtitles reload), and **Reset** puts them back as in the file. The timing is saved on the Server for that file, so it is already right next time, on every TV. Audio lists the file's audio tracks: by default the TV picks one it can play, and a track it can't decode is marked and can't be picked. The audio language picked in one Episode carries on into the next Episode played from the player (when its file has that language). A Movie or Episode the TV can't decode shows **This Movie can't be played on this TV** (or **This Episode …**) instead of a black screen; one whose file has gone from the Server shows **This Movie is no longer in the Library**; Back returns to the page. If the Server goes away during playback (computer asleep, off the Wi-Fi), the player shows the start-up screen **Can't find your Server: check that the computer is on and connected to Wi-Fi**; Watch Progress stays as last reported, and **Try again** resumes from there once the Server answers. Leaving the TV App with the player open (Home button, TV off) pauses and stops the player, which gives up its decoders, sound output and connection; coming back, even the next day, loads the video afresh where it was, paused.

From the start:

1. Start the Server (see the [README](../README.md)).
2. Open MyTvFlix on the TV. It looks for Servers on the Wi-Fi for a few seconds:
   - one Server found: it connects by itself;
   - several found (for example the Mac and the laptop): it asks **Which Server?**;
   - none found: **Can't find your Server: check that the computer is on and connected to Wi-Fi**, with **Try again** and **Type address**.

   The Server used last is remembered, by its Server id, and the TV App goes straight to it next time, even if its IP address changed.
3. Pick a Movie with the arrow keys and press OK to open its page, then **Play**; or pick a Series to see its Episodes by Season and press OK on one. Back returns to the previous screen.
4. Stopped part-way? The Movie page then shows **Resume from 30:30** instead of **Play**, and an Episode resumes where it stopped. Played past 90% (or reaching an Episode's Credits, when known), a Movie or Episode is marked **✓ Watched** (on its poster, page and in the Episode list). Watch Progress is kept on the Server, for the whole household, and follows the Movie or Episode if its file is renamed or moved.
5. **Continue Watching**, the first row on Home, holds first the Movies and Episodes you stopped part-way, most recent first, then the next unwatched Episode of each Series you finished an Episode of (the first Episode of the next Season after a Season's last), the most recently finished first. Each Series shows once: an Episode stopped part-way wins over its Series' next Episode. OK resumes it straight away. When an Episode's Credits start, the player shows **Next episode in 10 seconds** in the corner with **Next episode** (focused: OK plays it at once) and **Watch credits** (Back dismisses it too and playback goes on). When a **Post-credits scene** follows the Credits, there is no countdown: the panel says *"There's a scene after the credits"* and offers **Skip to scene** (focused), **Next episode** and **Watch credits**, keeping the end-of-file countdown after the scene. When no Credits were found, or when the file ends after a Post-credits scene, the player shows **Next episode in 10 seconds** with **Play now** (focused) and **Cancel** (Back cancels too); then the next Episode plays. There is no countdown after a Movie or the last Episode of the last Season.
6. To switch Server, open **Settings** at the top of the Home screen.
7. With **Only approved TVs** on at the Server, a TV it hasn't approved shows **Allow this TV on <Server>** and a 4-digit code: allow it on the Server's settings page, and the TV App goes on to Home by itself. A TV removed there goes back to that screen, even while playing.

Typing the address by hand stays available as a backup (**Type address**): use the `TV App address` the Server prints, for example `192.168.1.8:8801` (the port can be left out when it is 8801).

### Build

```sh
cd tv-app
echo "sdk.dir=$HOME/Library/Android/sdk" > local.properties   # your Android SDK folder; this file is not committed
./gradlew assembleRelease
```

The APK is `tv-app/app/build/outputs/apk/release/app-release.apk`: optimised, because a debug build (`assembleDebug`) runs several times slower and makes scrolling and focus moves stutter on a TV. It is signed with your computer's debug key, so the TV accepts it without the Play Store, and it installs over a debug build (keeping Watch Progress and settings). The APKs on GitHub Releases are signed with the project's release key instead (see Releasing).

### Installing on the TV

To install a build: `mytvflix tv install --apk tv-app/app/build/outputs/apk/release/app-release.apk` (the TV's one-time setup is on the website's [Install the TV App](https://ythana.github.io/MyTvFlix/tv-app.html) page). Without `--apk`, it installs the TV App that goes with the `mytvflix` running it (the same version: Server 0.2.0, TV App 0.2.0), downloaded from the project's GitHub Releases (`MYTVFLIX_RELEASES_URL` points elsewhere, as the tests do), checked against the release's `SHA256SUMS` (a file that doesn't match is refused) and kept in the data folder's `tv-app` folder, so installing on a second TV downloads nothing.

It connects, installs (`adb install -r`, so an update keeps the TV App's saved Server and choices), compiles the TV App fully so it is smooth from its first launch, and disconnects. The address is remembered, so the next update is just `mytvflix tv install`; the port changes when the TV restarts, though, and the command then says to look it up again. `mytvflix tv check <ip:port>` only checks that the TV answers. The settings page's **Install the TV App** section does the same: the setup steps, a pairing form, and an Install button, which installs the release that goes with the Server. A TV App file of your own is installed with `mytvflix tv install --apk <file>`.

### Tests

```sh
cd tv-app
./gradlew testDebugUnitTest
```

Screen-logic (ViewModel) tests run on the computer, with no TV or emulator. They talk to a fake Server (OkHttp's `MockWebServer` serving prepared API answers) through the real Server Client, so the HTTP and JSON handling is tested too.

## Continuous integration

Every pull request and every push to `main` runs `.github/workflows/ci.yml` on GitHub Actions: the Server's type check and tests on Node 22 and 24, the npm package check (`npm run check:pack` in `server/`: the package holds the `mytvflix` command and nothing else, and it runs), the TV App's unit tests and release build, and gitleaks over the whole history (findings checked by hand and allowed are in `.gitleaksignore`).

## Releasing

Pushing a version tag makes a release (`.github/workflows/release.yml`): the CI checks, then the release-signed TV App, the Windows installer (built on GitHub's Windows machine), a **GitHub Release** with `MyTvFlix-<version>.apk`, `MyTvFlix-Setup-<version>.exe` and `SHA256SUMS`, and last the Server on **npm** with provenance, by npm's trusted publishing (no npm token). The version comes from the tag: `v0.2.0` makes the Server `0.2.0` and the TV App versionName `0.2.0`, versionCode `200` (major × 10000 + minor × 100 + patch). A tag such as `v0.2.0-rc.1` makes a pre-release (npm tag `next`).

### Owner: one-time setup

1. **Make the release key** for the TV App, once, outside the repository (`*.jks` is never committed):

   ```sh
   keytool -genkeypair -v -keystore ~/mytvflix-release.jks -alias mytvflix -keyalg RSA -keysize 4096 -validity 36500
   ```

   It asks for a keystore password and a key password.
2. **Back it up**, with both passwords, somewhere other than this computer (a password manager takes the file as an attachment). Every update of the TV App must be signed with this same key: with the key lost, the next release can only be installed by uninstalling the TV App first.
3. **Add the repository secrets** (GitHub → Settings → Secrets and variables → Actions, or with `gh`, which asks for each value so it stays out of your shell history):

   ```sh
   base64 -i ~/mytvflix-release.jks | gh secret set ANDROID_KEYSTORE_BASE64
   gh secret set ANDROID_KEYSTORE_PASSWORD
   gh secret set ANDROID_KEY_ALIAS          # mytvflix
   gh secret set ANDROID_KEY_PASSWORD
   ```

4. **Let this workflow publish to npm**, on the day of the release (trusted publishing: npm checks the run's GitHub identity, so no npm token is kept anywhere). On npmjs.com → **mytvflix** → **Settings** → **Trusted publishing** → **GitHub Actions**:
   - Organization or user: `YThana`, Repository: `MyTvFlix`, Workflow filename: `release.yml`, Environment name: empty;
   - allow direct publishing with **`npm publish`** (new trusted publishers allow only `npm stage publish` unless it is ticked).

   npm doesn't check this when it's saved: the next release's npm job shows whether it works, and a new trusted publisher that hasn't published within 2 days must be made again. Once a release has published this way, choose **Require two-factor authentication and disallow tokens** under **Settings** → **Publishing access**, delete the old token (npmjs.com → Access Tokens) and the `NPM_TOKEN` secret (`gh secret delete NPM_TOKEN`). Provenance (and trusted publishing) needs the repository to be **public**, and `repository.url` in `server/package.json` to name it.
5. Try it: Actions → **Release** → **Run workflow** is a dry run. It builds the three files with the version you type (and the release key, once the secrets are there), keeps them with the run as the artifact `MyTvFlix-<version>`, and publishes nothing.

To build a release-signed APK on your own computer, put the same four values in `~/.gradle/gradle.properties` (`ANDROID_KEYSTORE_FILE=/Users/you/mytvflix-release.jks`, `ANDROID_KEYSTORE_PASSWORD=…`, `ANDROID_KEY_ALIAS=mytvflix`, `ANDROID_KEY_PASSWORD=…`), or set them as environment variables. Without them, `./gradlew assembleRelease` signs with the debug key as before.

### Make a release

```sh
git tag v0.2.0
git push origin v0.2.0
```

Watch it under Actions → Release. A missing secret stops the release with a message naming it, before anything is published.

**The first release-signed TV App** can't install over a TV App built at home (signed with a computer's debug key): Android refuses an update signed with another key. Uninstall the TV App on the TV once (Settings → Apps → MyTvFlix → Uninstall, or `adb uninstall com.mytvflix.tv`), then install the release. The TV App forgets its Server and subtitle choice (it finds the Server again by itself); Watch Progress, Watched and subtitle timings are kept on the Server.
