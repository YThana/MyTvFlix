// `mytvflix start`: runs the Server in this process until it is stopped (Ctrl+C, `mytvflix
// stop`, or Quit on the Windows tray icon). Media Folders and the TMDB key given here are
// saved in the settings; otherwise they are set on the settings page (http://localhost:8800).
// On Windows the packaged Server (MyTvFlix.exe) starts at login with --background and shows
// an icon by the clock (see tray.ts and packaging/windows).
import { openSync, writeSync } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { format, parseArgs } from "node:util";
import { autostartFor, backgroundStartCommand } from "./autostart.js";
import { printFailure, spinner } from "./cli-look.js";
import { serverState } from "./control.js";
import { lanAddresses } from "./home-network.js";
import { realDoctorSystem, runDoctor } from "./doctor.js";
import { TvAppRelease, tvInstallFor } from "./tv-app-release.js";
import { systemLock } from "./keep-awake.js";
import { keepConsoleIn, LogBuffer } from "./log-buffer.js";
import { canMonitor, openMonitor, readMonitorData, type Monitor } from "./monitor.js";
import { defaultDataFolder, loadServerId } from "./server-id.js";
import { DEFAULT_SETTINGS_PORT, SERVER_VERSION, startServer, type RunningServer } from "./server.js";
import { openInBrowser, startTray, trayIconPath, type Tray } from "./tray.js";
import { githubLatestRelease, updateHow, windowsInstallerUpdate } from "./updates.js";

export const DEFAULT_PORT = 8801;

/** In the background, the log is started afresh (keeping the previous one) once it is this big. */
const MAX_LOG_BYTES = 5 * 1024 * 1024;

/** Options `start` takes, which `open` passes on when it starts the Server. */
export const START_OPTIONS = {
  "media-folder": { type: "string", multiple: true },
  port: { type: "string" },
  "settings-port": { type: "string" },
  "data-folder": { type: "string" },
  "tmdb-key": { type: "string" },
  background: { type: "boolean" },
  "open-settings": { type: "boolean" },
  "keep-awake": { type: "boolean" },
  plain: { type: "boolean" },
} as const;

export const START_USAGE = `Usage: mytvflix start [--media-folder <path>]... [--port <port>] [--settings-port <port>]
                      [--data-folder <path>] [--tmdb-key <key>] [--background] [--open-settings]
                      [--plain]

Runs the MyTvFlix Server here until it is stopped (Ctrl+C, or mytvflix stop). From the
repository, the same is: npm start -- [options]

In a terminal it shows the live monitor: the TV App address, the Library, the TVs and what the
Server does, as it happens (o opens the settings, d runs the Doctor, q stops the Server).

Media Folders and the TMDB key are set on the settings page (http://localhost:${DEFAULT_SETTINGS_PORT}).
Given here, they are saved in the settings too.

  --media-folder <path>   Add a Media Folder (or set MYTVFLIX_MEDIA_FOLDER); repeat for several
  --port <port>           Port for the TV App (or set MYTVFLIX_PORT; default ${DEFAULT_PORT})
  --settings-port <port>  Port of the settings page, on this computer only
                          (or set MYTVFLIX_SETTINGS_PORT; default ${DEFAULT_SETTINGS_PORT})
  --data-folder <path>    Where the Server keeps its id, settings, Library database and Artwork
                          (or set MYTVFLIX_DATA_FOLDER; default ${defaultDataFolder()})
  --tmdb-key <key>        TMDB API key or API Read Access Token, to match Titles and fetch Artwork
                          (better: paste it on the settings page, or set MYTVFLIX_TMDB_KEY)
  --background            Run with no console (as at Windows login): log to server.log in the
                          data folder, and stop quietly if the Server is already running
  --open-settings         Open the settings page in the browser once started (or, if the
                          Server is already running, open its settings page)
  --no-keep-awake         Let the computer sleep while the TV plays (saved in the settings;
                          --keep-awake turns keeping it awake back on, which is the default)
  --plain                 Print the Server's log line by line instead of the live monitor
                          (as when the output isn't a terminal)`;

function fail(message: string): never {
  printFailure(message, START_USAGE);
  process.exit(1);
}

