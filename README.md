<div align="center">

<img src="website/assets/logo.svg" alt="" width="88">

# MyTvFlix

**Your movies and series, on your Google TV.**<br>
Watch the videos stored on your computer on the TV, over your home Wi-Fi.<br>
No pendrive, no copying, no account.

[**📖 Step-by-step guide**](https://ythana.github.io/MyTvFlix/) · [**Mac**](https://ythana.github.io/MyTvFlix/mac.html) · [**Windows**](https://ythana.github.io/MyTvFlix/windows.html) · [**Download**](https://github.com/YThana/MyTvFlix/releases/latest) · [**Help**](https://ythana.github.io/MyTvFlix/help.html)

[![Latest release](https://img.shields.io/github/v/release/YThana/MyTvFlix?label=release&color=e8a33d)](https://github.com/YThana/MyTvFlix/releases/latest)
[![npm](https://img.shields.io/npm/v/mytvflix?color=e8a33d)](https://www.npmjs.com/package/mytvflix)
[![License: MIT](https://img.shields.io/badge/license-MIT-e8a33d)](LICENSE)

</div>

<br>

<a href="https://ythana.github.io/MyTvFlix/#film"><img src="docs/assets/product-film.jpg" alt="Watch the MyTvFlix product film: 1 minute 21 seconds, narrated, with captions" width="100%"></a>

<br>

<img src="docs/assets/how-it-works.svg" alt="How it works: your computer with your Movies and Series folders, your home Wi-Fi, and your Google TV showing them like a streaming app" width="100%">

## What it does

<img src="website/assets/screens/tv-home.jpg" alt="The TV App's Home screen: a featured Movie with its description, Play and More info, the top bar with Home, Search, Movies, Series and the Server's name, and Continue Watching" width="100%">

<img src="website/assets/screens/tv-series.jpg" alt="A Series page on the TV: Season 1 and its Episodes with thumbnails and descriptions" width="49%"> <img src="website/assets/screens/tv-playing.jpg" alt="Playing a film on the TV, with its title, the timeline and the controls" width="49%">

- 🎬 **Looks like a streaming app.** Posters, descriptions, **Continue Watching** and Series by Season, for the movies and series already on your computer.
- ▶️ **Picks up where you stopped**, on any TV in the house. **Skip intro** jumps past opening titles, and **Next episode** starts when closing credits begin — with **Skip to scene** so you never miss a post-credits scene.
- 💬 **Subtitles your way.** Built into the video or a `.srt` file. Fix their timing, and choose their size and colour.
- 🎙️ **Voice search.** Say a title instead of typing it.
- 🖥️ **A live monitor in your terminal.** `mytvflix` shows your Library, your TVs and the log as they change.
- 📱 **On your iPad and phone too.** Scan a QR code with the camera and carry on where the TV stopped.
- 🔒 **Stays at home.** Your videos never leave your home Wi-Fi, and your files are never changed. There are no accounts and no tracking.

## What you need

- A **Google TV** (or another Android TV).
- A **Mac, Windows or Linux computer** with your videos, on the same Wi-Fi as the TV.
- About **15 minutes**, once.

## Get started in 3 steps

The [**step-by-step guide**](https://ythana.github.io/MyTvFlix/) walks through each step with pictures. In short:

### 1. Start MyTvFlix on your computer

**🍎 Mac or Linux.** Install [Node.js](https://nodejs.org) (the LTS version), then open Terminal and run:

```sh
npm install -g --allow-scripts=ffmpeg-static mytvflix
mytvflix
```

<img src="website/assets/screens/terminal-monitor.png" alt="The live monitor in a terminal: Running, the TV App address, the Library with a scan in progress, two TVs, two Media Folders and the log" width="620">

If the Mac asks whether Terminal may find devices on your local network, select **Allow**.

**🪟 Windows.** Download **`MyTvFlix-Setup-<version>.exe`** from the [latest release](https://github.com/YThana/MyTvFlix/releases/latest) and run it (no Node.js needed). If Windows warns "Windows protected your PC", select **More info → Run anyway**. When the firewall asks, allow **Private networks**. Or, with Node.js 22.13+, the same `npm install -g --allow-scripts=ffmpeg-static mytvflix` and `mytvflix` commands work in PowerShell too (with the tray icon and every `mytvflix` command).

👉 Full steps: [Mac](https://ythana.github.io/MyTvFlix/mac.html) · [Windows](https://ythana.github.io/MyTvFlix/windows.html)

### 2. Add your Movies and Series folders

Open **[http://localhost:8800](http://localhost:8800)** on the computer: that's the settings page (on Windows, click the MyTvFlix icon by the clock). Paste the path of each folder with videos and select **Add folder**.

<img src="website/assets/screens/settings-folders.png" alt="The settings page: Media Folders with two folders added, and a box to add another" width="620">

For posters and descriptions, add a free **TMDB key** on the same page. The [guide](https://ythana.github.io/MyTvFlix/mac.html) shows how to get one in 2 minutes.

> 💡 **Messy file names are fine.** MyTvFlix works out what each file is. It works best with names like `Black Gold (2026).mkv` for movies and `Malcolm in the Middle S01E02.mkv` for episodes.

### 3. Put the TV App on your TV

The TV App isn't on the Play Store: you send it once from your computer to the TV over the Wi-Fi. After that, it updates itself right on the TV.

1. On the TV, turn on **Developer options** (Settings → System → About, then select **Android TV OS build** 7 times) and then **Wireless debugging**.
2. On the computer's settings page, under **Install the TV App**, pair with the TV and select **Install**.

👉 Full steps, with pictures: [Install the TV App](https://ythana.github.io/MyTvFlix/tv-app.html)

**That's it!** Open **MyTvFlix** on the TV. It finds your computer by itself. 🍿

### On an iPad, iPhone or Android device

There is nothing to install. You do this once per device, on the same Wi-Fi:

1. On the computer's settings page, under **Phones and tablets**, select **Connect with a QR code**. (In a terminal: `mytvflix qr`.)
2. Point the device's camera at it and open the link. That's it: MyTvFlix opens, and the device is allowed to watch.

Or type **`http://mytvflix.local`** in its browser. It shows a 4-digit code: check that it matches on the settings page and select **Allow**. If that address doesn't open (some older Android phones), use the other one the settings page shows.

To open it like an app, choose **Share → Add to Home Screen**. (It may ask to be allowed once more there.)

While watching: tap for the controls, double-tap the left or right side for 10 seconds back or forward, hold for 2× speed, and drag along the time line to see where you land. **Subtitles & audio** has the subtitles' size, colour and timing.

## Something not working?

Open the settings page and look at **Doctor**, or run `mytvflix doctor`. It checks what usually goes wrong and tells you how to fix each thing.

<img src="website/assets/screens/settings-doctor.png" alt="The Doctor on the settings page: a list of checks with green ticks, and one tip with its fix" width="620">

The most common fixes:

- **The TV can't find the computer.** Make sure both are on the same Wi-Fi and the computer is awake. On a Mac, allow **Local Network** for Terminal. On Windows, set your Wi-Fi to **Private**.
- **A video won't play.** The TV can't play that file's format; another copy of the film usually works.
- **The wrong poster.** Rename the file to `Title (Year)`. If films in different languages share the name, add the language: `Title (Year) Tamil`.

More in [Help](https://ythana.github.io/MyTvFlix/help.html). Still stuck? [Open an issue](https://github.com/YThana/MyTvFlix/issues/new) and tell us what you see.

### 🤖 Asking an AI assistant for help

You can give an AI assistant (Claude, ChatGPT, Copilot…) this page's link and ask it to help you set up MyTvFlix or fix a problem. It's written up for them in [`AGENTS.md`](AGENTS.md) and the [support guide for assistants](docs/agents/user-support.md).

## Good to know

- **Keep the computer on while you watch.** MyTvFlix stops it sleeping during playback, but a closed laptop lid still sends it to sleep (the [guide](https://ythana.github.io/MyTvFlix/help.html#sleep) shows how to change that).
- **Use it at home only.** Phones and tablets need your OK before they can open MyTvFlix in the browser. TV apps and players such as VLC don't, unless you turn on **Only approved TVs** on the settings page: turn it on to let in only what you allow. Don't use it on shared Wi-Fi such as a dormitory, office or café, and never open it to the internet. See [Security](https://ythana.github.io/MyTvFlix/help.html#security).
- **Updating:** the settings page says when a newer MyTvFlix is out. Run `mytvflix update` (with the Windows installer, **Update now** on the settings page or the icon by the clock), then open MyTvFlix on each TV and select **Update** on its Home screen (or **Settings → Check for updates**).

## For developers

MyTvFlix is a small Node.js server and a Kotlin TV App. See [docs/development.md](docs/development.md) to run it from the source, [CONTRIBUTING.md](CONTRIBUTING.md) to send a change, and the [`mytvflix` command reference](https://ythana.github.io/MyTvFlix/commands.html). The product film is made with Remotion in [`video/`](video/README.md).

## License

MIT: see [LICENSE](LICENSE). Free to use, change and share.

<img src="docs/assets/tmdb-logo.svg" alt="TMDB" height="14">

Posters, descriptions and other details come from [TMDB](https://www.themoviedb.org); TMDB's own terms apply to them. This product uses the TMDB API but is not endorsed or certified by TMDB.
