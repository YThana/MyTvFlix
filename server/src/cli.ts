// The `mytvflix` command: start, status, stop and open, with help for each. `npm start`
// runs it from the repository; the npm package runs the bundled copy (scripts/build-cli.ts).
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { isSea } from "node:sea";
import { parseArgs } from "node:util";
import { autostartFor, backgroundStartCommand, type AutostartState } from "./autostart.js";
import { doctorLook, lookOf, printFailure, printHelp, say, sayError, statusLook, working } from "./cli-look.js";
import { allRequiredPass, describeResults, realDoctorSystem, runDoctor } from "./doctor.js";
import { allowedBrowsers, describeStatus, inviteBrowser, serverState, settingsUrl, stopServer, waitUntilRunning } from "./control.js";
import { canMonitor, openMonitor, readMonitorData } from "./monitor.js";
import { qrLines } from "./qr-code.js";
import { SERVER_VERSION, DEFAULT_SETTINGS_PORT } from "./server.js";
import { defaultDataFolder } from "./server-id.js";
import { DEFAULT_PORT, optionsToKeep, portFrom, start, START_OPTIONS, START_USAGE } from "./start.js";
import { Paint } from "./term.js";
import { openInBrowser } from "./tray.js";
import { tvInstallFor } from "./tv-app-release.js";
import { TvInstallError } from "./tv-install.js";
import {
  compareVersions,
  githubLatestRelease,
  updateHow,
  updateInstructions,
  UpdateError,
  windowsInstallerUpdate,
  type LatestRelease,
} from "./updates.js";

const USAGE = `Usage: mytvflix [command] [options]

The MyTvFlix Server streams the Movies and Series on this computer to the MyTvFlix TV App
on a Google TV, over the home Wi-Fi.

Commands:
  start      Run the Server here (the command when none is given)
  status     Show whether the Server is running, where the TV App finds it, and the Library
  monitor    Watch the running Server live, full screen: the TVs, the Library and what it does
  stop       Stop the Server running on this computer
  qr         Show a QR code that opens MyTvFlix on an iPad, iPhone or Android device
  open       Open the settings page, starting the Server in the background first if needed
  autostart  Start the Server at login, or stop doing so: mytvflix autostart on|off|status
  doctor     Check why the TV can't find or play from the Server, and how to fix it
  tv         Install or update the TV App on the TV over the Wi-Fi: mytvflix tv pair|check|install
  update     Update the Server to the latest version, and restart it
  help       Show help for a command, for example: mytvflix help start

Options:
  -h, --help     Show help
  -v, --version  Show the version`;

const SETTINGS_PORT_HELP = `  --settings-port <port>  The Server's settings page port
                          (or set MYTVFLIX_SETTINGS_PORT; default ${DEFAULT_SETTINGS_PORT})`;

const STATUS_USAGE = `Usage: mytvflix status [--settings-port <port>] [--json]

Shows whether the MyTvFlix Server is running on this computer, the address the TV App can
use, and the Library. Exits with 0 when it is running, 1 when it isn't.

${SETTINGS_PORT_HELP}
  --json                  Print the Server's status as JSON`;

const MONITOR_USAGE = `Usage: mytvflix monitor [--settings-port <port>]

Shows the running MyTvFlix Server live, full screen in the terminal: where the TV App finds it,
the Library, the TVs and Media Folders, and what it is doing. Closing it leaves the Server
running. (mytvflix start shows the same around the Server it runs.)

Keys:
  p                       Show a QR code that connects a phone or tablet
  o                       Open the settings page
  d                       Run the Doctor (↑ ↓ to scroll, Esc to go back)
  q                       Close the monitor

Options:
${SETTINGS_PORT_HELP}`;

const QR_USAGE = `Usage: mytvflix qr [--settings-port <port>]

Shows a QR code that opens the MyTvFlix Web App on an iPad, iPhone or Android device on the
same Wi-Fi, and lets that device in: scan it with the camera. It works once, for 10 minutes;
run this again for another device. The Server must be running.

${SETTINGS_PORT_HELP}`;

