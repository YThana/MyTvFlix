# Helping someone use MyTvFlix: a guide for AI assistants

This guide is for an AI assistant helping a person **install, set up or fix MyTvFlix**. That person is often not technical. Everything here is checked against the code; when this guide and the code disagree, the code wins, and the person's own screen wins over both.

The same help, written for people and with pictures, is at **https://ythana.github.io/MyTvFlix/**. Link the person to the page that matches their step.

## How to help

- **Ask first:** is their computer a Mac, Windows or Linux, how far did they get, and what exactly do they see? Ask them to copy the exact message or take a screenshot.
- **One step at a time.** Give one step, wait for the result, then give the next. Say where to click in the words the screen uses, such as **Settings → System → About**.
- **Prefer the Doctor.** `mytvflix doctor` (or **Doctor** on the settings page) finds most problems and prints the fix. Ask for its output before you guess.
- **If you can run commands** on their computer, you may run the read-only ones yourself: `mytvflix status`, `mytvflix doctor`, `mytvflix --version`, `node --version`, `adb devices`. Ask before anything that changes their computer or TV, such as installing, `autostart on/off`, `stop`, or uninstalling the TV App.
- **Steps on the TV** (with the remote) and **clicks in a dialog** (macOS, Windows Firewall, SmartScreen) can only be done by the person. Tell them exactly what to select.

### Never

- **Never ask for the TMDB key**, and never have them paste it into the chat. They paste it on their own settings page. If they paste it anyway, tell them to make a new one at themoviedb.org.
- Never suggest opening MyTvFlix to the internet (port forwarding, tunnels, a public IP), or turning off the computer's firewall altogether. Allowing MyTvFlix on **Private** networks is the right fix.
- Never suggest a Play Store version or an APK from anywhere but this project's [GitHub Releases](https://github.com/YThana/MyTvFlix/releases). There is no Play Store version.
- Don't edit files in the Server's data folder (`library.db`); use the settings page or the `mytvflix` command.

## The facts

