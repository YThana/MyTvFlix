# MyTvFlix

Watch the movies and series stored on your computer on a Google TV, over the home Wi-Fi, without copying them to a pendrive.

A small **Server** runs on the computer that has the videos (Mac, Windows or Linux). The **TV App** on the Google TV finds it on the Wi-Fi by itself and shows your **Library** like a streaming service: posters, Continue Watching, Series by Season, subtitles, and playback that picks up where you stopped. Nothing is converted or uploaded anywhere; the videos stay where they are.

**📖 Step-by-step guide with screenshots, for Mac and Windows: [ythana.github.io/MyTvFlix](https://ythana.github.io/MyTvFlix/)**

<img src="docs/assets/dashboard.png" alt="The Server's settings page: the Server, TVs, Media Folders, the TMDB key and the Library status" width="560">

## What you need

- A **Google TV** (or another Android TV) on the same Wi-Fi as the computer.
- A **Mac, Windows or Linux computer** with your videos, which is on while you watch. On Windows the installer has everything; elsewhere it needs **Node.js 22.13 or newer** ([nodejs.org](https://nodejs.org), or `brew install node` on a Mac).
- Optional, but worth it: a free **TMDB key**, which brings posters, descriptions and episode names (see step 2).

## 1. Start the Server

On a **Mac or Linux** computer, in Terminal:

```sh
npx --allow-scripts=ffmpeg-static mytvflix
```

or install the `mytvflix` command once and start it with `mytvflix`:

```sh
npm install -g --allow-scripts=ffmpeg-static mytvflix
mytvflix
```

`--allow-scripts=ffmpeg-static` lets npm download ffmpeg, which the Server uses to read videos and take pictures from them; it never converts anything. If the Mac asks whether Terminal may find devices on your local network, select **Allow**: without it the TV can't find the Server.

On **Windows**, download `MyTvFlix-Setup-<version>.exe` from the [Releases page](https://github.com/YThana/MyTvFlix/releases) and run it. It needs no administrator rights. The Server then sits as an **icon by the clock** (click it to open its settings). The first time it starts, Windows asks whether MyTvFlix may use the network: tick **Private networks** and select **Allow**, and make sure your Wi-Fi is set to **Private** (Settings → Network & internet → Wi-Fi → your network → Network profile type). SmartScreen may warn that the program is unknown: **More info → Run anyway**.

The Server prints its settings page address, **http://localhost:8800**. That page only opens on this computer.

## 2. Add your Movies and Series

Open **http://localhost:8800** in the computer's browser (or run `mytvflix open`):

- Under **Media Folders**, paste the full path of each folder with videos, for example `/Users/you/Movies` or `D:\Movies` (Explorer's **Copy as path** works), then **Add folder**. Subfolders are included, and videos copied in later show up on the TV by themselves within about 15 seconds.
- Under **TMDB key**, paste your key and **Save key**. To get one: make a free account at [themoviedb.org](https://www.themoviedb.org), then Settings → API; either the API key or the API Read Access Token works. Without a key everything still works, with a picture from each video instead of a poster.

MyTvFlix works out what each file is from its name, so messy names are fine: `www.Site.example - Black Gold (2026) Tamil HQ HDRip - 1080p.mkv` becomes *Black Gold (2026)*. Names work best with:

- **Movies:** the title and the year, `Black Gold (2026).mkv`.
- **Series:** the series name and an episode code, `Malcolm in the Middle S01E02.mkv` (or `1x02`), or folders like `Malcolm in the Middle/Season 1/`.
- **Subtitles:** a `.srt` file with the video's name, next to it: `Black Gold (2026).srt`, or `Black Gold (2026).en.srt` to say its language. Subtitles inside the video file work too.

The **Library status** on the settings page lists files that couldn't be read or found no match on TMDB; renaming them fixes most.

## 3. Start at login

So the TV always finds the Server, tick **Start MyTvFlix when I log in** on the settings page (or run `mytvflix autostart on`). The Server then starts in the background whenever you log in to this computer. The Windows installer turns this on for you. On a Mac or Linux, use the installed `mytvflix` command (`npm install -g`) for this rather than `npx`, whose copy npm may clean away.

## 4. Install the TV App

The TV App isn't on the Play Store: you install it from this computer, over the Wi-Fi. Once per TV, with the remote:

1. On the TV: **Settings → System → About**, then select **Android TV OS build** 7 times, until it says you are a developer.
2. **Settings → System → Developer options → Wireless debugging**: turn it on.
3. Select **Pair device with pairing code**. The TV shows an IP address & Port and a 6-digit code; on the computer, run:

   ```sh
   mytvflix tv pair 192.168.1.20:37045 482913
   ```

Then install, with the **IP address & Port** shown on the Wireless debugging screen itself (not the pairing one):

```sh
mytvflix tv install 192.168.1.20:41235
```

This downloads the TV App that goes with your Server (the same version) from the Releases page, checks it, and installs it. To update the TV App later, run `mytvflix tv install` again: an update keeps its settings. The TV's port changes when it restarts; the command says when to look it up again.

Older TVs without Wireless debugging have **Network debugging** instead: give the TV's IP address with port `5555` (`mytvflix tv install 192.168.1.20:5555`) and select **Allow** on the TV the first time.

The settings page's **Install the TV App** section does the same, with a pairing form and an **Install** button. Both need Android's `adb` tool; when it is missing, they say how to get it (`brew install --cask android-platform-tools` on a Mac, `winget install Google.PlatformTools` on Windows, `sudo apt install adb` on Ubuntu or Debian).

## 5. Watch

Open **MyTvFlix** on the TV (Apps → See all). It looks for the Server on the Wi-Fi and connects by itself; with two Servers (say a Mac and a laptop) it asks **Which Server?**, and it remembers your choice.

- **Home** shows a featured Title, then **Continue Watching**, **Recently Added**, **Movies** and **Series**. **Search**, **All Movies** and **All Series** are at the top.
- Pick a Movie and **Play**, or a Series, a Season and an Episode. Stopped part-way? It offers **Resume**, and the Movie or Episode waits in Continue Watching. When an Episode ends, the next one starts after a 10-second countdown.
- In the player, **Left** and **Right** skip 10 seconds (hold to scrub). The controls have **Start over**, **Episodes**, **Subtitles** and **Audio**. Your subtitle choice is remembered for the next film. If a file's subtitles come before (or after) the words, **Subtitles → Timing → Earlier / Later** fixes it, and the fix is remembered for that file.
- During an Episode's opening titles, **Skip intro** shows: press OK to jump past them. The Server finds each Episode's Intro by itself, from a chapter named Intro in the file or by comparing the sound of the Season's Episodes (so it needs at least two Episodes of a Season). While it works through new Episodes, the Series page shows "Finding intros… 12 of 24 Episodes", and the settings page shows its progress.
- What you have watched (✓ Watched, and where you stopped) is kept on the Server, so every TV in the house sees it.

## When something's wrong

Run **`mytvflix doctor`** (or **Doctor** on the settings page). It checks what usually stops the TV finding or playing from the Server, and says how to fix each:

- the Server isn't running, or another program has its ports;
- the computer isn't on a home network;
- on a Mac, the **Local Network** permission is off (System Settings → Privacy & Security → Local Network);
- the Server's announcement doesn't reach the Wi-Fi;
- on Windows, the firewall blocks it or the Wi-Fi isn't set to **Private**;
- a Media Folder can't be read, there is no TMDB key, or start at login is off.

On the TV:

- **Can't find your Server**: check that the computer is on, awake and on the same Wi-Fi, then **Try again**. **Type address** takes the TV App address the Server prints (for example `192.168.1.8:8801`) as a backup.
- **This Movie can't be played on this TV**: the TV can't decode that file (some old or unusual formats). Another copy of the film usually plays.

## Keep the computer awake

While the TV plays, and for 5 minutes after, the Server keeps the computer from going to sleep by itself (turn this off with **Keep awake** on the settings page). It can't stop a laptop sleeping when its **lid is closed**:

- **Mac:** a closed Mac sleeps unless it is plugged in with a display connected. Keep the lid open.
- **Windows laptop**, while plugged in:
  1. **Settings → System → Power & battery → Screen, sleep & hibernate timeouts** (Windows 10: **Power & sleep**): set **When plugged in, put my device to sleep after** to **Never**. Turning the screen off is fine.
  2. **Control Panel → Hardware and Sound → Power Options → Choose what closing the lid does**: set **When I close the lid → Plugged in** to **Do nothing**, then **Save changes**. The laptop can then sit closed by the TV.

## The `mytvflix` command

| Command | What it does |
| --- | --- |
| `mytvflix start` (or just `mytvflix`) | Runs the Server here until Ctrl+C or `mytvflix stop` |
| `mytvflix status` | Whether the Server is running, its version, the **TV App address**, the settings page and the Library counts |
| `mytvflix stop` | Stops the Server, wherever it was started |
| `mytvflix open` | Opens the settings page, starting the Server in the background first if needed |
| `mytvflix autostart on\|off\|status` | Starts the Server at every login, or stops doing so |
| `mytvflix doctor` | Checks what stops the TV finding or playing from the Server, each with a fix |
| `mytvflix tv pair\|check\|install` | Installs or updates the TV App on the TV over the Wi-Fi |
| `mytvflix help [command]` | Help for each command, with all its options; `mytvflix --version` prints the version |

The Server keeps its settings, Library and pictures in its data folder: `~/Library/Application Support/MyTvFlix` on a Mac, `%APPDATA%\MyTvFlix` on Windows. Uninstalling MyTvFlix on Windows keeps that folder.

## Security

MyTvFlix is made for a home Wi-Fi, where everyone on it is trusted:

- **Anyone on the same Wi-Fi can browse and stream from the Server**, unless you turn on **Only approved TVs** (below). There are no accounts or passwords. The TV App port (8801) answers only this computer and devices on the home network (private, link-local and loopback addresses); anything else gets 403. Don't use MyTvFlix on a shared or public network, such as a dormitory, office or café Wi-Fi.
- **Only this computer can change the settings.** The settings page (8800) listens on 127.0.0.1 only and refuses requests from other web sites open in the browser.
- **Never expose the Server to the internet.** Don't forward its ports on your router or put it behind a tunnel: it is not built for that.
- **The TMDB key** stays on this computer. It is never printed or logged, and the settings page only ever shows its last 4 characters.

### Only approved TVs

To decide which TVs may watch, tick **Only approved TVs can watch** on the settings page. From then on:

- A TV you haven't allowed shows **Allow this TV on <your computer>** and a 4-digit code. The settings page shows "<TV name> wants to watch, code 4821": check the codes match, and select **Allow** (or **Deny**). The TV goes on to Home by itself, and is remembered: each TV does this once.
- The settings page lists the approved TVs. **Remove** stops that TV at once, even mid-film, and it shows its code again.
- Nothing else (VLC, a browser) can watch while it is on. Untick it to let every device on the Wi-Fi watch again.

To report a security problem, open a GitHub issue without the details and ask for a private contact, or use GitHub's private vulnerability reporting on this repository if it is turned on.

## Working on MyTvFlix

- [docs/development.md](docs/development.md): running from the source, how the Server and TV App work, the HTTP API, tests, and releasing.
- [CONTRIBUTING.md](CONTRIBUTING.md): how to send a change.
- [GLOSSARY.md](GLOSSARY.md) for the words used here, and [docs/adr/](docs/adr/) for the main decisions.

## License

MIT: see [LICENSE](LICENSE).

<img src="docs/assets/tmdb-logo.svg" alt="TMDB" height="14">

Posters, descriptions and other details come from [TMDB](https://www.themoviedb.org); TMDB's own terms apply to them. This product uses the TMDB API but is not endorsed or certified by TMDB. The settings page and the TV App's **Settings** screen carry the same notice.
