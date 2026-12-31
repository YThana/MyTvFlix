// `mytvflix doctor` and the dashboard's Doctor section: checks what stops the TV finding or
// playing from the Server, and says how to fix each. A check is ok, a warning (MyTvFlix works,
// but less well), or failed (the TV can't use the Server until it is fixed).
import { execFile } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { win32 } from "node:path";
import { isSea } from "node:sea";
import { Bonjour } from "bonjour-service";
import { autostartFor, type AutostartState } from "./autostart.js";
import { serverState, type RunningStatus, type ServerState } from "./control.js";
import { isHomeNetworkAddress, isLoopbackAddress, lanAddresses } from "./home-network.js";
import type { KeepAwakeStatus } from "./keep-awake.js";
import type { RecentTv } from "./recent-tvs.js";
import type { MediaFolderStatus, TmdbKeyStatus } from "./settings.js";
import { compareVersions } from "./updates.js";

export type CheckResult = {
  check: string;
  status: "ok" | "warn" | "fail";
  detail: string;
  /** What to do about it; only for a warning or a failure. */
  fix?: string;
};

export type WindowsInstalls = {
  /** Path to the Windows installer's MyTvFlix.exe, when installed. */
  installer?: string;
  /** Path to the npm-installed mytvflix command (or its script), when installed. */
  npm?: string;
};

/** What the checks look at on the computer: a fake in tests. */
export type DoctorSystem = {
  platform: NodeJS.Platform;
  serverState(): Promise<ServerState>;
  /** A GET on the running Server's settings port. */
  settingsApi<T>(path: string): Promise<T | undefined>;
  portFree(port: number): Promise<boolean>;
  lanAddresses(): string[];
  /** Whether this program may send on the local network (macOS asks per app: Local Network). */
  multicastAllowed(): Promise<boolean>;
  /** Looks for the Server's own announcement on the Wi-Fi, as the TV App does. */
  findAnnouncement(serverId: string): Promise<{ name: string; addresses: string[]; port: number } | undefined>;
  /** Runs a PowerShell command (Windows checks), resolving with its output. */
  powershell(command: string): Promise<string>;
  autostartStatus(): Promise<AutostartState>;
  /** Windows: whether the Windows installer and/or the npm package are installed. */
  windowsInstalls?(): Promise<WindowsInstalls>;
};

export type DoctorOptions = { settingsPort: number; port: number };

