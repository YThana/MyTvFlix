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
  return {
    async status() {
      const output = await system.run("reg.exe", ["query", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE]).catch(() => undefined);
      const line = output && new RegExp(`^\\s*${WINDOWS_RUN_VALUE}\\s+REG_(?:EXPAND_)?SZ\\s+(.*)$`, "m").exec(output)?.[1];
      return stateOf(line ? splitWindowsCommandLine(line.trim()) : undefined, where, system);
    },
    async enable(command) {
      await system.run("reg.exe", ["add", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/t", "REG_SZ", "/d", windowsCommandLine(command), "/f"]);
    },
    async disable() {
      await system.run("reg.exe", ["delete", WINDOWS_RUN_KEY, "/v", WINDOWS_RUN_VALUE, "/f"]).catch(() => undefined);
    },
  };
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
