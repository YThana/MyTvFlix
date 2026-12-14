// Start at login: the Server starts in the background whenever the user logs in.
//   macOS    a LaunchAgent, ~/Library/LaunchAgents/com.mytvflix.server.plist, which macOS
//            loads at each login (RunAtLoad).
//   Windows  the HKCU Run value "MyTvFlix", the same one the installer's "Start MyTvFlix when
//            I sign in" writes, so the two always agree.
//   Linux    a systemd user service, ~/.config/systemd/user/mytvflix.service.
// Turning it on or off only changes what happens at the next login: it never starts or stops
// the Server that is running now. The command written holds absolute paths (node and the
// Server's script, or MyTvFlix.exe), so `status` reports it broken once one has gone, for
// example after Node is upgraded or the repository is moved.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { isSea } from "node:sea";

export type AutostartState =
  | { state: "off"; where: string }
  | { state: "on"; where: string; command: string[] }
  /** Set, but it can't start the Server: [missing] no longer exists. */
  | { state: "broken"; where: string; command: string[]; missing: string };

export type Autostart = {
  status(): Promise<AutostartState>;
  /** Starts [command] (program first) at every login from now on. */
  enable(command: string[]): Promise<void>;
  disable(): Promise<void>;
};

/** What the adapters touch on the computer: a fake in tests. */
export type AutostartSystem = {
  platform: NodeJS.Platform;
  home: string;
  /** Windows: %APPDATA%, where the hidden sign-in launcher is kept when running under node.exe. */
  appData?: string;
  readFile(path: string): Promise<string | undefined>;
  writeFile(path: string, text: string): Promise<void>;
  removeFile(path: string): Promise<void>;
  exists(path: string): boolean;
  /** Runs a program; rejects when it fails. */
  run(file: string, args: string[]): Promise<string>;
};

export const LAUNCH_AGENT_LABEL = "com.mytvflix.server";
export const WINDOWS_RUN_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
export const WINDOWS_RUN_VALUE = "MyTvFlix";
export const WINDOWS_LAUNCHER_FILE = "start-at-login.js";
export const SYSTEMD_UNIT = "mytvflix.service";

/**
 * The command that starts this same Server in the background: MyTvFlix.exe when packaged,
 * otherwise node with the Server's script (and node's own options, such as tsx's loader when
 * running from the repository). [options] are start options to keep, such as --data-folder.
 */
export function backgroundStartCommand(options: string[] = []): string[] {
  if (isSea()) return [process.execPath, "--background", ...options];
  return [process.execPath, ...process.execArgv, process.argv[1]!, "start", "--background", ...options];
}

export function autostartFor(system: AutostartSystem = realSystem()): Autostart {
  if (system.platform === "darwin") return launchAgent(system);
  if (system.platform === "win32") return windowsRun(system);
  return systemdUserService(system);
}

/**
 * The first file the command needs that doesn't exist: the program, or a file node is given to run
 * (the Server's script, tsx's loader): the absolute paths before the Server's own options.
 */
function missingPath(command: string[], system: AutostartSystem): string | undefined {
  const isAbsolute = system.platform === "win32" ? win32.isAbsolute : posix.isAbsolute;
  const serverOptions = command.findIndex((arg) => arg === "start" || arg === "--background");
  const program = serverOptions === -1 ? command : command.slice(0, serverOptions);
  return program.filter(isAbsolute).find((path) => !system.exists(path));
}

function stateOf(command: string[] | undefined, where: string, system: AutostartSystem): AutostartState {
  if (!command || command.length === 0) return { state: "off", where };
  const missing = missingPath(command, system);
  return missing ? { state: "broken", where, command, missing } : { state: "on", where, command };
}

// ---- macOS: LaunchAgent ----