export async function runDoctor(system: DoctorSystem, { settingsPort, port }: DoctorOptions): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const state = await system.serverState();
  const running = state.state === "running" ? state.status : undefined;

  // The Server itself.
  if (state.state === "running") {
    const { server } = state.status;
    results.push(ok("Server", `MyTvFlix Server ${server.version} is running as "${server.name}" (process ${server.pid}).`));
  } else if (state.state === "stopped") {
    results.push(fail("Server", "The MyTvFlix Server isn't running, so the TV can't find it.", "Start it: mytvflix start (and mytvflix autostart on, to start it at every login)."));
  } else {
    results.push(fail("Server", state.detail, "Stop that program, or give MyTvFlix another port with --settings-port."));
  }

  // Ports, when the Server isn't holding them.
  if (!running && state.state === "stopped") {
    for (const [what, number, option] of [["TV App", port, "--port"], ["settings page", settingsPort, "--settings-port"]] as const) {
      if (!(await system.portFree(number))) {
        results.push(fail("Ports", `Port ${number} (the ${what} port) is used by another program.`, `Stop that program, or start MyTvFlix with ${option} <another port>.`));
      }
    }
  }

  // The home network.
  const addresses = system.lanAddresses().filter((a) => isHomeNetworkAddress(a) && !isLoopbackAddress(a));
  if (addresses.length === 0) {
    results.push(fail("Home network", "This computer has no address on a home network.", "Connect it to the same Wi-Fi (or wired network) as the TV."));
  } else {
    results.push(ok("Home network", `On the home network as ${addresses.join(", ")}. The TV must be on the same network.`));
  }

  // macOS asks each app for Local Network access; without it nothing reaches the TV.
  if (system.platform === "darwin") {
    if (await system.multicastAllowed()) {
      results.push(ok("Local Network permission", "This app may use the local network."));
    } else {
      results.push(fail(
        "Local Network permission",
        "macOS doesn't let this app (the Terminal, or the app you run this from) use the local network.",
        "System Settings → Privacy & Security → Local Network: turn it on for that app, then start the Server again from it.",
      ));
    }
  }

  // What the TV App sees: the Server's announcement on the Wi-Fi.
  if (running) {
    const found = await system.findAnnouncement(running.server.id);
    if (found) {
      const where = found.addresses.map((a) => `http://${a}:${found.port}`).join(", ");
      results.push(ok("Found on the Wi-Fi", `Announced as "${found.name}" (${where}): the TV App finds it by itself.`));
    } else {
      results.push(fail("Found on the Wi-Fi", "The Server's announcement didn't arrive, so the TV App can't find the Server by itself.", announcementFix(system.platform)));
    }
  }

  const autostart = await system.autostartStatus();
  if (system.platform === "win32") results.push(...(await windowsChecks(system, running, autostart)));

  // The Library, keeping awake: what the running Server says.
  if (running) {
    const settings = await system.settingsApi<{ mediaFolders: MediaFolderStatus[]; tmdbKey: TmdbKeyStatus }>("/api/settings");
    if (settings) {
      const unreadable = settings.mediaFolders.filter((f) => !f.available);
      if (settings.mediaFolders.length === 0) {
        results.push(fail("Media Folders", "There are no Media Folders, so the Library is empty.", "Add one on the settings page: mytvflix open."));
      } else if (unreadable.length > 0) {
        results.push(warn("Media Folders", `Can't read ${unreadable.map((f) => f.path).join(", ")}: their Titles are hidden.`, "Plug the drive in, or remove the Media Folder on the settings page."));
      } else {
        results.push(ok("Media Folders", `${settings.mediaFolders.length} Media Folder${settings.mediaFolders.length === 1 ? "" : "s"}, all readable.`));
      }
      results.push(
        settings.tmdbKey.set
          ? ok("TMDB key", "A TMDB key is set: Titles get posters and details.")
          : warn("TMDB key", "No TMDB key: Titles show a picture from the video instead of a poster.", "Paste a free key from themoviedb.org (Settings → API) on the settings page."),
      );
    }
    const approval = await system.settingsApi<{ on: boolean; pending: { kind?: string; name: string; code: string }[]; approved: { kind?: string }[] }>("/api/approved-tvs");
    const askingOf = (devices: { name: string; code: string }[]) => devices.map((d) => `${d.name} (code ${d.code})`).join(", ");
    const browsersAsking = approval?.pending.filter((d) => d.kind === "browser") ?? [];
    const tvsAsking = approval?.pending.filter((d) => d.kind !== "browser") ?? [];
    if (browsersAsking.length > 0) {
      results.push(warn("Phones and tablets", `Waiting to be allowed: ${askingOf(browsersAsking)}.`, "Allow or deny it on the settings page: mytvflix open."));
    }
    if (approval?.on && tvsAsking.length > 0) {
      const asking = askingOf(tvsAsking);
      results.push(warn("Only approved TVs", `On. Waiting to be allowed: ${asking}.`, "Allow or deny it on the settings page: mytvflix open."));
    } else if (approval?.on) {
      const count = approval.approved.filter((d) => d.kind !== "browser").length;
      results.push(ok("Only approved TVs", `On: ${count} TV${count === 1 ? " is" : "s are"} approved; no other TV or app can watch.`));
    } else if (approval) {
      results.push(ok("Only approved TVs", "Off: any TV or app on this Wi-Fi can watch."));
    }
    const awake = await system.settingsApi<KeepAwakeStatus>("/api/keep-awake");
    if (awake && !awake.available) {
      results.push(warn("Keep awake", "This computer can't be kept awake while the TV plays: its tool is missing.", keepAwakeToolFix(system.platform)));
    } else if (awake && !awake.enabled) {
      results.push(warn("Keep awake", "Off: this computer may go to sleep while the TV plays.", "Turn on Keep awake on the settings page."));
    } else if (awake) {
      results.push(ok("Keep awake", "This computer stays awake while the TV plays."));
    }

    // Updates: a newer MyTvFlix, and TV Apps that don't match this Server.
    const update = running.update;
    if (update?.available && update.latest) {
      results.push(warn("Updates", `MyTvFlix ${update.latest.version} is out; this Server is ${update.current}.`, update.instructions));
    } else if (update?.on && update.latest) {
      results.push(ok("Updates", `Up to date: ${update.current} is the latest version.`));
    } else if (update?.on && update.error) {
      results.push(ok("Updates", `Couldn't check for a new version yet (${update.error}); the Server tries again later.`));
    } else if (update && !update.on) {
      results.push(ok("Updates", "Checking for new versions is off (settings page, Updates)."));
    }
    const tvs = (await system.settingsApi<{ items: RecentTv[] }>("/api/tvs"))?.items ?? [];
    const version = running.server.version;
    const mismatched = tvs.filter((tv) => tv.appVersion && tv.appVersion !== version);
    if (mismatched.length > 0) {
      const serverBehind = mismatched.some((tv) => compareVersions(tv.appVersion!, version) > 0);
      results.push(warn(
        "TV Apps",
        `${mismatched.map((tv) => `${tv.name} has TV App ${tv.appVersion}`).join(", ")}; this Server is ${version}. The two must match to work together.`,
        serverBehind
          ? `Update the Server (${update?.instructions ?? "see the settings page"}), then the TV App if it's still different.`
          : "Open MyTvFlix on the TV and select Update on its Home screen (for older TV Apps: Update next to the TV on the settings page, or mytvflix tv install).",
      ));
    } else if (tvs.some((tv) => tv.appVersion)) {
      results.push(ok("TV Apps", `Every TV seen since the Server started has TV App ${version}, like the Server.`));
    }
  }

  if (autostart.state === "on") results.push(ok("Start at login", "The Server starts by itself when you log in."));
  else if (autostart.state === "off") results.push(warn("Start at login", "Off: after a restart, the Server must be started by hand.", "mytvflix autostart on"));
  else results.push(fail("Start at login", `Set, but it can't start the Server: ${autostart.missing} no longer exists.`, "mytvflix autostart on"));

  return results;
}