/** Starts the Server with the command-line options of `mytvflix start`. */
export async function start(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: START_OPTIONS, allowNegative: true });

  const dataFolder = resolve(values["data-folder"] || process.env.MYTVFLIX_DATA_FOLDER || defaultDataFolder());
  if (values.background) await logToFile(join(dataFolder, "server.log"));
  const log = new LogBuffer();
  // The live monitor needs the terminal to itself: the log then goes to its Activity panel.
  const live = !values.background && !values.plain && canMonitor();
  let printLog = true;
  keepConsoleIn(log, () => printLog); // for the dashboard's Log section, wherever else the log goes

  const mediaFolderArgs = values["media-folder"] ?? (process.env.MYTVFLIX_MEDIA_FOLDER ? [process.env.MYTVFLIX_MEDIA_FOLDER] : []);
  const mediaFolders = mediaFolderArgs.map((folder) => resolve(folder));
  for (const folder of mediaFolders) {
    const isFolder = await stat(folder).then((s) => s.isDirectory(), () => false);
    if (!isFolder) fail(`Media Folder not found: ${folder}`);
  }

  const port = portFrom("port", values.port ?? process.env.MYTVFLIX_PORT, DEFAULT_PORT);
  const settingsPort = portFrom("settings-port", values["settings-port"] ?? process.env.MYTVFLIX_SETTINGS_PORT, DEFAULT_SETTINGS_PORT);

  const id = await loadServerId(dataFolder);

  // The TMDB key is never printed.
  const tmdbKey = (values["tmdb-key"] || process.env.MYTVFLIX_TMDB_KEY || "").trim() || undefined;

  // A quit request (POST /api/quit) can arrive as soon as the settings port listens, while
  // mDNS probing is still finishing inside startServer(); remember it and stop right away.
  let quitRequested = false;
  let stop = () => {
    quitRequested = true;
  };
  // A newer version found before the tray icon is up is shown when it comes up.
  let foundUpdate: string | undefined;
  let showUpdateInTray = (_version: string) => {};
  const how = updateHow();
  const tvAppRelease = new TvAppRelease({ version: SERVER_VERSION, cacheFolder: join(dataFolder, "tv-app") });
  const stopSpinner = live ? spinner("Starting the MyTvFlix Server…") : () => {};
  printLog = !live;
  const server: RunningServer = await startServer({
    onQuit: () => stop(),
    log,
    keepAwake: { lock: systemLock() },
    tvInstall: tvInstallFor(dataFolder, SERVER_VERSION, tvAppRelease),
    tvAppRelease,
    updates: {
      how,
      latestRelease: githubLatestRelease(SERVER_VERSION),
      install: how === "installer" && process.platform === "win32" ? windowsInstallerUpdate(dataFolder, SERVER_VERSION) : undefined,
      onNewVersion: (latest) => {
        foundUpdate = latest.version;
        showUpdateInTray(latest.version);
      },
    },
    doctor: () => runDoctor(realDoctorSystem(server.settingsPort), { settingsPort: server.settingsPort, port: server.port }),
    keepAwakeSetting: values["keep-awake"],
    autostart: { autostart: autostartFor(), command: backgroundStartCommand(optionsToKeep(dataFolder, port, settingsPort)) },
    mediaFolders,
    dataFolder,
    host: "0.0.0.0",
    port,
    // The short address is for the one Server people use: not for one tried out on any free port.
    ...(port === 0 ? { webAppName: `mytvflix-${process.pid}` } : { webAppPort: 80 }),
    settingsPort,
    id,
    announce: true,
    tmdbKey,
  }).finally(stopSpinner).catch(async (error: unknown) => {
    printLog = true;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EADDRINUSE" && values.background) {
      // Most likely the Server is already running (started at login, then again from the Start menu).
      console.log(`The MyTvFlix Server is already running, or another program uses its ports (${(error as Error).message}).`);
      if (values["open-settings"]) openInBrowser(`http://localhost:${settingsPort}`);
      process.exit(0);
    }
    if (code === "EADDRINUSE") {
      const existing = await serverState(settingsPort);
      if (existing.state === "running") {
        fail(
          `A MyTvFlix Server is already running (process ${existing.status.server.pid}). ` +
            "Stop it first with `mytvflix stop`, watch it with `mytvflix monitor`, or run `mytvflix open` to open its settings page.",
        );
      }
      fail(`A port is already in use (${(error as Error).message}). Choose others with --port and --settings-port.`);
    }
    throw error;
  });

  const settingsUrl = `http://localhost:${server.settingsPort}`;
  console.log(`MyTvFlix Server is running.`);
  console.log(`Settings: ${settingsUrl} (opens only on this computer)`);
  if (server.mediaFolders.length === 0) {
    console.log(`No Media Folders yet: open ${settingsUrl} in this computer's browser to add one.`);
  }
  console.log(`Announced on the home Wi-Fi as "${server.name}" (_mytvflix._tcp), so the TV App finds it by itself.`);
  for (const folder of server.mediaFolders) console.log(`Media Folder: ${folder}`);
  console.log(`Library database: ${dataFolder}`);
  server.libraryReady.then(
    () => console.log("Library scan finished. Watching the Media Folders for changes."),
    (error: unknown) => console.error("Library scan failed:", error),
  );
  const addresses = lanAddresses();
  for (const address of addresses.length > 0 ? addresses : ["127.0.0.1"]) {
    console.log(`TV App address: http://${address}:${server.port}`);
  }
  console.log(`Phones and tablets: open ${server.webAppAddress} in the browser, or ${live ? "press p" : "run mytvflix qr"} for a QR code to scan`);
  console.log(`Video list: http://${addresses[0] ?? "127.0.0.1"}:${server.port}/v1/versions`);

  let tray: Tray | undefined;
  let monitor: Monitor | undefined;
  let stopping = false;
  stop = () => {
    if (stopping) return;
    stopping = true;
    monitor?.close();
    printLog = true;
    console.log("Stopping the MyTvFlix Server.");
    // Exit promptly even if mDNS goodbye or the Windows tray helper takes too long to close.
    const forceExit = setTimeout(() => process.exit(0), 5_000);
    forceExit.unref();
    void Promise.allSettled([tray?.close(), server.close()]).finally(() => process.exit(0));
  };
  if (quitRequested) {
    stop();
    return;
  }
  if (process.platform === "win32") {
    const showTray = (update?: string) =>
      startTray({
        settingsUrl,
        serverPid: process.pid,
        iconPath: trayIconPath(),
        update: server.installUpdate ? update : undefined,
        onOpenSettings: () => openInBrowser(settingsUrl),
        onUpdate: () => {
          // The installer shows its progress; if it can't start, the settings page says why.
          server.installUpdate?.().then(console.log, (error: Error) => {
            console.error(`Couldn't update: ${error.message}`);
            openInBrowser(settingsUrl);
          });
        },
        onQuit: stop,
      });
    tray = showTray(foundUpdate);
    // A newer version found: the icon comes back with Update on it, and says so once.
    showUpdateInTray = (version) => void tray?.close().then(() => (tray = showTray(version)));
  }
  if (values["open-settings"]) openInBrowser(settingsUrl);

  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, stop);

  if (!live) return;
  const data = await readMonitorData(server.settingsPort).catch(() => undefined);
  if (stopping) return;
  if (!data) {
    printLog = true;
    for (const line of log.recent()) console.log(line);
    return;
  }
  // An unexpected error must stay readable, not go with the monitor's screen.
  process.once("uncaughtException", (error) => {
    monitor?.close();
    printLog = true;
    console.error(error);
    process.exit(1);
  });
  monitor = openMonitor({ data, settingsPort: server.settingsPort, runsServer: true, onQuit: stop });
}