| | |
| --- | --- |
| What it is | The **Server** runs on the computer with the videos. The **TV App** runs on a Google TV or Android TV. They talk over the home Wi-Fi. |
| Computer | macOS, Windows 10/11 (64-bit) or Linux. Installing with npm needs **Node.js 22.13 or newer**. The Windows installer includes everything. |
| Install, Mac and Linux | `npm install -g --allow-scripts=ffmpeg-static mytvflix`, then `mytvflix`. Just trying: `npx --allow-scripts=ffmpeg-static mytvflix`. |
| Install, Windows | **Installer** (no Node.js, no admin rights): `MyTvFlix-Setup-<version>.exe` from the [latest release](https://github.com/YThana/MyTvFlix/releases/latest). Runs as a tray icon by the clock (click: settings; right-click: Open settings, Quit). The installer does **not** add the `mytvflix` command. **Or with npm** (Node.js 22.13+): `npm install -g --allow-scripts=ffmpeg-static mytvflix`, then `mytvflix` in PowerShell — gives the same tray icon plus every `mytvflix` command (`status`, `stop`, `open`, `autostart`, `doctor`, `tv`, `update`). Use one or the other, not both. |
| Settings page | **http://localhost:8800**, on the computer itself only. With npm, `mytvflix open` opens it. |
| TV App port | **8801**, reachable from the home network only. The TV App finds the Server by itself over mDNS (`_mytvflix._tcp`). |
| Data folder | Mac: `~/Library/Application Support/MyTvFlix` · Windows: `%APPDATA%\MyTvFlix` · Linux: `~/.local/share/mytvflix`. It holds the settings, `library.db`, the pictures, and `server.log` when the Server runs in the background. Uninstalling on Windows keeps it. |
| TV App | Package `com.mytvflix.tv`. Installed from the computer over Wi-Fi with Android's `adb` tool (not from the Play Store). The release APK is signed with the project's key. |
| Versions | The Server and TV App share a version number. `mytvflix tv install` installs the TV App of the Server's own version. |
| Posters | From TMDB, with the person's own free key (themoviedb.org → Settings → API: the API Key or the API Read Access Token). Optional: without it, a frame from each video is used. |

## Setting up, step by step

### 1. Start the Server

**Mac or Linux**
1. Check Node.js: `node --version` must be 22.13 or newer. If not: the LTS installer from [nodejs.org](https://nodejs.org), or `brew install node` on a Mac.
2. `npm install -g --allow-scripts=ffmpeg-static mytvflix`
3. `mytvflix`. It fills the terminal with a live monitor that says **Running**, with the TV App and settings addresses (`q` stops the Server). Running it yourself, with no terminal or with `--plain`, it prints `MyTvFlix Server is running.` instead.
4. **Mac:** if asked whether Terminal may find devices on the local network, select **Allow**.

**Windows**
- *Installer (recommended if they don't have Node.js):*
  1. Download and run `MyTvFlix-Setup-<version>.exe`.
  2. SmartScreen ("Windows protected your PC"): **More info → Run anyway**.
  3. Leave **Start MyTvFlix when I sign in to Windows** ticked, and at the end leave **Start MyTvFlix now and open its settings page** ticked.
  4. Windows Firewall asks: tick **Private networks**, select **Allow**.
  5. The Wi-Fi must be **Private**: Settings → Network & internet → Wi-Fi → the network → Network profile type → **Private network**.
- *Or with npm (if they already have Node.js 22.13+):*
  1. In PowerShell: `npm install -g --allow-scripts=ffmpeg-static mytvflix`, then `mytvflix`.
  2. Allow **Private networks** when Windows Firewall asks, and set the Wi-Fi to **Private** as above.
  3. For start at sign-in (with no console window): `mytvflix autostart on`.

Guide pages: [Mac](https://ythana.github.io/MyTvFlix/mac.html) · [Windows](https://ythana.github.io/MyTvFlix/windows.html)

### 2. Add Media Folders and the TMDB key

On the settings page:
- **Media Folders**: paste a folder's full path, then **Add folder**. Subfolders are included, and new videos appear within about 15 seconds.
  - Copy a path on a Mac: hold Option, right-click the folder → **Copy "…" as Pathname**.
  - On Windows: right-click → **Copy as path** (Windows 10: hold Shift while right-clicking). The quotes are fine.
- **TMDB key**: paste it, then **Save key**.
- **Library status** shows the counts, and lists *Files that couldn't be read* and *Files without a Match*.

File names that work best:
- Movies: `Title (Year).mkv`.
- Episodes: `Series Name S01E02.mkv` (or `1x02`), or `Series Name/Season 1/…`.
- Subtitles: `Title (Year).srt`, or `Title (Year).en.srt` to give the language, next to the video.

### 3. Start at login

So the TV always finds the Server. Tick **Start MyTvFlix when I log in** on the settings page, or run `mytvflix autostart on` (Mac: a LaunchAgent; Linux: a systemd user service; Windows: the installer's sign-in entry). On Mac and Linux, use the installed command (`npm install -g`), not `npx`: npm can clean away npx's copy, and start at login then breaks (the Doctor reports "Set, but it can't start the Server").

### 4. Install the TV App

On the TV, once:
1. **Settings → System → About** → select **Android TV OS build** 7 times ("You are now a developer").
2. **Settings → System → Developer options → Wireless debugging**: on. It shows the TV's **IP address & Port**.
   - Older TVs: **Network debugging** or **USB debugging** instead. Use the TV's IP with port `5555`, select **Allow** on the TV, and skip pairing.

On the computer:
1. **adb** must be installed. If it's missing, MyTvFlix says so.
   - Mac: `brew install --cask android-platform-tools`.
   - Windows: `winget install Google.PlatformTools`, then restart MyTvFlix (tray → Quit, then MyTvFlix from the Start menu).
   - Debian/Ubuntu: `sudo apt install adb`.
2. **Pair, once:** on the TV, **Pair device with pairing code** shows a *pairing* IP & Port and a 6-digit code. Enter both on the settings page (**Install the TV App → First time with this TV → Pair**), or run `mytvflix tv pair <ip:port> <code>`.
3. **Install:** use the IP & Port from the **Wireless debugging screen itself**, not the pairing one. Enter it on the settings page and select **Install**, or run `mytvflix tv install <ip:port>`.
4. On the TV: **Apps → See all → MyTvFlix**.

Updating later: open MyTvFlix on the TV and select **Update** on its Home screen, or open **Settings → Check for updates** in the top right (no Wireless debugging needed; Android asks once to allow **Install unknown apps** for MyTvFlix). For older TV Apps without the button, use **Update** on the settings page or `mytvflix tv install` with no address. Updates keep the TV App's settings. Guide page: [Install the TV App](https://ythana.github.io/MyTvFlix/tv-app.html)

## Finding the problem

Start with the Doctor: `mytvflix doctor` (add `--json` for machine-readable output), or **Doctor** on the settings page. It exits with code 1 when a must-pass check fails. `mytvflix status --json` shows whether the Server runs, its version, the TV App address and the Library counts.

### What the Doctor says, and the fix

| Check: message | Fix |
| --- | --- |
| Server: *The MyTvFlix Server isn't running, so the TV can't find it.* | `mytvflix start` (Windows: MyTvFlix from the Start menu). Then `mytvflix autostart on`. |
| Server / Ports: *Port 8800/8801 … is used by another program.* | Stop that program, or start with `--settings-port` / `--port <another port>`. |
| Home network: *This computer has no address on a home network.* | Connect the computer to the same Wi-Fi (or wired network) as the TV. |
| Local Network permission (Mac): *macOS doesn't let this app … use the local network.* | System Settings → Privacy & Security → **Local Network**: turn it on for the app that started the Server (usually Terminal), then start the Server again from it. |
| Found on the Wi-Fi: *The Server's announcement didn't arrive…* | Mac: the Local Network fix above. Windows: allow MyTvFlix through the firewall on Private networks, and set the Wi-Fi to Private. Linux: allow mDNS (`sudo ufw allow 5353/udp`) and the TV App port. |
| Firewall (Windows): *blocks MyTvFlix* / *has no rule…* | Windows Security → Firewall & network protection → Allow an app through firewall → Change settings → tick **MyTvFlix** (or Node.js) under **Private**. |
| Network profile (Windows): *… is set to Public, which blocks the TV.* | Settings → Network & internet → Wi-Fi → the network → Network profile type → **Private**. |
| Install (Windows): *Both the Windows installer and the npm package are installed…* | Keep one: uninstall **MyTvFlix Server** in Settings → Apps → Installed apps then `mytvflix autostart on` (to keep npm), or `npm uninstall -g mytvflix` (to keep the installer). |
| Media Folders: *There are no Media Folders…* | Add one on the settings page. |
| Media Folders: *Can't read …* | Plug the drive in, or remove that Media Folder. On a Mac, a folder on an external drive or in Documents/Desktop may also need permission for Terminal (System Settings → Privacy & Security → Files and Folders or Full Disk Access). |
| TMDB key: *No TMDB key…* | Optional: a free key from themoviedb.org, pasted on the settings page. |
| Keep awake: *Off…* / *its tool is missing* | Turn on **Keep awake** on the settings page; otherwise set the computer not to sleep while plugged in. |
| Start at login: *Off…* / *Set, but it can't start the Server* | `mytvflix autostart on` (again, with the installed command). |
| Only approved TVs: *Waiting to be allowed: …* | Allow or deny that TV on the settings page. |

### By symptom

| They say | Likely cause | What to do |
| --- | --- | --- |
| TV: **"No Servers found on the Wi-Fi."** | Server not running, a different Wi-Fi (guest network, second router), Mac Local Network permission, Windows firewall or Public network | Run the Doctor and fix what it shows, then **Try again** on the TV. Backup: **Type address** with the TV App address from the settings page or `mytvflix status` (such as `192.168.1.8:8801`). |
| TV: **"Can't find your Server: check that the computer is on and connected to Wi-Fi"** while watching | The computer slept or left the Wi-Fi | Wake it, then **Try again**: it resumes where it stopped. A closed laptop lid sleeps it: see below. |
| TV: **"This Movie can't be played on this TV"** (or Episode) | The TV can't decode that file's format. MyTvFlix never converts files for the TV. | Another copy or format of the film. Not a setup problem. |
| TV: **"This Movie is no longer in the Library"** | The file was moved or deleted | Check the Media Folders. |
| iPad, phone: **"Allow this iPad on …"** with a 4-digit code | Every phone or tablet is allowed once | On the settings page, under **Phones and tablets**, check that the code matches and select **Allow**. |
| iPad, phone: `http://mytvflix.local` or the QR code doesn't open | It isn't on the same Wi-Fi, the computer is asleep, or the device can't find `.local` names (some older Android phones) | Same Wi-Fi (not mobile data or a guest network), wake the computer, and use the other address shown under **Phones and tablets**. It starts with `http://`, not `https://`. |
| iPad, phone: scanned the QR code, but it still asks with a 4-digit code | That QR code was used already or ran out: each works once, for 10 minutes | Allow the 4-digit code on the settings page, or scan a new one: **Connect with a QR code** on the settings page, `mytvflix qr`, or `p` in the live monitor. |
| TV: **"Allow this TV on …"** with a 4-digit code | **Only approved TVs** is on | On the settings page, check that the code matches and select **Allow**. |
| TV: **"… didn't allow this TV"** / **"Too many TVs are waiting on …"** | Denied, or too many requests | Allow it on the settings page (or wait 5 minutes), then **Try again** on the TV. |
| TV: Which Server? | Two Servers on the Wi-Fi | Pick one. It's remembered; change it in **Settings → Switch Server** on the TV. |
| A video is missing | Not in a Media Folder, still copying, or unreadable | Check the Media Folders and **Library status**. A file being copied appears once the copy finishes. |
| Wrong poster or title | The name matched the wrong TMDB entry | Rename the file to `Title (Year).ext`, or `Series S01E02.ext`. If films in different languages share the name, add the language it was made in: `Title (Year) Tamil.ext`, or a folder named `Tamil`. |
| **Every** file under *Files that couldn't be read* (Mac/Linux) | ffmpeg wasn't downloaded: installed without `--allow-scripts=ffmpeg-static` | `npm install -g --allow-scripts=ffmpeg-static mytvflix`, then restart the Server (`mytvflix stop`, then `mytvflix`). |
| `No such built-in module: node:sqlite` or similar on start | Node.js older than 22.13 | Install the current LTS Node.js, then install again. |
| *A port is already in use … Choose others with --port and --settings-port.* | Another program, or a Server already running | `mytvflix status`, then `mytvflix stop`, or other ports. |
| The computer sleeps during a film | A closed laptop lid, or sleep settings | Mac: keep the lid open (or plug it in with a display connected). Windows laptop: Power settings → never sleep when plugged in, and **When I close the lid → Plugged in → Do nothing**. |
| Skip intro doesn't show | Intros are found by comparing a Season's Episodes, so at least 2 are needed; new Episodes take a while | The Series page shows "Finding intros… N of M Episodes" while it works. |
| Voice search doesn't work | Microphone not allowed | The first time, the TV asks: **Allow**. Otherwise: TV Settings → Apps → MyTvFlix → Permissions → Microphone. |

### Installing the TV App: messages

| Message | Fix |
| --- | --- |
| *The TV hasn't allowed this computer yet.* | On the TV, select **Allow** ("Allow USB debugging?", tick "Always allow from this computer"), then install again. |
| *The TV doesn't know this computer yet.* | Pair first (step 4.2), then install. |
| *Couldn't reach the TV at …* | Wireless debugging still on? Use the address it shows now: the port changes when the TV restarts. Same Wi-Fi? |
| *"…" isn't a TV address* / *Give the port too…* | Type it as the TV shows it, such as `192.168.1.20:41235`. |
| *The TV didn't accept the pairing…* | Use the pairing screen's address and code (they change each time you open it), quickly, before it closes. |
| *The TV App on the TV was built and signed somewhere else, so this one can't update it.* | An app from another source is installed. On the TV: Settings → Apps → MyTvFlix → **Uninstall**, then install again. Watch Progress is kept on the Server; the TV App asks for the Server once more. |
| *The TV already has a newer TV App than this file.* | Update the Server first (then the TV App version matches), or uninstall the TV App on the TV. |
| *The TV doesn't have enough free space…* | Free space on the TV (Settings → Apps). |
| *Couldn't download the TV App from GitHub…* / *Try again in a while.* | Check the computer's internet connection, then try again. |
| *There is no TV App <version> on GitHub Releases…* | The Server is a version that wasn't released (for example, run from the source). Install a released version with `npm install -g --allow-scripts=ffmpeg-static mytvflix`. |
| adb is missing | Install it (step 4.1), then try again. On Windows, restart MyTvFlix afterwards. |

## Updating

The settings page shows a banner when a newer MyTvFlix is out; `mytvflix status` and the Doctor (**Updates**) say so too. The Server asks GitHub for the latest version once a day; the **Updates** switch on the settings page turns that off. `mytvflix update --check` checks right now.

- **Installed with npm (Mac, Linux or Windows):** `mytvflix update`. It installs the new version with npm and restarts the Server with the same settings; start at login keeps working. If npm says EACCES (permission denied), run the `sudo npm install -g …` line it prints, then `mytvflix stop` and `mytvflix open`. If the command says *Unknown command: update*, the installed MyTvFlix is older than it: run `npm install -g --allow-scripts=ffmpeg-static mytvflix`, then `mytvflix stop` and `mytvflix open`, once.
- **Windows installer:** **Update now** on the settings page, or **Update to MyTvFlix <version>** on the icon by the clock. It downloads the new installer, checks it against the release's checksums and runs it; the Server stops for a minute and starts again with the same settings. An older MyTvFlix without the button: run the newer `MyTvFlix-Setup-<version>.exe` from the latest release.
- **Then the TV App:** the TV App and the Server must have the same version. TVs with an older TV App are marked **Out of date** on the settings page, and the TV App's Home screen shows **TV App `<version>` is ready** with an **Update** button (or open **Settings → Check for updates** in the top right). Select **Update** on the TV (the first time, Android asks once to turn on **Install unknown apps** for MyTvFlix, then press Back). No Wireless debugging needed. For an older TV App without the button, select **Update** next to the TV on the settings page (with Wireless debugging on) or run `mytvflix tv install`. A TV App marked **Newer than this Server** means the Server needs updating first.
- **Doctor messages:** *MyTvFlix <version> is out* (Updates): update as above. *<TV> has TV App <version>; this Server is <version>* (TV Apps): update the TV App, or the Server if the TV App is newer.

## Safety, in one paragraph to pass on

MyTvFlix is for a home Wi-Fi where everyone is trusted. Anyone on the same Wi-Fi can watch with a TV app or a player such as VLC, unless **Only approved TVs** is on. The browser on a phone or tablet always has to be allowed first, with a QR code or a 4-digit code from the settings page (**Phones and tablets**). Only the computer itself can open the settings page. Don't use it on shared Wi-Fi (dormitory, office, café), and never open it to the internet. The TMDB key stays on the computer, and the settings page shows only its last 4 characters.

## When it's a bug

If the Doctor is all green and the problem stays, help the person [open an issue](https://github.com/YThana/MyTvFlix/issues/new) with:
- what they did, what they expected, and what happened (the exact message);
- their computer and version (such as macOS 15, or Windows 11), the TV model, and `mytvflix --version`;
- the Doctor's output.

Leave out the TMDB key, and anything private in folder names they'd rather not share.