const STOP_USAGE = `Usage: mytvflix stop [--settings-port <port>]

Stops the MyTvFlix Server running on this computer (in the background, or in another
window) and waits until it has stopped.

${SETTINGS_PORT_HELP}`;

const OPEN_USAGE = `Usage: mytvflix open [start options]

Opens the settings page in the browser. If the Server isn't running, starts it in the
background first (logging to server.log in its data folder), with the options given:
see mytvflix help start.`;

const AUTOSTART_USAGE = `Usage: mytvflix autostart [on|off|status] [--data-folder <path>] [--port <port>]
                          [--settings-port <port>]

Starts the MyTvFlix Server in the background whenever you log in, so the TV always finds it
(macOS: a LaunchAgent; Windows: the same sign-in entry the installer makes; Linux: a systemd
user service). On and off change what happens at the next login only: the Server running now
keeps running. With no word, shows whether it is on (exit code 1 when it is set but broken).

  --data-folder, --port, --settings-port   Start that Server with these (only needed when they
                                           aren't the defaults)`;

const DOCTOR_USAGE = `Usage: mytvflix doctor [--settings-port <port>] [--port <port>] [--json]

Checks what stops the TV finding or playing from the Server, each with a fix: whether the
Server runs, its ports, the home network, macOS Local Network permission, its announcement
on the Wi-Fi, the Windows firewall and network profile, Media Folders, the TMDB key, keeping
awake and start at login. Exits with 1 when a check that must pass fails.

${SETTINGS_PORT_HELP}
  --port <port>           The TV App port to check when the Server isn't running
                          (or set MYTVFLIX_PORT; default ${DEFAULT_PORT})
  --json                  Print the checks as JSON`;

const TV_USAGE = `Usage: mytvflix tv pair <ip:port> <code>
       mytvflix tv check <ip:port>
       mytvflix tv install [<ip:port>] [--apk <file>]

Installs or updates the TV App on a Google TV from this computer, over the home Wi-Fi, with
Android's adb tool (mytvflix says how to get it when it's missing).

Once per TV:
  1. On the TV: Settings → System → About, then select "Android TV OS build" 7 times
     ("You are now a developer").
  2. Settings → System → Developer options → Wireless debugging: turn it on.
  3. Select "Pair device with pairing code", then on this computer:
     mytvflix tv pair <IP address & Port shown> <6-digit code>

Then, to install or update (an update keeps the TV App's saved Server and choices):
  mytvflix tv install <IP address & Port on the Wireless debugging screen>
This installs the TV App of this mytvflix's version (${SERVER_VERSION}), downloaded once from the
project's GitHub Releases and checked against the release's SHA256SUMS.
The port changes when the TV restarts; the address used last is remembered.

  pair <ip:port> <code>   Pair this computer with the TV (the pairing screen's address and code)
  check <ip:port>         Check that the TV answers, without installing anything
  install [<ip:port>]     Install the TV App (default: the address used last)
  --apk <file>            Install this TV App file instead, e.g. one built with
                          cd tv-app && ./gradlew assembleRelease
                          (app/build/outputs/apk/release/app-release.apk)
  --data-folder <path>    Where the address used last is kept (default ${defaultDataFolder()})`;

const UPDATE_USAGE = `Usage: mytvflix update [--check] [--settings-port <port>]

Updates the MyTvFlix Server to the latest release. Installed with npm, it runs
  npm install -g --allow-scripts=ffmpeg-static mytvflix@<version>
then restarts the Server if it is running, with the same data folder and ports (start at login
keeps working). Then update the TV App on each TV: mytvflix tv install.

  --check                 Only say whether a newer version is out
${SETTINGS_PORT_HELP}`;