/** Whether every check that must pass did. */
export function allRequiredPass(results: CheckResult[]): boolean {
  return results.every((r) => r.status !== "fail");
}

/** For people: one line per check (✓ ok, ! warning, ✗ failed), with the fix underneath. */
export function describeResults(results: CheckResult[]): string {
  const mark = { ok: "✓", warn: "!", fail: "✗" } as const;
  return results
    .map((r) => `${mark[r.status]} ${r.check}: ${r.detail}` + (r.fix ? `\n    Fix: ${r.fix}` : ""))
    .join("\n");
}

function ok(check: string, detail: string): CheckResult {
  return { check, status: "ok", detail };
}
function warn(check: string, detail: string, fix: string): CheckResult {
  return { check, status: "warn", detail, fix };
}
function fail(check: string, detail: string, fix: string): CheckResult {
  return { check, status: "fail", detail, fix };
}

function announcementFix(platform: NodeJS.Platform): string {
  if (platform === "darwin") {
    return "Allow Local Network for the app that started the Server (System Settings → Privacy & Security → Local Network), then restart the Server.";
  }
  if (platform === "win32") return "Allow MyTvFlix through Windows Firewall on Private networks, and set the Wi-Fi to Private (see the checks below).";
  return "Let mDNS (UDP port 5353) and the TV App port through the firewall, for example: sudo ufw allow 5353/udp";
}

function keepAwakeToolFix(platform: NodeJS.Platform): string {
  if (platform === "linux") return "Keeping awake uses systemd-inhibit (part of systemd); without systemd, set the computer not to sleep while plugged in.";
  return "Set the computer not to sleep while plugged in.";
}

// ---- Windows: firewall, network profile, and installer + npm coexistence ----

const WINDOWS_UNINSTALL_KEY = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{791ADED7-329C-4E1F-A60A-CBE7AEA85F9F}_is1";

function isInstallerExe(program: string | undefined): boolean {
  return program !== undefined && win32.basename(program).toLowerCase() === "mytvflix.exe";
}

