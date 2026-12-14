# MyTvFlix

Watch the Movies and Series on your computer on your Google TV, over the home Wi-Fi. No pendrive, no copying, no account.

![The TV App's Home screen: a featured Series with its description and See episodes, the top bar with Search, All Movies, All Series and Settings, and a row of posters](https://ythana.github.io/MyTvFlix/assets/screens/tv-home.jpg)

## Install

```sh
npm install -g --allow-scripts=ffmpeg-static mytvflix
mytvflix
```

`--allow-scripts=ffmpeg-static` lets npm download ffmpeg, which the Server uses to read your videos and take pictures from them. It never converts anything.

Then open `http://localhost:8800` on the same computer to add your Media Folders and install the TV App.

## Setup

Follow the [step-by-step guide](https://ythana.github.io/MyTvFlix/) (with pictures):

- [Mac and Linux](https://ythana.github.io/MyTvFlix/mac.html)
- [Windows](https://ythana.github.io/MyTvFlix/windows.html) (installer with no Node.js needed, or npm)
- [Install the TV App](https://ythana.github.io/MyTvFlix/tv-app.html)
- [Commands](https://ythana.github.io/MyTvFlix/commands.html)
- [Help and troubleshooting](https://ythana.github.io/MyTvFlix/help.html)

## Requirements

- **Node.js 22.13** or newer
- A **Google TV** (or another Android TV)
- Both on the **same home Wi-Fi**

---

MIT licensed. Source and issues on [GitHub](https://github.com/YThana/MyTvFlix). Posters and details come from [TMDB](https://www.themoviedb.org); this product uses the TMDB API but is not endorsed or certified by TMDB.