const COMMANDS: Record<string, { usage: string; run: (args: string[]) => Promise<void> }> = {
  start: { usage: START_USAGE, run: start },
  status: { usage: STATUS_USAGE, run: status },
  monitor: { usage: MONITOR_USAGE, run: monitor },
  qr: { usage: QR_USAGE, run: qr },
  stop: { usage: STOP_USAGE, run: stop },
  open: { usage: OPEN_USAGE, run: open },
  autostart: { usage: AUTOSTART_USAGE, run: autostartCommand },
  doctor: { usage: DOCTOR_USAGE, run: doctor },
  tv: { usage: TV_USAGE, run: tv },
  update: { usage: UPDATE_USAGE, run: update },
};

/** Runs the `mytvflix` command line (the arguments after the program). */
export async function runCli(argv: string[]): Promise<void> {
  const [first, ...rest] = argv;
  if (first === "-v" || first === "--version") return void console.log(SERVER_VERSION);
  if (first === "help" || first === "-h" || first === "--help") return help(rest[0]);

  // No command (or only options) means start, as `npm start -- --media-folder …` always did.
  const name = first === undefined || first.startsWith("-") ? "start" : first;
  const args = name === first ? rest : argv;
  const command = COMMANDS[name];
  if (!command) return fail(`Unknown command: ${name}`, USAGE, 2);
  if (args.includes("-h") || args.includes("--help")) return printHelp(command.usage);
  try {
    await command.run(args);
  } catch (error) {
    if ((error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) return fail((error as Error).message, command.usage, 2);
    throw error;
  }
}

function help(name: string | undefined): void {
  if (name === undefined) return printHelp(USAGE, { withLogo: true });
  const command = COMMANDS[name];
  if (!command) return fail(`Unknown command: ${name}`, USAGE, 2);
  printHelp(command.usage);
}

function fail(message: string, usage: string, exitCode: number): void {
  printFailure(message, usage);
  process.exitCode = exitCode;
}

const PORT_OPTIONS = { "settings-port": { type: "string" } } as const;

function settingsPortFrom(text: string | undefined): number {
  return portFrom("settings-port", text ?? process.env.MYTVFLIX_SETTINGS_PORT, DEFAULT_SETTINGS_PORT);
}

async function status(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { ...PORT_OPTIONS, json: { type: "boolean" } } });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  const state = await serverState(settingsPort);
  if (values.json) {
    console.log(JSON.stringify(state.state === "running" ? { running: true, ...state.status } : { running: false, ...state }, null, 2));
  } else if (state.state === "running") {
    const paint = lookOf(process.stdout);
    console.log(paint ? statusLook(paint, state.status, settingsPort, process.stdout.columns) : describeStatus(state.status, settingsPort));
  } else if (state.state === "stopped") {
    say("off", `The MyTvFlix Server isn't running (nothing answers on ${settingsUrl(settingsPort)}).\nStart it with: mytvflix start`);
  } else {
    say("fail", state.detail);
  }
  process.exitCode = state.state === "running" ? 0 : 1;
}

async function monitor(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: PORT_OPTIONS });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  if (!canMonitor()) return fail("The live monitor needs a terminal. For the same as text: mytvflix status", MONITOR_USAGE, 1);
  const state = await serverState(settingsPort);
  if (state.state === "other") return fail(state.detail, MONITOR_USAGE, 1);
  const data = await readMonitorData(settingsPort);
  if (!data) {
    say("off", "The MyTvFlix Server isn't running.\nStart it with: mytvflix start (here), or mytvflix open (in the background)");
    process.exitCode = 1;
    return;
  }
  await new Promise<void>((closed) => {
    const shown = openMonitor({ data, settingsPort, runsServer: false, onQuit: () => (shown.close(), closed()) });
    for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => process.exit(0));
  });
}