async function windowsChecks(
  system: DoctorSystem,
  running: RunningStatus | undefined,
  autostart: AutostartState,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const program = running?.server.program;
  if (program) {
    const rules = jsonList<{ action: string; profile: string }>(
      await system.powershell(
        `Get-NetFirewallApplicationFilter -Program '${program.replaceAll("'", "''")}' -ErrorAction SilentlyContinue | Get-NetFirewallRule | ` +
          `Where-Object { [string]$_.Enabled -eq 'True' -and [string]$_.Direction -eq 'Inbound' } | ` +
          `Select-Object @{n='action';e={[string]$_.Action}}, @{n='profile';e={[string]$_.Profile}} | ConvertTo-Json -Compress`,
      ).catch(() => ""),
    );
    const onPrivate = (rule: { profile: string }) => /Private|Any/i.test(rule.profile);
    if (rules.some((r) => /Block/i.test(r.action) && onPrivate(r))) {
      results.push(fail("Firewall", "Windows Firewall blocks MyTvFlix on Private networks.", firewallFix));
    } else if (rules.some((r) => /Allow/i.test(r.action) && onPrivate(r))) {
      results.push(ok("Firewall", "Windows Firewall lets MyTvFlix in on Private networks."));
    } else {
      results.push(fail("Firewall", "Windows Firewall has no rule letting MyTvFlix in on Private networks.", firewallFix));
    }
  }
  const networks = jsonList<{ name: string; category: string }>(
    await system.powershell(
      "Get-NetConnectionProfile | Select-Object @{n='name';e={$_.Name}}, @{n='category';e={[string]$_.NetworkCategory}} | ConvertTo-Json -Compress",
    ).catch(() => ""),
  );
  const publicOnes = networks.filter((n) => /Public/i.test(n.category));
  if (publicOnes.length > 0) {
    results.push(fail(
      "Network profile",
      `${publicOnes.map((n) => `"${n.name}"`).join(", ")} ${publicOnes.length === 1 ? "is" : "are"} set to Public, which blocks the TV.`,
      "Settings → Network & internet → Wi-Fi → your network → Network profile type → Private.",
    ));
  } else if (networks.length > 0) {
    results.push(ok("Network profile", `${networks.map((n) => `"${n.name}"`).join(", ")}: Private.`));
  }

  const installs = (await system.windowsInstalls?.()) ?? {};
  const hasInstaller = installs.installer ?? (isInstallerExe(program) ? program : undefined);
  if (hasInstaller && installs.npm) {
    const runningCopy = running ? (isInstallerExe(program) ? "the installer's MyTvFlix.exe" : "the npm copy") : undefined;
    const autostartCopy =
      autostart.state === "on"
        ? isInstallerExe(autostart.command[0])
          ? "the installer's MyTvFlix.exe"
          : "the npm copy"
        : undefined;
    const active =
      runningCopy && autostartCopy && runningCopy !== autostartCopy
        ? ` (${runningCopy} is running now, while start at login runs ${autostartCopy})`
        : runningCopy
          ? ` (${runningCopy} is running now)`
          : "";
    results.push(warn(
      "Install",
      `Both the Windows installer and the npm package are installed${active}. Keep only one so updates and start at login stay in sync.`,
      "To keep npm: uninstall MyTvFlix Server in Settings → Apps → Installed apps, then run mytvflix autostart on. " +
        "To keep the installer: run npm uninstall -g mytvflix.",
    ));
  }
  return results;
}

/** Finds whether the Windows installer and/or the npm package are present on this Windows computer. */
export function detectWindowsInstalls({
  env = process.env,
  packaged = isSea(),
  execPath = process.execPath,
  scriptPath = process.argv[1],
  exists = existsSync,
  uninstallLocation,
}: {
  env?: NodeJS.ProcessEnv;
  packaged?: boolean;
  execPath?: string;
  scriptPath?: string;
  exists?: (path: string) => boolean;
  uninstallLocation?: string;
} = {}): WindowsInstalls {
  const installerCandidates = [
    packaged ? execPath : undefined,
    uninstallLocation ? win32.join(uninstallLocation, "MyTvFlix.exe") : undefined,
    env.LOCALAPPDATA ? win32.join(env.LOCALAPPDATA, "Programs", "MyTvFlix", "MyTvFlix.exe") : undefined,
  ].filter((p): p is string => Boolean(p));
  const installer = installerCandidates.find((p) => (packaged && p === execPath) || exists(p));

  const pathDirs = (env.PATH ?? env.Path ?? "").split(";").map((d) => d.trim()).filter(Boolean);
  const npmCandidates = [
    !packaged && scriptPath && /mytvflix\.js$/i.test(scriptPath) ? scriptPath : undefined,
    env.APPDATA ? win32.join(env.APPDATA, "npm", "mytvflix.cmd") : undefined,
    ...pathDirs.map((dir) => win32.join(dir, "mytvflix.cmd")),
  ].filter((p): p is string => Boolean(p));
  const npm = npmCandidates.find((p) => (!packaged && p === scriptPath) || exists(p));

  return { installer, npm };
}