/** Start options that make a Server started at login the same as this one: a data folder or ports other than the defaults. */
export function optionsToKeep(dataFolder: string, port: number, settingsPort: number): string[] {
  return [
    ...(dataFolder !== resolve(defaultDataFolder()) ? ["--data-folder", dataFolder] : []),
    ...(port !== DEFAULT_PORT ? ["--port", String(port)] : []),
    ...(settingsPort !== DEFAULT_SETTINGS_PORT ? ["--settings-port", String(settingsPort)] : []),
  ];
}

export function portFrom(option: string, text: string | undefined, fallback: number): number {
  const value = Number(text ?? fallback);
  if (!Number.isInteger(value) || value < 0 || value > 65535) fail(`Not a valid --${option}: ${text}`);
  return value;
}

/**
 * Sends everything the Server logs to a file instead of the console (at Windows login
 * there is no console). A log over 5 MB is kept as server.old.log and started afresh.
 */
async function logToFile(file: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const size = await stat(file).then((s) => s.size, () => 0);
  if (size > MAX_LOG_BYTES) await rename(file, file.replace(/\.log$/, ".old.log"));
  // Written synchronously, so nothing is lost when the Server exits right after logging.
  const log = openSync(file, "a");
  const write = (...args: unknown[]) => void writeSync(log, `${new Date().toISOString()} ${format(...args)}\n`);
  console.log = console.info = console.warn = console.error = write;
  process.on("uncaughtException", (error) => {
    write("Stopped by an unexpected error:", error);
    process.exit(1);
  });
}