/** Shows the QR code, and waits for a device to use it. */
async function qr(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: PORT_OPTIONS });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  const state = await serverState(settingsPort);
  if (state.state === "other") return fail(state.detail, QR_USAGE, 1);
  if (state.state === "stopped") {
    say("off", "The MyTvFlix Server isn't running.\nStart it with: mytvflix start (here), or mytvflix open (in the background)");
    process.exitCode = 1;
    return;
  }
  try {
    const before = new Set((await allowedBrowsers(settingsPort)).map((device) => device.id));
    const invitation = await inviteBrowser(settingsPort);
    console.log(`\n${qrLines(lookOf(process.stdout) ?? new Paint(1), invitation.url).join("\n")}\n`);
    console.log("Point the camera of your iPad or phone at it. It must be on this Wi-Fi.");
    console.log(`Or type ${invitation.address} in its browser, and allow it on the settings page.`);
    if (!process.stdout.isTTY) return;
    const connected = await working("Waiting for the device (Ctrl+C to stop)…", async () => {
      while (Date.now() < Date.parse(invitation.expiresAt)) {
        const device = (await allowedBrowsers(settingsPort)).find((one) => !before.has(one.id));
        if (device) return device;
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      return undefined;
    });
    if (connected) say("ok", `${connected.name} is connected: it can watch now.`);
    else say("off", "That QR code ran out. For a new one: mytvflix qr");
  } catch (error) {
    sayError((error as Error).message);
    process.exitCode = 1;
  }
}

async function stop(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: PORT_OPTIONS });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  const state = await serverState(settingsPort);
  if (state.state === "stopped") return say("off", "The MyTvFlix Server isn't running.");
  if (state.state === "other") return fail(state.detail, STOP_USAGE, 1);
  if (await working("Stopping the MyTvFlix Server…", () => stopServer(settingsPort))) return say("ok", "Stopped the MyTvFlix Server.");
  fail(`Asked the MyTvFlix Server (process ${state.status.server.pid}) to stop, but it is still running.`, STOP_USAGE, 1);
}

async function open(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: START_OPTIONS, allowNegative: true });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  const url = settingsUrl(settingsPort);
  const state = await serverState(settingsPort);
  if (state.state === "other") return fail(state.detail, OPEN_USAGE, 1);
  if (state.state === "running") {
    openInBrowser(url);
    return say("ok", `Opened ${url}`);
  }

  startInBackground(["start", ...args.filter((a) => a !== "--background" && a !== "--open-settings"), "--background", "--open-settings"]);
  if (await working("Starting the MyTvFlix Server…", () => waitUntilRunning(settingsPort, 30_000))) {
    return say("ok", `Started the MyTvFlix Server in the background and opened ${url}`);
  }
  fail("The MyTvFlix Server didn't start: see server.log in its data folder (mytvflix help start).", OPEN_USAGE, 1);
}

async function doctor(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { ...PORT_OPTIONS, port: { type: "string" }, json: { type: "boolean" } } });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  const port = portFrom("port", values.port ?? process.env.MYTVFLIX_PORT, DEFAULT_PORT);
  const check = () => runDoctor(realDoctorSystem(settingsPort), { settingsPort, port });
  const results = values.json ? await check() : await working("Checking what stops the TV finding or playing from the Server…", check);
  const paint = lookOf(process.stdout);
  if (values.json) console.log(JSON.stringify(results, null, 2));
  else console.log(paint ? doctorLook(paint, results, process.stdout.columns) : describeResults(results));
  process.exitCode = allRequiredPass(results) ? 0 : 1;
}