function queryUninstallLocation(): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("reg.exe", ["query", WINDOWS_UNINSTALL_KEY, "/v", "InstallLocation"], { windowsHide: true, timeout: 5_000 }, (error, stdout) => {
      if (error) return resolve(undefined);
      const match = /^\s*InstallLocation\s+REG_(?:EXPAND_)?SZ\s+(.*)$/m.exec(String(stdout));
      resolve(match?.[1]?.trim() || undefined);
    });
  });
}

const firewallFix =
  "Windows Security → Firewall & network protection → Allow an app through firewall → Change settings → tick MyTvFlix (or Node.js) under Private. Or start MyTvFlix and click Allow when Windows asks.";

/** ConvertTo-Json gives an object for one item and an array for several. */
function jsonList<T>(text: string): T[] {
  if (!text.trim()) return [];
  try {
    const value = JSON.parse(text) as T | T[];
    return Array.isArray(value) ? value : [value];
  } catch {
    return [];
  }
}

// ---- The real computer ----

export function realDoctorSystem(settingsPort: number): DoctorSystem {
  return {
    platform: process.platform,
    serverState: () => serverState(settingsPort),
    settingsApi: async <T>(path: string) => {
      const response = await fetch(`http://127.0.0.1:${settingsPort}${path}`, { signal: AbortSignal.timeout(3_000) }).catch(() => undefined);
      return response?.ok ? ((await response.json()) as T) : undefined;
    },
    portFree: (port) =>
      new Promise((resolve) => {
        const probe = createServer();
        probe.once("error", () => resolve(false));
        probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(true)));
      }),
    lanAddresses,
    multicastAllowed: () =>
      new Promise((resolve) => {
        const socket = createSocket("udp4");
        socket.once("error", () => {
          socket.close();
          resolve(false);
        });
        // An mDNS question for MyTvFlix Servers, as the TV App asks it.
        socket.send(mdnsQuestion("_mytvflix._tcp.local"), 5353, "224.0.0.251", (error) => {
          socket.close();
          resolve(!error);
        });
      }),
    findAnnouncement: (serverId) =>
      new Promise((resolve) => {
        const bonjour = new Bonjour();
        const done = (value: { name: string; addresses: string[]; port: number } | undefined) => {
          clearTimeout(timer);
          browser.stop();
          bonjour.destroy();
          resolve(value);
        };
        const browser = bonjour.find({ type: "mytvflix", protocol: "tcp" }, (service) => {
          if ((service.txt as Record<string, unknown> | undefined)?.id !== serverId) return;
          done({ name: service.name, addresses: (service.addresses ?? []).filter((a) => a.includes(".")), port: service.port });
        });
        const timer = setTimeout(() => done(undefined), 4_000);
      }),
    powershell: (command) =>
      new Promise((resolve, reject) => {
        execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout: 15_000 }, (error, stdout) =>
          error ? reject(error) : resolve(String(stdout)),
        );
      }),
    autostartStatus: () => autostartFor().status(),
    windowsInstalls: async () =>
      detectWindowsInstalls({ uninstallLocation: process.platform === "win32" ? await queryUninstallLocation() : undefined }),
  };
}

/** A minimal mDNS query packet: one PTR question. */
function mdnsQuestion(name: string): Buffer {
  const labels = name.split(".").flatMap((label) => [Buffer.from([label.length]), Buffer.from(label)]);
  return Buffer.concat([Buffer.alloc(4), Buffer.from([0, 1, 0, 0, 0, 0, 0, 0]), ...labels, Buffer.from([0, 0, 12, 0, 1])]);
}
