# MyTvFlix

Watch the Movies and Series on your computer on your Google TV, over the home Wi-Fi. No pendrive, no copying, no account.

![The TV App's Home screen: a featured Movie with its description, Play and More info, the top bar with Home, Search, Movies, Series and the Server's name, and Continue Watching](https://ythana.github.io/MyTvFlix/assets/screens/tv-home.jpg)

[▶ **Watch the product film**](https://ythana.github.io/MyTvFlix/#film) (1:21, narrated, with captions)

## What it does

- **Looks like a streaming app:** posters, descriptions, **Continue Watching** and Series by Season for the videos already on your computer (with your own free TMDB key).
- **Skip intro, Credits & Post-credits scenes:** jumps past opening titles, offers **Next episode** as closing credits begin, and detects **Post-credits scenes** (offering **Skip to scene** and never auto-playing past them).
- **Subtitles your way:** built-in or `.srt` subtitles, simultaneous lines stacked cleanly, Earlier / Later timing offset, and custom size, colour and background.
- **Voice search & multi-TV sync:** say a title into the remote, and pick up where you stopped on any TV in the house.
- **iPad, iPhone and Android too:** scan a QR code (`mytvflix qr`), or open `http://mytvflix.local` and allow the device once with a 4-digit code. Nothing to install.
- **Private & self-updating:** stays on your home Wi-Fi with optional **Only approved TVs** (4-digit code); update with `mytvflix update` and let the TV App update itself from Home or **Settings → Check for updates**.

## Install

Works on **Mac, Windows and Linux** (Node.js 22.13 or newer):

```sh
npm install -g --allow-scripts=ffmpeg-static mytvflix
mytvflix
```

`--allow-scripts=ffmpeg-static` lets npm download ffmpeg, which the Server uses to read your videos and take pictures from them. For phones and tablets it also repackages a video while it plays. Your files are never changed.

Then open `http://localhost:8800` on the same computer (or run `mytvflix open`) to add your Media Folders and install the TV App. On Windows, MyTvFlix also shows a tray icon by the clock.

## Common commands

```sh
mytvflix                  # start the Server here
mytvflix open             # open settings (starts in the background if needed)
mytvflix status           # check if running, TV App address and Library counts
mytvflix monitor          # watch the running Server live in the terminal
mytvflix qr               # show a QR code that opens MyTvFlix on an iPad or phone
mytvflix autostart on     # start quietly at login (no console window on Windows)
mytvflix doctor           # check firewall, Wi-Fi, folders and setup issues
mytvflix tv install       # install the TV App over Wi-Fi (first time)
mytvflix update           # update the Server and restart it
mytvflix stop             # stop the running Server
```

## Setup

Follow the [step-by-step guide](https://ythana.github.io/MyTvFlix/) (with pictures):

- [Mac and Linux](https://ythana.github.io/MyTvFlix/mac.html)
- [Windows](https://ythana.github.io/MyTvFlix/windows.html) (one-click installer with no Node.js needed, or npm in PowerShell)
- [Install the TV App](https://ythana.github.io/MyTvFlix/tv-app.html)
- [Using the TV App](https://ythana.github.io/MyTvFlix/watching.html)
- [Commands](https://ythana.github.io/MyTvFlix/commands.html)
- [Help and troubleshooting](https://ythana.github.io/MyTvFlix/help.html)

## Requirements

- **Node.js 22.13** or newer
- A **Google TV** (or another Android TV)
- Both on the **same home Wi-Fi**

---

MIT licensed. Source and issues on [GitHub](https://github.com/YThana/MyTvFlix). Posters and details come from [TMDB](https://www.themoviedb.org); this product uses the TMDB API but is not endorsed or certified by TMDB.