async function tv(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { apk: { type: "string" }, "data-folder": { type: "string" } },
  });
  const [action, ...rest] = positionals;
  const dataFolder = resolve(values["data-folder"] || process.env.MYTVFLIX_DATA_FOLDER || defaultDataFolder());
  const installer = tvInstallFor(dataFolder, SERVER_VERSION);
  try {
    if (action === "pair" && rest.length === 2) return say("ok", await working("Pairing with the TV…", () => installer.pair(rest[0]!, rest[1]!)));
    if (action === "check" && rest.length === 1) return say("ok", await working("Asking the TV…", () => installer.check(rest[0]!)));
    if (action === "install" && rest.length <= 1) {
      const { release } = await installer.status();
      if (!values.apk && release && !release.downloaded) console.log(`Downloading the TV App ${release.version} from GitHub…`);
      const install = () => installer.install(values.apk ? resolve(values.apk) : undefined, rest[0]);
      return say("ok", await working("Installing the TV App on the TV. This takes up to a minute…", install, { announce: true }));
    }
  } catch (error) {
    if (!(error instanceof TvInstallError)) throw error;
    sayError(error.fix ? `${error.message}\n${error.fix}` : error.message);
    process.exitCode = 1;
    return;
  }
  fail(action ? `Say pair <ip:port> <code>, check <ip:port> or install [<ip:port>] [--apk <file>].` : "Say what to do: pair, check or install.", TV_USAGE, 2);
}

async function update(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { ...PORT_OPTIONS, check: { type: "boolean" } } });
  const settingsPort = settingsPortFrom(values["settings-port"]);
  let latest: LatestRelease;
  try {
    latest = await working("Looking for a newer MyTvFlix…", githubLatestRelease(SERVER_VERSION));
  } catch (error) {
    sayError(`Couldn't find out the latest version: ${(error as Error).message}. Check this computer's internet connection and try again.`);
    process.exitCode = 1;
    return;
  }
  if (compareVersions(latest.version, SERVER_VERSION) <= 0) return say("ok", `MyTvFlix ${SERVER_VERSION} is the latest version.`);
  say("new", `MyTvFlix ${latest.version} is out (this is ${SERVER_VERSION}). What's new: ${latest.url}`);
  const how = updateHow();
  if (values.check) return void console.log(how === "npm" ? "Update with: mytvflix update" : updateInstructions(how));
  if (how === "source") return fail(updateInstructions(how), UPDATE_USAGE, 1);

  if (how === "installer") {
    const dataFolder = resolve(process.env.MYTVFLIX_DATA_FOLDER || defaultDataFolder());
    try {
      await windowsInstallerUpdate(dataFolder, SERVER_VERSION)(latest.version);
    } catch (error) {
      if (!(error instanceof UpdateError)) throw error;
      sayError(error.fix ? `${error.message}\n${error.fix}` : error.message);
      process.exitCode = 1;
      return;
    }
    return void console.log("The installer is running: it stops the Server, updates it and starts it again.");
  }

  const before = await serverState(settingsPort);
  const install = ["install", "-g", "--allow-scripts=ffmpeg-static", `mytvflix@${latest.version}`];
  console.log(`Installing it: npm ${install.join(" ")}`);
  const code = await runNpm(install);
  if (code !== 0) {
    const sudo = process.platform === "win32" ? "" : "sudo ";
    return fail(
      code === undefined
        ? "npm isn't on this computer's PATH, so MyTvFlix can't update itself. Install Node.js (it comes with npm), then try again."
        : `npm couldn't install MyTvFlix ${latest.version} (see above). If it says EACCES or permission denied, run ` +
            `${sudo}npm ${install.join(" ")}, then mytvflix stop and mytvflix open.`,
      UPDATE_USAGE,
      1,
    );
  }
  const tvApps = "Then open MyTvFlix on each TV and select Update on its Home screen (for older TV Apps: mytvflix tv install, or Update next to the TV on the settings page).";
  if (before.state !== "running") {
    return say("ok", `Updated to MyTvFlix ${latest.version}. Start it with: mytvflix open\n${tvApps}`);
  }

  // The running Server is the old version: start the new one in its place, with the same data folder and ports.
  const { server } = before.status;
  const restarting = "Restarting the MyTvFlix Server…";
  if (!(await working(restarting, () => stopServer(settingsPort), { announce: true }))) {
    return fail(`Updated, but the running Server (process ${server.pid}) didn't stop. Stop it, then: mytvflix open`, UPDATE_USAGE, 1);
  }
  const dataFolder = server.dataFolder ?? resolve(process.env.MYTVFLIX_DATA_FOLDER || defaultDataFolder());
  startInBackground(["start", ...optionsToKeep(dataFolder, server.port, settingsPort), "--background"]);
  const after = (await working(restarting, () => waitUntilRunning(settingsPort, 30_000))) ? await serverState(settingsPort) : undefined;
  if (after?.state !== "running") {
    return fail("Updated, but the Server didn't start again: see server.log in its data folder, or run mytvflix start.", UPDATE_USAGE, 1);
  }
  const version = after.status.server.version;
  say(
    version === latest.version ? "ok" : "warn",
    version === latest.version
      ? `MyTvFlix Server ${version} is running.`
      : `The Server is running again, but as ${version}: the mytvflix command found first on the PATH may be another copy (${process.platform === "win32" ? "where.exe mytvflix" : "which mytvflix"}).`,
  );
  const autostart = await autostartFor().status();
  if (autostart.state === "broken") say("warn", describeAutostart(autostart));
  console.log(tvApps);
}