function launchAgent(system: AutostartSystem): Autostart {
  const plist = join(system.home, "Library", "LaunchAgents", `${LAUNCH_AGENT_LABEL}.plist`);
  return {
    async status() {
      const text = await system.readFile(plist);
      return stateOf(text === undefined ? undefined : programArguments(text), plist, system);
    },
    async enable(command) {
      await system.writeFile(plist, launchAgentPlist(command));
    },
    async disable() {
      await system.removeFile(plist);
    },
  };
}

export function launchAgentPlist(command: string[]): string {
  const strings = command.map((arg) => `\t\t<string>${xmlEscape(arg)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Starts the MyTvFlix Server at login. Made by \`mytvflix autostart on\`; \`mytvflix autostart off\` removes it. -->
<plist version="1.0">
<dict>
\t<key>Label</key>
\t<string>${LAUNCH_AGENT_LABEL}</string>
\t<key>ProgramArguments</key>
\t<array>
${strings}
\t</array>
\t<key>RunAtLoad</key>
\t<true/>
</dict>
</plist>
`;
}

function programArguments(plist: string): string[] {
  const array = /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? "";
  return [...array.matchAll(/<string>([\s\S]*?)<\/string>/g)].map((m) => xmlUnescape(m[1]!));
}

function xmlEscape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function xmlUnescape(text: string): string {
  return text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");
}

// ---- Windows: HKCU Run value ----

function windowsRun(system: AutostartSystem): Autostart {
  const where = `${WINDOWS_RUN_KEY}\\${WINDOWS_RUN_VALUE}`;
  const launcher = windowsLauncherPath(system);
  return {
    async status() {
      const output = await system.run("reg.exe", ["query", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE]).catch(() => undefined);
      const line = output && new RegExp(`^\\s*${WINDOWS_RUN_VALUE}\\s+REG_(?:EXPAND_)?SZ\\s+(.*)$`, "m").exec(output)?.[1];
      const raw = line ? splitWindowsCommandLine(line.trim()) : undefined;
      if (!raw || raw.length === 0) return { state: "off", where };
      const script = windowsLauncherFromRun(raw);
      if (script) {
        if (!system.exists(script)) return { state: "broken", where, command: raw, missing: script };
        const text = await system.readFile(script);
        const inner = text !== undefined ? parseWindowsHiddenLauncher(text) : undefined;
        if (!inner || inner.length === 0) return { state: "broken", where, command: raw, missing: script };
        return stateOf(inner, where, system);
      }
      return stateOf(raw, where, system);
    },
    async enable(command) {
      let value: string;
      if (isWindowsGuiExecutable(command[0])) {
        value = windowsCommandLine(command);
        await system.removeFile(launcher);
      } else {
        // node.exe is a console program, so running it directly from Run opens a console window
        // at every sign-in. Launch it through a hidden WSH JScript wrapper instead.
        await system.writeFile(launcher, windowsHiddenLauncher(command));
        value = windowsCommandLine(["wscript.exe", "//B", "//Nologo", "//E:JScript", launcher]);
      }
      await system.run("reg.exe", ["add", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/t", "REG_SZ", "/d", value, "/f"]);
    },
    async disable() {
      await system.run("reg.exe", ["delete", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/f"]).catch(() => undefined);
      await system.removeFile(launcher);
    },
  };
}

export function windowsLauncherPath(system: Pick<AutostartSystem, "home" | "appData">): string {
  const appData = system.appData || win32.join(system.home, "AppData", "Roaming");
  return win32.join(appData, "MyTvFlix", WINDOWS_LAUNCHER_FILE);
}

function isWindowsGuiExecutable(program: string | undefined): boolean {
  return program !== undefined && win32.basename(program).toLowerCase() === "mytvflix.exe";
}

function windowsLauncherFromRun(command: string[]): string | undefined {
  if (!command[0] || win32.basename(command[0]).toLowerCase() !== "wscript.exe") return undefined;
  const script = command.at(-1);
  return script && !script.startsWith("//") && /\.js$/i.test(script) ? script : undefined;
}

/**
 * A tiny JScript launcher run by `wscript.exe //B //Nologo //E:JScript`, so starting `node.exe`
 * at Windows sign-in opens no console window (window style 0 = hidden). Non-ASCII characters are
 * `\uXXXX`-escaped so Windows Script Host reads the same paths under any system code page.
 */
export function windowsHiddenLauncher(command: string[]): string {
  const line = jscriptString(windowsCommandLine(command));
  return `// Starts the MyTvFlix Server in the background at Windows sign-in, with no console window.
// Made by \`mytvflix autostart on\`; \`mytvflix autostart off\` removes it.
new ActiveXObject("WScript.Shell").Run(${line}, 0, false);
`;
}

function parseWindowsHiddenLauncher(text: string): string[] | undefined {
  const literal = /\.Run\(("(?:\\.|[^"\\])*"),\s*0,\s*false\)/.exec(text)?.[1];
  if (!literal) return undefined;
  try {
    const line = JSON.parse(literal) as unknown;
    return typeof line === "string" ? splitWindowsCommandLine(line) : undefined;
  } catch {
    return undefined;
  }
}

function jscriptString(text: string): string {
  return JSON.stringify(text).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** The program always in quotes (as the installer writes it), other arguments when they have a space. */
export function windowsCommandLine(command: string[]): string {
  return command.map((arg, i) => (i === 0 || /[\s"]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg)).join(" ");
}

export function splitWindowsCommandLine(line: string): string[] {
  return [...line.matchAll(/"((?:\\"|[^"])*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replaceAll('\\"', '"') : m[2]!));
}

// ---- Linux: systemd user service ----

function systemdUserService(system: AutostartSystem): Autostart {
  const unit = join(system.home, ".config", "systemd", "user", SYSTEMD_UNIT);
  const systemctl = (...args: string[]) => system.run("systemctl", ["--user", ...args]);
  return {
    async status() {
      const text = await system.readFile(unit);
      const execStart = text && /^ExecStart=(.*)$/m.exec(text)?.[1];
      return stateOf(execStart ? splitSystemdCommandLine(execStart) : undefined, unit, system);
    },
    async enable(command) {
      await system.writeFile(unit, systemdUnit(command));
      await systemctl("daemon-reload");
      await systemctl("enable", SYSTEMD_UNIT);
    },
    async disable() {
      await systemctl("disable", SYSTEMD_UNIT).catch(() => undefined);
      await system.removeFile(unit);
      await systemctl("daemon-reload").catch(() => undefined);
    },
  };
}

export function systemdUnit(command: string[]): string {
  const execStart = command.map((arg) => `"${arg.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$$$")}"`).join(" ");
  return `# Starts the MyTvFlix Server at login. Made by \`mytvflix autostart on\`; \`mytvflix autostart off\` removes it.
[Unit]
Description=MyTvFlix Server
After=network-online.target

[Service]
ExecStart=${execStart}

[Install]
WantedBy=default.target
`;
}

function splitSystemdCommandLine(line: string): string[] {
  return [...line.matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g)].map((m) =>
    m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1").replaceAll("%%", "%").replaceAll("$$", "$") : m[2]!,
  );
}

// ---- The real computer ----

export function realSystem(): AutostartSystem {
  return {
    platform: process.platform,
    home: homedir(),
    appData: process.env.APPDATA,
    readFile: (path) => readFile(path, "utf8").catch(() => undefined),
    writeFile: async (path, text) => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    },
    removeFile: (path) => rm(path, { force: true }),
    exists: existsSync,
    run: (file, args) =>
      new Promise((resolve, reject) => {
        execFile(file, args, { windowsHide: true, timeout: 15_000 }, (error, stdout, stderr) =>
          error ? reject(new Error(`${file} ${args.join(" ")} failed: ${String(stderr).trim() || error.message}`)) : resolve(String(stdout)),
        );
      }),
  };
}