/** Runs npm with its output shown; resolves with its exit code, undefined when npm can't be found. */
function runNpm(args: string[]): Promise<number | undefined> {
  return new Promise((done) => {
    // On Windows npm is npm.cmd, which only runs through the shell.
    const child = spawn("npm", args, { stdio: "inherit", shell: process.platform === "win32" });
    child.once("error", () => done(undefined));
    child.once("exit", (code) => done(code ?? 1));
  });
}

async function autostartCommand(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { "data-folder": { type: "string" }, port: { type: "string" }, "settings-port": { type: "string" } },
  });
  const action = positionals[0] ?? "status";
  if (positionals.length > 1 || !["on", "off", "status"].includes(action)) {
    return fail(`Say on, off or status, not: ${positionals.join(" ")}`, AUTOSTART_USAGE, 2);
  }
  const autostart = autostartFor();
  if (action === "on") {
    const keep = optionsToKeep(
      resolve(values["data-folder"] || process.env.MYTVFLIX_DATA_FOLDER || defaultDataFolder()),
      portFrom("port", values.port ?? process.env.MYTVFLIX_PORT, DEFAULT_PORT),
      settingsPortFrom(values["settings-port"]),
    );
    await autostart.enable(backgroundStartCommand(keep));
  }
  if (action === "off") await autostart.disable();
  const state = await autostart.status();
  say(state.state === "broken" ? "fail" : state.state === "on" ? "ok" : "off", describeAutostart(state));
  process.exitCode = state.state === "broken" ? 1 : 0;
}

export function describeAutostart(state: AutostartState): string {
  if (state.state === "off") return "Start at login is off. Turn it on with: mytvflix autostart on";
  if (state.state === "broken") {
    return (
      `Start at login is set (${state.where}), but it can't start the Server: ${state.missing} no longer exists ` +
      "(was Node upgraded, or MyTvFlix moved?). Run mytvflix autostart on again to fix it."
    );
  }
  const fromRepository = state.command.some((arg) => arg.endsWith(".ts"));
  return [
    "Start at login is on: the MyTvFlix Server starts in the background when you log in.",
    `Set in: ${state.where}`,
    ...(fromRepository ? ["It starts the Server from this copy of the repository, so keep it where it is."] : []),
  ].join("\n");
}

/** Starts this same program again, detached, so it keeps running after this command ends. */
function startInBackground(args: string[]): void {
  // The packaged Server (MyTvFlix.exe) is the program itself; otherwise node runs this script,
  // with the options node was given (tsx's loader when running from the repository).
  const [file, before] = isSea() ? [process.execPath, []] : [process.execPath, [...process.execArgv, process.argv[1]!]];
  const child = spawn(file, [...before, ...args], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
}
